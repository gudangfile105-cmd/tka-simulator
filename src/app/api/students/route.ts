import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { allClasses, visibleClasses } from "@/lib/scope";
import {
  normalizeStudentName,
  normalizeRombel,
} from "@/lib/student-identity";

export const dynamic = "force-dynamic";

/**
 * Daftar siswa. Filter nama sekolah: ?schoolId=<id> (admin: sekolah
 * mana pun; guru: hanya sekolahnya sendiri, sekolah lain ditolak 403)
 * atau ?schoolId=none untuk siswa yang belum punya sekolah (admin).
 * Setiap baris membawa school_id + school_name untuk kolom/filter UI.
 */
export async function GET(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const classes = await visibleClasses(me);
  const raw = new URL(req.url).searchParams.get("schoolId");

  let filterSchoolId: number | null = null;
  let filterNone = false;
  if (raw === "none") {
    if (me.role !== "admin") {
      return NextResponse.json(
        { error: "Akun guru hanya dapat melihat siswa sekolahnya sendiri." },
        { status: 403 }
      );
    }
    filterNone = true;
  } else if (raw) {
    filterSchoolId = Number(raw);
    if (!Number.isInteger(filterSchoolId) || filterSchoolId <= 0) {
      return NextResponse.json({ error: "Sekolah tidak valid." }, { status: 400 });
    }
    if (me.role === "guru" && filterSchoolId !== (me.schoolId ?? null)) {
      return NextResponse.json(
        { error: "Akun guru hanya dapat melihat siswa sekolahnya sendiri." },
        { status: 403 }
      );
    }
  }

  const conds: string[] = [];
  const params: unknown[] = [];
  if (me.role !== "admin") {
    params.push(classes, me.schoolId ?? null);
    conds.push(`s.rombel = ANY($${params.length - 1})`);
    conds.push(`s.school_id IS NOT DISTINCT FROM $${params.length}`);
  }
  if (filterNone) {
    conds.push(`s.school_id IS NULL`);
  } else if (filterSchoolId !== null) {
    params.push(filterSchoolId);
    conds.push(`s.school_id = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";

  // Daftar siswa + daftar semua kelas independen — jalankan serentak.
  const [r, all] = await Promise.all([
    query<{
      id: number;
      name: string;
      nis: string;
      rombel: string;
      room: string | null;
      school_id: number | null;
      school_name: string | null;
      locked: boolean;
      has_account: boolean;
    }>(
      `SELECT s.id, s.name, s.nis, s.rombel, s.room, s.school_id,
              sc.name AS school_name,
              COALESCE(u.locked, false) AS locked,
              (u.id IS NOT NULL) AS has_account
         FROM students s
         LEFT JOIN users u ON u.id = s.user_id
         LEFT JOIN schools sc ON sc.id = s.school_id
         ${where}
         ORDER BY sc.name NULLS LAST, s.rombel, s.name`,
      params as never[]
    ),
    allClasses(),
  ]);
  // Guru hanya ditawari kelas yang diampunya di formulir tambah/ubah.
  return NextResponse.json({ students: r.rows, classes: me.role === "admin" ? all : classes });
}

/**
 * Tambah siswa (alat koreksi data — siswa juga bisa mendaftar sendiri
 * lewat login). Form Tambah Siswa sekarang memilih NAMA SEKOLAH, bukan
 * Rombel/Kelas: siswa terhubung ke sekolah yang dipilih (school_id).
 * Rombel lama tetap disimpan apa adanya; siswa baru bawaan "VI"
 * (Kelas VI TKA) kecuali rombel dikirim eksplisit oleh pemanggil lama.
 * Admin wajib memilih sekolah; guru otomatis sekolahnya sendiri.
 */
export async function POST(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const name = normalizeStudentName(String(body.name ?? ""));
  const nis = String(body.nis ?? "").trim();
  const room = String(body.room ?? "").trim() || null;
  if (!name) {
    return NextResponse.json({ error: "Nama siswa wajib diisi." }, { status: 400 });
  }

  let schoolId: number | null;
  if (me.role === "guru") {
    schoolId = me.schoolId ?? null;
    if (schoolId === null) {
      return NextResponse.json(
        { error: "Akun guru Anda belum ditetapkan ke sekolah. Minta admin menetapkannya di Data Sekolah & Pengguna." },
        { status: 403 }
      );
    }
    if (body.school_id && Number(body.school_id) !== schoolId) {
      return NextResponse.json(
        { error: "Guru hanya dapat menambah siswa ke sekolahnya sendiri." },
        { status: 403 }
      );
    }
  } else {
    schoolId = body.school_id ? Number(body.school_id) : null;
    if (schoolId === null || !Number.isInteger(schoolId) || schoolId <= 0) {
      return NextResponse.json(
        { error: "Nama sekolah wajib dipilih." },
        { status: 400 }
      );
    }
  }
  const sc = await query<{ id: number; name: string }>(
    `SELECT id, name FROM schools WHERE id = $1`,
    [schoolId]
  );
  if (!sc.rows[0]) {
    return NextResponse.json({ error: "Sekolah tidak ditemukan." }, { status: 400 });
  }

  const mine = me.role === "guru" ? await visibleClasses(me) : [];
  const rombel =
    normalizeRombel(String(body.rombel ?? "")) ||
    (me.role === "guru" ? mine[0] ?? "VI" : "VI");
  // Guru hanya boleh menambah siswa ke kelas yang diampunya (bila
  // rombel dikirim eksplisit dan bukan ampuannya, tolak).
  if (me.role === "guru" && body.rombel && !mine.includes(rombel)) {
    return NextResponse.json(
      { error: "Kelas ini bukan kelas yang Anda ampu." },
      { status: 403 }
    );
  }

  const dupName = await query(
    `SELECT id FROM students WHERE LOWER(name) = LOWER($1) AND rombel = $2 AND school_id IS NOT DISTINCT FROM $3`,
    [name, rombel, schoolId]
  );
  if (dupName.rows.length > 0) {
    return NextResponse.json(
      { error: "Siswa dengan nama tersebut sudah terdaftar di sekolah ini." },
      { status: 400 }
    );
  }
  if (nis) {
    const exists = await query(`SELECT id FROM students WHERE nis = $1`, [nis]);
    if (exists.rows.length > 0) {
      return NextResponse.json({ error: "No. peserta sudah terdaftar." }, { status: 400 });
    }
  }
  const r = await query<{ id: number }>(
    nis
      ? `INSERT INTO students (user_id, school_id, name, nis, rombel, room)
         VALUES (NULL, $1, $2, $3, $4, $5) RETURNING id`
      : `INSERT INTO students (user_id, school_id, name, nis, rombel, room)
         VALUES (NULL, $1, $2, 'P-' || LPAD(nextval('student_no_seq')::text, 4, '0'), $3, $4)
         RETURNING id`,
    nis ? [schoolId, name, nis, rombel, room] : [schoolId, name, rombel, room]
  );
  return NextResponse.json({
    ok: true,
    id: r.rows[0].id,
    school_id: schoolId,
    school_name: sc.rows[0].name,
    rombel,
  });
}
