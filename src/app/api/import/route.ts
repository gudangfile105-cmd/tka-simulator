import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { normalizeRombel } from "@/lib/student-identity";

export const dynamic = "force-dynamic";

/**
 * Impor JSON hasil ekspor (admin saja). Upsert berdasarkan kunci unik,
 * jadi impor berulang aman. Kepemilikan paket (owner_id) ikut terbawa;
 * owner_id yang tidak ditemukan diubah menjadi NULL (Paket bersama).
 */
export async function POST(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const data = await req.json();
  const counts: Record<string, number> = {};

  const upsert = async (sql: string, params: unknown[]) => {
    await query(sql, params);
  };

  if (Array.isArray(data.settings)) {
    for (const s of data.settings) {
      // Kunci API Gemini tidak ikut diimpor (kredensial — atur ulang manual).
      if (s.key === "gemini_api_key") continue;
      await upsert(
        `INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [s.key, s.value]
      );
    }
    counts.settings = data.settings.length;
  }
  if (Array.isArray(data.users)) {
    for (const u of data.users) {
      await upsert(
        `INSERT INTO users (id, name, username, password_hash, role, locked)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (username) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash,
           role = EXCLUDED.role, locked = EXCLUDED.locked`,
        [u.id, u.name, u.username, u.password_hash, u.role, !!u.locked]
      );
    }
    counts.users = data.users.length;
    await query(`SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT MAX(id) FROM users))`);
  }
  if (Array.isArray(data.students)) {
    for (const s of data.students) {
      await upsert(
        `INSERT INTO students (id, user_id, name, nis, rombel, room)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (nis) DO UPDATE SET name = EXCLUDED.name, rombel = EXCLUDED.rombel,
           room = EXCLUDED.room, user_id = EXCLUDED.user_id`,
        [s.id, s.user_id ?? null, s.name, s.nis, normalizeRombel(s.rombel), s.room ?? null]
      );
    }
    counts.students = data.students.length;
    await query(`SELECT setval(pg_get_serial_sequence('students', 'id'), (SELECT MAX(id) FROM students))`);
  }
  if (Array.isArray(data.teacherClasses)) {
    for (const t of data.teacherClasses) {
      await upsert(
        `INSERT INTO teacher_classes (user_id, class_name) VALUES ($1, $2)
         ON CONFLICT (user_id, class_name) DO NOTHING`,
        [t.user_id, normalizeRombel(t.class_name)]
      );
    }
    counts.teacherClasses = data.teacherClasses.length;
  }
  if (Array.isArray(data.packages)) {
    for (const p of data.packages) {
      const owner = p.owner_id
        ? (await query(`SELECT id FROM users WHERE id = $1`, [p.owner_id])).rows[0]?.id ?? null
        : null;
      await upsert(
        `INSERT INTO packages (id, title, subject, description, owner_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, subject = EXCLUDED.subject,
           description = EXCLUDED.description, owner_id = EXCLUDED.owner_id`,
        [p.id, p.title, p.subject ?? "", p.description ?? "", owner]
      );
    }
    counts.packages = data.packages.length;
    await query(`SELECT setval(pg_get_serial_sequence('packages', 'id'), (SELECT MAX(id) FROM packages))`);
  }
  if (Array.isArray(data.questions)) {
    for (const q of data.questions) {
      await upsert(
        `INSERT INTO questions (id, package_id, question_text, options, correct_index, weight, image_url, sort_order, type, answer)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO UPDATE SET question_text = EXCLUDED.question_text, options = EXCLUDED.options,
           correct_index = EXCLUDED.correct_index, weight = EXCLUDED.weight,
           image_url = EXCLUDED.image_url, sort_order = EXCLUDED.sort_order,
           type = EXCLUDED.type, answer = EXCLUDED.answer`,
        [
          q.id,
          q.package_id,
          q.question_text,
          JSON.stringify(q.options),
          q.correct_index,
          q.weight ?? 1,
          q.image_url ?? null,
          q.sort_order ?? 0,
          typeof q.type === "string" && q.type ? q.type : "pilihan_ganda",
          q.answer ? JSON.stringify(q.answer) : null,
        ]
      );
    }
    counts.questions = data.questions.length;
    await query(`SELECT setval(pg_get_serial_sequence('questions', 'id'), (SELECT MAX(id) FROM questions))`);
  }
  if (Array.isArray(data.schedules)) {
    for (const s of data.schedules) {
      await upsert(
        `INSERT INTO schedules (id, package_id, title, rombel, token, duration_minutes, starts_at, ends_at, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (token) DO UPDATE SET package_id = EXCLUDED.package_id, title = EXCLUDED.title,
           rombel = EXCLUDED.rombel, duration_minutes = EXCLUDED.duration_minutes,
           starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, status = EXCLUDED.status`,
        [
          s.id,
          s.package_id,
          s.title,
          normalizeRombel(s.rombel),
          s.token,
          s.duration_minutes ?? 60,
          s.starts_at ?? null,
          s.ends_at ?? null,
          s.status ?? "active",
        ]
      );
    }
    counts.schedules = data.schedules.length;
    await query(`SELECT setval(pg_get_serial_sequence('schedules', 'id'), (SELECT MAX(id) FROM schedules))`);
  }
  if (Array.isArray(data.attempts)) {
    for (const a of data.attempts) {
      await upsert(
        `INSERT INTO attempts (id, student_id, schedule_id, status, answers, doubt, score, started_at, finished_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          a.id,
          a.student_id,
          a.schedule_id,
          a.status ?? "finished",
          JSON.stringify(a.answers ?? {}),
          JSON.stringify(a.doubt ?? []),
          a.score ?? null,
          a.started_at ?? new Date().toISOString(),
          a.finished_at ?? null,
        ]
      );
    }
    counts.attempts = data.attempts.length;
    await query(`SELECT setval(pg_get_serial_sequence('attempts', 'id'), (SELECT MAX(id) FROM attempts))`);
  }
  if (Array.isArray(data.violationLogs)) {
    for (const v of data.violationLogs) {
      await upsert(
        `INSERT INTO violation_logs (id, attempt_id, type, detail, created_at)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING`,
        [v.id, v.attempt_id, v.type, v.detail ?? null, v.created_at ?? new Date().toISOString()]
      );
    }
    counts.violationLogs = data.violationLogs.length;
    await query(`SELECT setval(pg_get_serial_sequence('violation_logs', 'id'), (SELECT MAX(id) FROM violation_logs))`);
  }

  return NextResponse.json({ ok: true, counts });
}
