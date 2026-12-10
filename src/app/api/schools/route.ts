import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Daftar sekolah. Admin: semua. Guru: sekolahnya saja. */
export async function GET() {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const r = await query<{ id: number; name: string; address: string; student_count: string; teacher_name: string | null }>(
    `SELECT s.id, s.name, s.address,
            (SELECT COUNT(*) FROM students st WHERE st.school_id = s.id) AS student_count,
            (SELECT u.name FROM users u WHERE u.role = 'guru' AND u.school_id = s.id ORDER BY u.id LIMIT 1) AS teacher_name
     FROM schools s ORDER BY s.name`
  );
  const rows = me.role === "admin" ? r.rows : r.rows.filter((s) => s.id === me.schoolId);
  return NextResponse.json({ schools: rows.map((s) => ({ ...s, student_count: Number(s.student_count) })) });
}

/** Admin membuat sekolah baru. */
export async function POST(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const name = String(body.name ?? "").trim();
  const address = String(body.address ?? "").trim();
  if (!name || name.length > 150) return NextResponse.json({ error: "Nama sekolah wajib diisi (maks. 150 karakter)." }, { status: 400 });
  const r = await query<{ id: number }>(
    `INSERT INTO schools (name, address) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING RETURNING id`,
    [name, address]
  );
  if (!r.rows[0]) return NextResponse.json({ error: "Sekolah dengan nama itu sudah ada." }, { status: 400 });
  return NextResponse.json({ ok: true, id: r.rows[0].id });
}
