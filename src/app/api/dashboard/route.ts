import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeePackage, visibleClasses } from "@/lib/scope";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const classes = await visibleClasses(me);

  // Semua hitungan independen — jalankan serentak, bukan satu per satu.
  // Tiap query dari Vercel (US) ke Neon (Singapura) membayar ~200 md
  // round-trip; berurutan, 6 query = >1 detik hanya untuk jaringan.
  const [students, pkgs, schedules, finished, recent, school, appTitle] =
    await Promise.all([
      query<{ n: string }>(
        me.role === "admin"
          ? `SELECT COUNT(*)::int AS n FROM students`
          : `SELECT COUNT(*)::int AS n FROM students WHERE rombel = ANY($1) AND school_id IS NOT DISTINCT FROM $2`,
        me.role === "admin" ? [] : [classes, me.schoolId ?? null]
      ),
      query<{ owner_id: number | null; school_id: number | null }>(
        `SELECT owner_id, school_id FROM packages`
      ),
      query<{ n: string }>(
        me.role === "admin"
          ? `SELECT COUNT(*)::int AS n FROM schedules`
          : me.role === "guru"
            ? `SELECT COUNT(*)::int AS n FROM schedules WHERE rombel = ANY($1) AND school_id IS NOT DISTINCT FROM $2`
            : `SELECT COUNT(*)::int AS n FROM schedules WHERE rombel = $1 AND status = 'active'`,
        me.role === "admin" ? [] : me.role === "guru" ? [classes, me.schoolId ?? null] : [me.rombel]
      ),
      query<{ n: string; avg: string | null }>(
        me.role === "admin"
          ? `SELECT COUNT(*)::int AS n, AVG(score)::numeric(10,2) AS avg FROM attempts WHERE status = 'finished'`
          : me.role === "guru"
            ? `SELECT COUNT(*)::int AS n, AVG(a.score)::numeric(10,2) AS avg
               FROM attempts a JOIN students s ON s.id = a.student_id
               WHERE a.status = 'finished' AND s.rombel = ANY($1) AND s.school_id IS NOT DISTINCT FROM $2`
            : `SELECT COUNT(*)::int AS n, AVG(a.score)::numeric(10,2) AS avg
               FROM attempts a JOIN students s ON s.id = a.student_id
               WHERE a.status = 'finished' AND s.id = $1`,
        me.role === "admin" ? [] : me.role === "guru" ? [classes, me.schoolId ?? null] : [me.studentId]
      ),
      query<{
        id: number;
        student_name: string;
        rombel: string;
        schedule_title: string;
        status: string;
        score: number | null;
        started_at: string;
      }>(
        me.role === "admin"
          ? `SELECT a.id, s.name AS student_name, s.rombel, sc.title AS schedule_title,
                  a.status, a.score, a.started_at
             FROM attempts a JOIN students s ON s.id = a.student_id
             JOIN schedules sc ON sc.id = a.schedule_id
             ORDER BY a.started_at DESC LIMIT 8`
          : me.role === "guru"
            ? `SELECT a.id, s.name AS student_name, s.rombel, sc.title AS schedule_title,
                    a.status, a.score, a.started_at
               FROM attempts a JOIN students s ON s.id = a.student_id
               JOIN schedules sc ON sc.id = a.schedule_id
               WHERE s.rombel = ANY($1) AND s.school_id IS NOT DISTINCT FROM $2
               ORDER BY a.started_at DESC LIMIT 8`
            : `SELECT a.id, s.name AS student_name, s.rombel, sc.title AS schedule_title,
                    a.status, a.score, a.started_at
               FROM attempts a JOIN students s ON s.id = a.student_id
               JOIN schedules sc ON sc.id = a.schedule_id
               WHERE s.id = $1
               ORDER BY a.started_at DESC LIMIT 8`,
        me.role === "admin" ? [] : me.role === "guru" ? [classes, me.schoolId ?? null] : [me.studentId]
      ),
      query<{ value: string }>(
        `SELECT value FROM settings WHERE key = 'school_name'`
      ),
      query<{ value: string }>(
        `SELECT value FROM settings WHERE key = 'app_title'`
      ),
    ]);
  const packageCount = pkgs.rows.filter((p) => canSeePackage(me, p)).length;

  return NextResponse.json({
    studentCount: Number(students.rows[0]?.n ?? 0),
    packageCount,
    scheduleCount: Number(schedules.rows[0]?.n ?? 0),
    finishedCount: Number(finished.rows[0]?.n ?? 0),
    avgScore: finished.rows[0]?.avg ? Number(finished.rows[0].avg) : null,
    recentAttempts: recent.rows,
    classes,
    role: me.role,
    schoolName: school.rows[0]?.value ?? "",
    appTitle: appTitle.rows[0]?.value?.trim() || "TKA SIMULATOR",
  });
}
