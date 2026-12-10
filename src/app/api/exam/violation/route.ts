import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Catat pelanggaran (mis. pindah tab) selama ujian. */
export async function POST(req: Request) {
  const me = await requireUser(["siswa"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const attemptId = Number(body.attemptId);
  const type = String(body.type ?? "tab_switch");
  const detail = String(body.detail ?? "");
  if (!me.studentId) {
    return NextResponse.json({ error: "Siswa tidak ditemukan." }, { status: 400 });
  }
  const att = await query<{ id: number; status: string }>(
    `SELECT id, status FROM attempts WHERE id = $1 AND student_id = $2`,
    [attemptId, me.studentId]
  );
  if (att.rows.length === 0) {
    return NextResponse.json({ error: "Attempt tidak ditemukan." }, { status: 404 });
  }
  if (att.rows[0].status !== "in_progress") {
    return NextResponse.json({ ok: true });
  }
  await query(
    `INSERT INTO violation_logs (attempt_id, type, detail) VALUES ($1, $2, $3)`,
    [attemptId, type, detail || null]
  );
  return NextResponse.json({ ok: true });
}
