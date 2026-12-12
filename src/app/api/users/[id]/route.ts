import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { hashPassword, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function getUser(id: string) {
  const r = await query<{
    id: number;
    name: string;
    username: string;
    role: string;
    locked: boolean;
    school_id: number | null;
  }>(`SELECT id, name, username, role, locked, school_id FROM users WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const u = await getUser(id);
  if (!u) return NextResponse.json({ error: "Petugas tidak ditemukan." }, { status: 404 });
  const c = await query<{ class_name: string }>(
    `SELECT class_name FROM teacher_classes WHERE user_id = $1 ORDER BY class_name`,
    [id]
  );
  return NextResponse.json({ user: { ...u, classes: c.rows.map((x) => x.class_name) } });
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const u = await getUser(id);
  if (!u) return NextResponse.json({ error: "Petugas tidak ditemukan." }, { status: 404 });
  const body = await req.json();
  const name = String(body.name ?? u.name).trim();
  const role = String(body.role ?? u.role);
  const locked = body.locked === true;
  const classes: string[] = Array.isArray(body.classes)
    ? body.classes.map((c: unknown) => String(c).trim()).filter(Boolean)
    : (await query<{ class_name: string }>(`SELECT class_name FROM teacher_classes WHERE user_id = $1`, [id])).rows.map((r) => r.class_name);

  if (!["admin", "guru"].includes(role)) {
    return NextResponse.json({ error: "Peran tidak valid." }, { status: 400 });
  }
  if (role === "guru" && classes.length === 0) {
    return NextResponse.json(
      { error: "Guru wajib memiliki minimal satu kelas yang diampu." },
      { status: 400 }
    );
  }
  if (u.role === "siswa") {
    return NextResponse.json(
      { error: "Akun ini akun siswa yang pernah login, bukan Akun Petugas. Kelola lewat tab Data Siswa yang Login / Data Siswa." },
      { status: 400 }
    );
  }
  const schoolId = body.school_id === null ? null : body.school_id ? Number(body.school_id) : u.school_id;
  if (schoolId !== null) {
    const sc = await query(`SELECT id FROM schools WHERE id = $1`, [schoolId]);
    if (sc.rows.length === 0) {
      return NextResponse.json({ error: "Sekolah tidak ditemukan." }, { status: 400 });
    }
  }
  await query(`UPDATE users SET name = $1, role = $2, locked = $3, school_id = $4 WHERE id = $5`, [
    name,
    role,
    locked,
    schoolId,
    id,
  ]);
  if (typeof body.password === "string" && body.password.length > 0) {
    await query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [
      await hashPassword(body.password),
      id,
    ]);
  }
  await query(`DELETE FROM teacher_classes WHERE user_id = $1`, [id]);
  if (role === "guru") {
    for (const c of [...new Set(classes)]) {
      await query(
        `INSERT INTO teacher_classes (user_id, class_name) VALUES ($1, $2)
         ON CONFLICT (user_id, class_name) DO NOTHING`,
        [id, c]
      );
    }
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const target = await getUser(id);
  if (target?.role === "siswa") {
    return NextResponse.json(
      { error: "Akun siswa tidak dihapus lewat Akun Petugas. Hapus lewat Data Siswa bila memang perlu." },
      { status: 400 }
    );
  }
  if (Number(id) === me.id) {
    return NextResponse.json(
      { error: "Akun sendiri tidak bisa dihapus." },
      { status: 400 }
    );
  }
  await query(`DELETE FROM users WHERE id = $1`, [id]);
  return NextResponse.json({ ok: true });
}
