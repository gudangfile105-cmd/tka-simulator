import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { makeToken } from "@/lib/token";

export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const s = await query<{ rombel: string; owner_id: number | null }>(
    `SELECT sc.rombel, p.owner_id FROM schedules sc
     JOIN packages p ON p.id = sc.package_id WHERE sc.id = $1`,
    [id]
  );
  if (s.rows.length === 0) {
    return NextResponse.json({ error: "Jadwal tidak ditemukan." }, { status: 404 });
  }
  if (me.role === "guru") {
    const row = s.rows[0];
    const allowed =
      (me.classes ?? []).includes(row.rombel) &&
      (row.owner_id === null || row.owner_id === me.id);
    if (!allowed) {
      return NextResponse.json({ error: "Jadwal ini bukan hak Anda." }, { status: 403 });
    }
  }
  let token = makeToken();
  for (let i = 0; i < 5; i++) {
    const dup = await query(`SELECT id FROM schedules WHERE token = $1`, [token]);
    if (dup.rows.length === 0) break;
    token = makeToken();
  }
  await query(`UPDATE schedules SET token = $1 WHERE id = $2`, [token, id]);
  return NextResponse.json({ ok: true, token });
}
