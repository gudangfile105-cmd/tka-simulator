import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { visibleClasses } from "@/lib/scope";
import { computeScore } from "@/lib/score";
import { normalizeRombel } from "@/lib/student-identity";

export const dynamic = "force-dynamic";

/**
 * Pengawasan langsung + log anti-kecurangan.
 * Filter per lembaga/sekolah terdaftar: ?schoolId=<id> (admin: sekolah
 * mana pun atau semua bila kosong; guru: hanya sekolahnya sendiri,
 * sekolah lain ditolak 403) atau ?schoolId=none (admin, siswa tanpa
 * sekolah). Filter berlaku untuk tabel pengawasan DAN log pelanggaran.
 */
export async function GET(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const classes = await visibleClasses(me);
  const rawSchool = new URL(req.url).searchParams.get("schoolId");
  let filterSchoolId: number | null = null;
  let filterNone = false;
  if (rawSchool === "none") {
    if (me.role !== "admin") {
      return NextResponse.json(
        { error: "Akun guru hanya dapat memantau sekolahnya sendiri." },
        { status: 403 }
      );
    }
    filterNone = true;
  } else if (rawSchool) {
    filterSchoolId = Number(rawSchool);
    if (!Number.isInteger(filterSchoolId) || filterSchoolId <= 0) {
      return NextResponse.json({ error: "Sekolah tidak valid." }, { status: 400 });
    }
    if (me.role === "guru" && filterSchoolId !== (me.schoolId ?? null)) {
      return NextResponse.json(
        { error: "Akun guru hanya dapat memantau sekolahnya sendiri." },
        { status: 403 }
      );
    }
  }
  // Klausa filter sekolah bersama untuk kedua query (param dinamis).
  const schoolClause = (startIdx: number): { clause: string; params: unknown[] } => {
    if (filterNone) return { clause: " AND s.school_id IS NULL", params: [] };
    if (filterSchoolId !== null)
      return { clause: ` AND s.school_id = $${startIdx}`, params: [filterSchoolId] };
    return { clause: "", params: [] };
  };
  // Daftar attempt + log pelanggaran independen — jalankan serentak.
  // (Dipanggil tiap 10 detik oleh halaman monitoring, jadi penghematan
  // di sini terasa di setiap refresh otomatis.)
  const attemptsP = query<{
    id: number;
    student_id: number;
    student_name: string;
    nis: string;
    rombel: string;
    school_id: number | null;
    school_name: string | null;
    schedule_title: string;
    package_title: string;
    status: string;
    answers: Record<string, number>;
    score: number | null;
    started_at: string;
    finished_at: string | null;
    violation_count: string;
    question_count: string;
  }>(
    me.role === "admin"
      ? `SELECT a.id, a.student_id, s.name AS student_name, s.nis, s.rombel, s.school_id, sch.name AS school_name,
              sc.title AS schedule_title, p.title AS package_title, a.status, a.answers,
              a.score, a.started_at, a.finished_at,
              (SELECT COUNT(*) FROM violation_logs v WHERE v.attempt_id = a.id) AS violation_count,
              (SELECT COUNT(*) FROM questions q WHERE q.package_id = sc.package_id) AS question_count
         FROM attempts a
         JOIN students s ON s.id = a.student_id
         LEFT JOIN schools sch ON sch.id = s.school_id
         JOIN schedules sc ON sc.id = a.schedule_id
         JOIN packages p ON p.id = sc.package_id
         WHERE TRUE${schoolClause(1).clause}
         ORDER BY a.started_at DESC`
      : `SELECT a.id, a.student_id, s.name AS student_name, s.nis, s.rombel, s.school_id, sch.name AS school_name,
              sc.title AS schedule_title, p.title AS package_title, a.status, a.answers,
              a.score, a.started_at, a.finished_at,
              (SELECT COUNT(*) FROM violation_logs v WHERE v.attempt_id = a.id) AS violation_count,
              (SELECT COUNT(*) FROM questions q WHERE q.package_id = sc.package_id) AS question_count
         FROM attempts a
         JOIN students s ON s.id = a.student_id
         LEFT JOIN schools sch ON sch.id = s.school_id
         JOIN schedules sc ON sc.id = a.schedule_id
         JOIN packages p ON p.id = sc.package_id
         WHERE s.rombel = ANY($1) AND s.school_id IS NOT DISTINCT FROM $2${schoolClause(3).clause}
         ORDER BY a.started_at DESC`,
    me.role === "admin"
      ? schoolClause(1).params
      : [classes, me.schoolId ?? null, ...schoolClause(3).params]
  );

  const logsP = query<{
    id: number;
    attempt_id: number;
    student_name: string;
    rombel: string;
    school_id: number | null;
    school_name: string | null;
    type: string;
    detail: string | null;
    created_at: string;
  }>(
    me.role === "admin"
      ? `SELECT v.id, v.attempt_id, s.name AS student_name, s.rombel, s.school_id, sch.name AS school_name, v.type, v.detail, v.created_at
         FROM violation_logs v
         JOIN attempts a ON a.id = v.attempt_id
         JOIN students s ON s.id = a.student_id
         LEFT JOIN schools sch ON sch.id = s.school_id
         WHERE TRUE${schoolClause(1).clause}
         ORDER BY v.created_at DESC LIMIT 50`
      : `SELECT v.id, v.attempt_id, s.name AS student_name, s.rombel, s.school_id, sch.name AS school_name, v.type, v.detail, v.created_at
         FROM violation_logs v
         JOIN attempts a ON a.id = v.attempt_id
         JOIN students s ON s.id = a.student_id
         LEFT JOIN schools sch ON sch.id = s.school_id
         WHERE s.rombel = ANY($1) AND s.school_id IS NOT DISTINCT FROM $2${schoolClause(3).clause}
         ORDER BY v.created_at DESC LIMIT 50`,
    me.role === "admin"
      ? schoolClause(1).params
      : [classes, me.schoolId ?? null, ...schoolClause(3).params]
  );

  const [attempts, logs] = await Promise.all([attemptsP, logsP]);

  const rows = attempts.rows.map((a) => ({
    ...a,
    answered: Object.keys(a.answers ?? {}).length,
    question_count: Number(a.question_count),
    violation_count: Number(a.violation_count),
  }));
  return NextResponse.json({ attempts: rows, violations: logs.rows });
}

export async function POST(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const action = String(body.action ?? "");

  if (action === "lock") {
    const studentId = Number(body.studentId);
    if (!studentId) return NextResponse.json({ error: "Siswa wajib dipilih." }, { status: 400 });
    const s = await query<{ user_id: number | null; rombel: string; school_id: number | null }>(
      `SELECT user_id, rombel, school_id FROM students WHERE id = $1`,
      [studentId]
    );
    if (s.rows.length === 0) {
      return NextResponse.json({ error: "Siswa tidak ditemukan." }, { status: 404 });
    }
    if (me.role === "guru" && (!(me.classes ?? []).includes(normalizeRombel(s.rows[0].rombel)) || (s.rows[0].school_id !== null && me.schoolId !== null && s.rows[0].school_id !== me.schoolId))) {
      return NextResponse.json({ error: "Siswa ini bukan kelas Anda." }, { status: 403 });
    }
    if (s.rows[0].user_id) {
      await query(`UPDATE users SET locked = TRUE WHERE id = $1`, [s.rows[0].user_id]);
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "unlock") {
    const studentId = Number(body.studentId);
    if (!studentId) return NextResponse.json({ error: "Siswa wajib dipilih." }, { status: 400 });
    const s = await query<{ user_id: number | null; rombel: string; school_id: number | null }>(
      `SELECT user_id, rombel, school_id FROM students WHERE id = $1`,
      [studentId]
    );
    if (s.rows.length === 0) {
      return NextResponse.json({ error: "Siswa tidak ditemukan." }, { status: 404 });
    }
    if (me.role === "guru" && (!(me.classes ?? []).includes(normalizeRombel(s.rows[0].rombel)) || (s.rows[0].school_id !== null && me.schoolId !== null && s.rows[0].school_id !== me.schoolId))) {
      return NextResponse.json({ error: "Siswa ini bukan kelas Anda." }, { status: 403 });
    }
    if (s.rows[0].user_id) {
      await query(`UPDATE users SET locked = FALSE WHERE id = $1`, [s.rows[0].user_id]);
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "unlock-all") {
    await query(
      me.role === "admin"
        ? `UPDATE users SET locked = FALSE WHERE role = 'siswa'`
        : `UPDATE users SET locked = FALSE WHERE id IN (
             SELECT user_id FROM students WHERE rombel = ANY($1) AND user_id IS NOT NULL
           )`,
      me.role === "admin" ? [] : [me.classes ?? []]
    );
    return NextResponse.json({ ok: true });
  }

  if (action === "force-finish") {
    const attemptId = Number(body.attemptId);
    if (!attemptId) return NextResponse.json({ error: "Attempt wajib dipilih." }, { status: 400 });
    const a = await query<{
      id: number;
      schedule_id: number;
      answers: Record<string, number>;
      status: string;
      rombel: string;
    }>(
      `SELECT a.id, a.schedule_id, a.answers, a.status, s.rombel
       FROM attempts a JOIN students s ON s.id = a.student_id WHERE a.id = $1`,
      [attemptId]
    );
    if (a.rows.length === 0) {
      return NextResponse.json({ error: "Attempt tidak ditemukan." }, { status: 404 });
    }
    if (a.rows[0].status !== "in_progress") {
      return NextResponse.json({ error: "Ujian sudah selesai." }, { status: 400 });
    }
    if (me.role === "guru" && !(me.classes ?? []).includes(normalizeRombel(a.rows[0].rombel))) {
      return NextResponse.json({ error: "Siswa ini bukan kelas Anda." }, { status: 403 });
    }
    const qs = await query<{
      id: number;
      type: string;
      correct_index: number;
      answer: Record<string, unknown> | null;
      weight: number;
    }>(
      `SELECT q.id, q.type, q.correct_index, q.answer, q.weight FROM questions q
       JOIN schedules sc ON sc.package_id = q.package_id WHERE sc.id = $1`,
      [a.rows[0].schedule_id]
    );
    const { score } = computeScore(qs.rows, a.rows[0].answers ?? {});
    await query(
      `UPDATE attempts SET status = 'finished', score = $1, finished_at = NOW() WHERE id = $2`,
      [score, attemptId]
    );
    return NextResponse.json({ ok: true, score });
  }

  return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
}
