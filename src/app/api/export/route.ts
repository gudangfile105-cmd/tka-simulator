import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Ekspor seluruh data sebagai JSON (admin saja). Kepemilikan paket ikut terbawa. */
export async function GET() {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const [settings, users, students, teacherClasses, packages, questions, schedules, attempts, violations] =
    await Promise.all([
      // Kunci API Gemini tidak ikut diekspor (kredensial — atur ulang di tujuan).
      query(`SELECT key, value FROM settings WHERE key <> 'gemini_api_key'`),
      query(`SELECT id, name, username, password_hash, role, locked, created_at FROM users ORDER BY id`),
      query(`SELECT id, user_id, name, nis, rombel, room, created_at FROM students ORDER BY id`),
      query(`SELECT id, user_id, class_name FROM teacher_classes ORDER BY id`),
      query(`SELECT id, title, subject, description, owner_id, created_at FROM packages ORDER BY id`),
      query(`SELECT id, package_id, question_text, options, correct_index, weight, image_url, sort_order, type, answer FROM questions ORDER BY id`),
      query(`SELECT id, package_id, title, rombel, token, duration_minutes, starts_at, ends_at, status, created_at FROM schedules ORDER BY id`),
      query(`SELECT id, student_id, schedule_id, status, answers, doubt, score, started_at, finished_at FROM attempts ORDER BY id`),
      query(`SELECT id, attempt_id, type, detail, created_at FROM violation_logs ORDER BY id`),
    ]);
  return NextResponse.json({
    exportedAt: new Date().toISOString(),
    app: "aplikasi-ujian-sekolah",
    version: 1,
    settings: settings.rows,
    users: users.rows,
    students: students.rows,
    teacherClasses: teacherClasses.rows,
    packages: packages.rows,
    questions: questions.rows,
    schedules: schedules.rows,
    attempts: attempts.rows,
    violationLogs: violations.rows,
  });
}
