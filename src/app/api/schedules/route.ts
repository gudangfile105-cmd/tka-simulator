import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeePackage, visibleClasses } from "@/lib/scope";
import { makeToken } from "@/lib/token";
import { parseScheduleTime } from "@/lib/time";
import { normalizeRombel } from "@/lib/student-identity";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const classes = await visibleClasses(me);
  // Jadwal + daftar paket independen — jalankan serentak.
  const [r, pkgs] = await Promise.all([
    query<{
      id: number;
      package_id: number;
      package_title: string;
      package_owner_id: number | null;
      title: string;
      rombel: string;
      token: string;
      duration_minutes: number;
      starts_at: string | null;
      ends_at: string | null;
      status: string;
      created_at: string;
      school_id: number | null;
    }>(
      `SELECT sc.id, sc.package_id, p.title AS package_title, p.owner_id AS package_owner_id,
              sc.title, sc.rombel, sc.token, sc.duration_minutes, sc.starts_at, sc.ends_at,
              sc.status, sc.created_at, sc.school_id
       FROM schedules sc JOIN packages p ON p.id = sc.package_id
       ORDER BY sc.created_at DESC`
    ),
    query<{ id: number; title: string; owner_id: number | null; school_id: number | null }>(
      `SELECT id, title, owner_id, school_id FROM packages ORDER BY title`
    ),
  ]);
  let rows = r.rows;
  if (me.role === "guru") {
    rows = rows.filter(
      (s) => classes.includes(s.rombel) && canSeePackage(me, { owner_id: s.package_owner_id, school_id: s.school_id })
    );
  }
  if (me.role === "siswa") {
    rows = rows.filter((s) => s.rombel === me.rombel && s.status === "active");
  }
  // Untuk siswa: tempel status pengerjaan tiap jadwal, supaya daftar
  // "Jadwal Ujian Kelas Saya" menandai yang sudah selesai (beserta
  // nilainya) — siswa tidak bisa mengulang paket yang sudah dikerjakan.
  // Yang dicek adalah per PAKET (bukan per jadwal saja): paket yang sama
  // di jadwal lain pun terhitung sudah selesai.
  if (me.role === "siswa" && me.studentId) {
    const atts = await query<{
      schedule_id: number;
      package_id: number;
      status: string;
      score: number | null;
      started_at: string;
    }>(
      `SELECT DISTINCT ON (a.schedule_id) a.schedule_id, sc.package_id,
              a.status, a.score, a.started_at
       FROM attempts a JOIN schedules sc ON sc.id = a.schedule_id
       WHERE a.student_id = $1 ORDER BY a.schedule_id, a.started_at DESC`,
      [me.studentId]
    );
    const bySchedule = new Map(atts.rows.map((a) => [a.schedule_id, a]));
    const finishedByPackage = new Map<
      number,
      { score: number | null; started_at: string }
    >();
    for (const a of atts.rows) {
      if (a.status !== "finished") continue;
      const cur = finishedByPackage.get(a.package_id);
      if (!cur || a.started_at > cur.started_at) {
        finishedByPackage.set(a.package_id, {
          score: a.score,
          started_at: a.started_at,
        });
      }
    }
    rows = rows.map((s) => {
      const fin = finishedByPackage.get(s.package_id);
      const own = bySchedule.get(s.id);
      return {
        ...s,
        attempt_status: fin ? "finished" : own?.status ?? null,
        attempt_score: fin ? fin.score : own?.score ?? null,
      };
    });
  }
  // Paket yang terlihat (untuk pemilih paket di form jadwal).
  const visiblePackages = pkgs.rows.filter((p) => canSeePackage(me, p));
  return NextResponse.json({ schedules: rows, packages: visiblePackages });
}

export async function POST(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const packageId = Number(body.packageId);
  const title = String(body.title ?? "").trim();
  const rombel = normalizeRombel(String(body.rombel ?? ""));
  const duration = Number(body.durationMinutes ?? 60) || 60;
  const startsAt = parseScheduleTime(body.startsAt);
  const endsAt = parseScheduleTime(body.endsAt);
  const token = String(body.token ?? "").trim().toUpperCase() || makeToken();

  if (!packageId || !title || !rombel) {
    return NextResponse.json(
      { error: "Paket, judul, dan rombel wajib diisi." },
      { status: 400 }
    );
  }
  const pkg = await query<{ owner_id: number | null; school_id: number | null }>(
    `SELECT owner_id, school_id FROM packages WHERE id = $1`,
    [packageId]
  );
  if (pkg.rows.length === 0) {
    return NextResponse.json({ error: "Paket tidak ditemukan." }, { status: 404 });
  }
  if (!canSeePackage(me, pkg.rows[0])) {
    return NextResponse.json(
      { error: "Paket ini milik guru lain dan tidak dapat dipakai." },
      { status: 403 }
    );
  }
  if (me.role === "guru") {
    const classes = await visibleClasses(me);
    if (!classes.includes(rombel)) {
      return NextResponse.json(
        { error: "Jadwal hanya bisa dibuat untuk kelas yang Anda ampu." },
        { status: 403 }
      );
    }
  }
  const dup = await query(`SELECT id FROM schedules WHERE token = $1`, [token]);
  if (dup.rows.length > 0) {
    return NextResponse.json({ error: "Token sudah dipakai." }, { status: 400 });
  }
  let inserted: { id: number };
  try {
    const r = await query<{ id: number }>(
      `INSERT INTO schedules (package_id, title, rombel, token, duration_minutes, starts_at, ends_at, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'active') RETURNING id`,
      [packageId, title, rombel, token, duration, startsAt, endsAt]
    );
    inserted = r.rows[0];
  } catch (e) {
    // Balapan dua pembuatan jadwal dengan token sama: constraint UNIQUE
    // yang menang, bukan error 500.
    if ((e as { code?: string })?.code === "23505") {
      return NextResponse.json({ error: "Token sudah dipakai." }, { status: 400 });
    }
    throw e;
  }
  return NextResponse.json({ ok: true, id: inserted.id, token });
}
