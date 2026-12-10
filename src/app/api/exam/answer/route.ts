import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function ownAttempt(me: { studentId?: number | null }, attemptId: number) {
  if (!me.studentId) return null;
  const r = await query<{
    id: number;
    status: string;
    started_at: string;
    duration_minutes: number;
  }>(
    `SELECT a.id, a.status, a.started_at, sc.duration_minutes
     FROM attempts a JOIN schedules sc ON sc.id = a.schedule_id
     WHERE a.id = $1 AND a.student_id = $2`,
    [attemptId, me.studentId]
  );
  return r.rows[0] ?? null;
}

// Batas waktu dihitung di server (jam perangkat siswa bisa meleset).
// Tenggang 60 detik untuk simpanan terakhir yang masih dalam perjalanan.
const ANSWER_GRACE_MS = 60 * 1000;

/** Simpan jawaban otomatis (autosave) + tanda ragu-ragu. */
export async function POST(req: Request) {
  const me = await requireUser(["siswa"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const attemptId = Number(body.attemptId);
  const att = await ownAttempt(me, attemptId);
  if (!att) return NextResponse.json({ error: "Attempt tidak ditemukan." }, { status: 404 });
  if (att.status !== "in_progress") {
    return NextResponse.json({ error: "Ujian sudah selesai." }, { status: 400 });
  }
  const deadline = new Date(att.started_at).getTime() + att.duration_minutes * 60 * 1000;
  if (Date.now() > deadline + ANSWER_GRACE_MS) {
    return NextResponse.json({ error: "Waktu ujian sudah berakhir." }, { status: 400 });
  }
  const answers = body.answers && typeof body.answers === "object" ? body.answers : {};
  const doubt = Array.isArray(body.doubt) ? body.doubt : [];
  await query(`UPDATE attempts SET answers = $1, doubt = $2 WHERE id = $3`, [
    JSON.stringify(answers),
    JSON.stringify(doubt),
    attemptId,
  ]);
  return NextResponse.json({ ok: true });
}
