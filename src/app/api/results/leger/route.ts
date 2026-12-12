import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeePackage } from "@/lib/scope";
import {
  buildLegerTitle,
  formatTanggalIndonesia,
  legerFilename,
  parseLegerFormat,
  rankLegerRows,
  type LegerRowInput,
} from "@/lib/leger";
import { buildLegerXlsx } from "@/lib/leger-xlsx";
import { buildLegerPdf } from "@/lib/leger-pdf";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/results/leger?packageId=...&schoolId=...&format=xlsx|pdf
 *
 * Unduh Leger — SATU pilihan format: Excel (.xlsx) atau PDF, kertas F4
 * landscape untuk keduanya (Excel memakai kode Folio terdekat, PDF
 * persis 210 x 330 mm). SATU paket soal + SATU sekolah.
 * Matematika dan Bahasa Indonesia tidak pernah dicampur: packageId wajib.
 * - Admin: boleh memilih sekolah (schoolId); bila tidak dipilih, dipakai
 *   sekolah dari hasil ujian pertama paket itu.
 * - Guru/sekolah: hanya sekolahnya sendiri (schoolId lain ditolak 403).
 *
 * Isi mengikuti file contoh Este: KOP (judul + nama sekolah + hari/tanggal
 * ujian dari jadwal), header 8 kolom, data berperingkat (Nilai tertinggi
 * dulu, seri diputus durasi mengerjakan tercepat; durasi TIDAK jadi kolom).
 * Satu baris per siswa (attempt selesai terbaru bila ada lebih dari satu).
 */
export async function GET(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const sp = new URL(req.url).searchParams;
  const format = parseLegerFormat(sp.get("format"));
  if (format === null) {
    return NextResponse.json(
      { error: "Format unduhan tidak dikenal. Pilih Excel (.xlsx) atau PDF." },
      { status: 400 }
    );
  }
  const packageId = Number(sp.get("packageId"));
  if (!packageId || Number.isNaN(packageId)) {
    return NextResponse.json(
      { error: "Pilih paket soal dulu — leger dibuat per paket soal, supaya Matematika dan Bahasa Indonesia tidak tercampur." },
      { status: 400 }
    );
  }

  const pkgQ = await query<{
    id: number;
    title: string;
    subject: string;
    owner_id: number | null;
    school_id: number | null;
  }>(`SELECT id, title, subject, owner_id, school_id FROM packages WHERE id = $1`, [packageId]);
  const pkg = pkgQ.rows[0];
  if (!pkg) return NextResponse.json({ error: "Paket soal tidak ditemukan." }, { status: 404 });
  if (!canSeePackage(me, pkg)) {
    return NextResponse.json({ error: "Paket ini milik guru lain dan tidak dapat diunduh legernya." }, { status: 403 });
  }

  // --- Sekolah leger ini ---
  let schoolId: number | null = null;
  if (me.role === "guru") {
    schoolId = me.schoolId ?? null;
    const asked = sp.get("schoolId");
    if (asked && Number(asked) !== schoolId) {
      return NextResponse.json({ error: "Akun sekolah hanya dapat mengunduh leger sekolahnya sendiri." }, { status: 403 });
    }
  } else if (sp.get("schoolId") === "none") {
    // Data lama: siswa yang belum terhubung ke sekolah mana pun.
    schoolId = null;
  } else if (sp.get("schoolId")) {
    schoolId = Number(sp.get("schoolId"));
    if (!Number.isInteger(schoolId) || schoolId <= 0) {
      return NextResponse.json({ error: "Sekolah tidak valid." }, { status: 400 });
    }
    const sc = await query<{ id: number }>(`SELECT id FROM schools WHERE id = $1`, [schoolId]);
    if (!sc.rows[0]) {
      return NextResponse.json({ error: "Sekolah tidak ditemukan." }, { status: 404 });
    }
  }
  if (schoolId === null && me.role === "admin" && !sp.get("schoolId")) {
    // Admin tanpa pilihan sekolah sama sekali (pemanggil lama): pakai
    // sekolah dari hasil pertama paket ini. UI sekarang selalu mengirim
    // pilihan sekolah (termasuk "none" untuk data lama tanpa sekolah).
    const first = await query<{ school_id: number | null }>(
      `SELECT s.school_id FROM attempts a
         JOIN students s ON s.id = a.student_id
         JOIN schedules sc ON sc.id = a.schedule_id
        WHERE a.status = 'finished' AND sc.package_id = $1
        ORDER BY a.finished_at ASC LIMIT 1`,
      [packageId]
    );
    schoolId = first.rows[0]?.school_id ?? null;
  }

  // --- Nama sekolah (dari tabel schools; bila siswa tanpa sekolah, pakai settings school_name) ---
  let schoolName = "";
  if (schoolId !== null) {
    const s = await query<{ name: string }>(`SELECT name FROM schools WHERE id = $1`, [schoolId]);
    schoolName = s.rows[0]?.name ?? "";
  }
  if (!schoolName) {
    const st = await query<{ value: string }>(`SELECT value FROM settings WHERE key = 'school_name'`);
    schoolName = st.rows[0]?.value ?? "";
  }
  if (!schoolName) schoolName = "—";

  // --- Tanggal ujian: starts_at jadwal paling awal untuk paket + sekolah ini ---
  const dateQ = await query<{ d: string | null }>(
    `SELECT MIN(sc.starts_at) AS d FROM schedules sc
      WHERE sc.package_id = $1 AND (sc.school_id IS NULL OR sc.school_id IS NOT DISTINCT FROM $2)`,
    [packageId, schoolId]
  );
  let examDate: string | null = dateQ.rows[0]?.d ?? null;
  if (!examDate) {
    const f = await query<{ d: string | null }>(
      `SELECT MIN(a.finished_at) AS d FROM attempts a
         JOIN schedules sc ON sc.id = a.schedule_id
        WHERE a.status = 'finished' AND sc.package_id = $1`,
      [packageId]
    );
    examDate = f.rows[0]?.d ?? null;
  }
  const dateLabel = examDate ? formatTanggalIndonesia(examDate) : "";

  // --- Hasil selesai untuk paket + sekolah ini ---
  const r = await query<LegerRowInput & { student_id: number }>(
    `SELECT s.id AS student_id, s.name AS student_name, s.nis,
            COALESCE(sc2.name, '') AS school_name,
            sc.title AS schedule_title, p.title AS package_title,
            a.score, a.started_at, a.finished_at
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       LEFT JOIN schools sc2 ON sc2.id = s.school_id
       JOIN schedules sc ON sc.id = a.schedule_id
       JOIN packages p ON p.id = sc.package_id
      WHERE a.status = 'finished' AND sc.package_id = $1
        AND s.school_id IS NOT DISTINCT FROM $2
      ORDER BY a.finished_at DESC`,
    [packageId, schoolId]
  );
  if (r.rows.length === 0) {
    return NextResponse.json(
      { error: "Belum ada hasil ujian yang selesai untuk paket soal dan sekolah ini." },
      { status: 400 }
    );
  }
  // Satu baris per siswa: attempt selesai terbaru (rows sudah DESC finished_at).
  const seen = new Set<number>();
  const perStudent: LegerRowInput[] = [];
  for (const row of r.rows) {
    if (seen.has(row.student_id)) continue;
    seen.add(row.student_id);
    perStudent.push({
      student_name: row.student_name,
      nis: row.nis,
      school_name: row.school_name || schoolName,
      schedule_title: row.schedule_title,
      package_title: row.package_title,
      score: row.score === null ? null : Number(row.score),
      started_at: row.started_at,
      finished_at: row.finished_at,
    });
  }
  const ranked = rankLegerRows(perStudent);

  const title = buildLegerTitle(pkg.subject, pkg.title);
  // Excel dan PDF memakai data berperingkat yang sama persis (ranked).
  let buf: Buffer;
  try {
    buf =
      format === "pdf"
        ? await buildLegerPdf({ title, schoolName, dateLabel, rows: ranked })
        : await buildLegerXlsx({ title, schoolName, dateLabel, rows: ranked });
  } catch (e) {
    console.error("[leger] gagal membuat file", format, e);
    return NextResponse.json(
      { error: `Gagal membuat file leger ${format === "pdf" ? "PDF" : "Excel"}. Coba lagi, atau pilih format lain.` },
      { status: 500 }
    );
  }
  return new Response(buf as unknown as BodyInit, {
    headers: {
      "Content-Type":
        format === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${legerFilename(title, schoolName, format)}"`,
      "Content-Length": String(buf.length),
    },
  });
}
