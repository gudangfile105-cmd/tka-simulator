import { NextResponse } from "next/server";
import { getPool, query } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Satukan / ganti nama rombel (admin saja).
 * GET  ?from=X  -> jumlah siswa, penugasan guru, dan jadwal yang terdampak.
 * POST {from, to} -> pindahkan semuanya ke nama baru (idempotent).
 */
export async function GET(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const from = new URL(req.url).searchParams.get("from") ?? "";
  if (!from) return NextResponse.json({ error: "Nama lama wajib diisi." }, { status: 400 });
  const s = await query<{ n: string }>(
    `SELECT COUNT(*)::int AS n FROM students WHERE rombel = $1`,
    [from]
  );
  const a = await query<{ n: string }>(
    `SELECT COUNT(*)::int AS n FROM teacher_classes WHERE class_name = $1`,
    [from]
  );
  const j = await query<{ n: string }>(
    `SELECT COUNT(*)::int AS n FROM schedules WHERE rombel = $1`,
    [from]
  );
  return NextResponse.json({
    from,
    students: Number(s.rows[0]?.n ?? 0),
    assignments: Number(a.rows[0]?.n ?? 0),
    schedules: Number(j.rows[0]?.n ?? 0),
  });
}

export async function POST(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const from = String(body.from ?? "").trim();
  const to = String(body.to ?? "").trim();
  if (!from || !to) {
    return NextResponse.json(
      { error: "Nama lama dan nama baru wajib diisi." },
      { status: 400 }
    );
  }
  if (from === to) {
    return NextResponse.json(
      { error: "Nama lama dan nama baru sama." },
      { status: 400 }
    );
  }
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const s = await client.query(
      `UPDATE students SET rombel = $2 WHERE rombel = $1`,
      [from, to]
    );
    const a = await client.query(
      `UPDATE teacher_classes SET class_name = $2 WHERE class_name = $1
       AND NOT EXISTS (
         SELECT 1 FROM teacher_classes tc2
         WHERE tc2.user_id = teacher_classes.user_id AND tc2.class_name = $2
       )`,
      [from, to]
    );
    // Hapus penugasan ganda yang tersisa (guru yang sudah punya nama tujuan).
    await client.query(
      `DELETE FROM teacher_classes WHERE class_name = $1`,
      [from]
    );
    const j = await client.query(
      `UPDATE schedules SET rombel = $2 WHERE rombel = $1`,
      [from, to]
    );
    await client.query("COMMIT");
    return NextResponse.json({
      ok: true,
      studentsUpdated: s.rowCount ?? 0,
      assignmentsUpdated: a.rowCount ?? 0,
      schedulesUpdated: j.rowCount ?? 0,
    });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error(e);
    return NextResponse.json(
      { error: "Gagal menyatukan nama kelas." },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
