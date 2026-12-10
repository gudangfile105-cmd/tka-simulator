import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { computeScore } from "@/lib/score";

export const dynamic = "force-dynamic";

/** Selesaikan ujian: hitung nilai otomatis dan tampilkan langsung. */
export async function POST(req: Request) {
  const me = await requireUser(["siswa"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const attemptId = Number(body.attemptId);
  if (!me.studentId) {
    return NextResponse.json({ error: "Siswa tidak ditemukan." }, { status: 400 });
  }
  const att = await query<{
    id: number;
    schedule_id: number;
    status: string;
    score: number | null;
    answers: Record<string, unknown>;
  }>(
    `SELECT id, schedule_id, status, score, answers FROM attempts
     WHERE id = $1 AND student_id = $2`,
    [attemptId, me.studentId]
  );
  if (att.rows.length === 0) {
    return NextResponse.json({ error: "Attempt tidak ditemukan." }, { status: 404 });
  }
  const a = att.rows[0];
  if (a.status === "finished") {
    // Sudah dinilai sebelumnya — kembalikan nilai yang tersimpan,
    // jangan hitung ulang (klik ganda / dua tab tidak boleh mengubah nilai).
    return NextResponse.json({ ok: true, alreadyFinished: true, score: a.score });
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
    [a.schedule_id]
  );
  const { score, correct, total, manual } = computeScore(qs.rows, a.answers ?? {});
  await query(
    `UPDATE attempts SET status = 'finished', score = $1, finished_at = NOW() WHERE id = $2`,
    [score, attemptId]
  );
  return NextResponse.json({ ok: true, score, correct, total, manual });
}
