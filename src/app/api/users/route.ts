import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { hashPassword, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const r = await query<{
    id: number;
    name: string;
    username: string;
    role: string;
    locked: boolean;
    school_id: number | null;
    school_name: string | null;
    created_at: string;
  }>(
    // Akun Petugas HANYA admin + guru/sekolah sungguhan. Akun internal
    // siswa (role 'siswa', dibuat otomatis saat siswa login) TIDAK boleh
    // muncul di sini — mereka tampil di tab "Data Siswa yang Login"
    // (/api/student-logins). Pemisahan ditegakkan di server, bukan UI.
    `SELECT u.id, u.name, u.username, u.role, u.locked, u.school_id, s.name AS school_name, u.created_at
       FROM users u LEFT JOIN schools s ON s.id = u.school_id
      WHERE u.role IN ('admin', 'guru')
      ORDER BY u.role, u.name`
  );
  const classes = await query<{ user_id: number; class_name: string }>(
    `SELECT user_id, class_name FROM teacher_classes ORDER BY class_name`
  );
  const byUser = new Map<number, string[]>();
  for (const c of classes.rows) {
    const arr = byUser.get(c.user_id) ?? [];
    arr.push(c.class_name);
    byUser.set(c.user_id, arr);
  }
  return NextResponse.json({
    users: r.rows.map((u) => ({ ...u, classes: byUser.get(u.id) ?? [] })),
  });
}

export async function POST(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const name = String(body.name ?? "").trim();
  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");
  const role = String(body.role ?? "");
  const classes: string[] = Array.isArray(body.classes)
    ? body.classes.map((c: unknown) => String(c).trim()).filter(Boolean)
    : [];

  if (!name || !username || !password || !["admin", "guru"].includes(role)) {
    return NextResponse.json(
      { error: "Nama, username, kata sandi, dan peran wajib diisi." },
      { status: 400 }
    );
  }
  if (role === "guru" && classes.length === 0) {
    return NextResponse.json(
      { error: "Guru wajib memiliki minimal satu kelas yang diampu." },
      { status: 400 }
    );
  }
  const exists = await query(`SELECT id FROM users WHERE username = $1`, [username]);
  if (exists.rows.length > 0) {
    return NextResponse.json(
      { error: "Username sudah dipakai." },
      { status: 400 }
    );
  }
  const schoolId = body.school_id ? Number(body.school_id) : null;
  if (schoolId !== null) {
    const sc = await query(`SELECT id FROM schools WHERE id = $1`, [schoolId]);
    if (sc.rows.length === 0) {
      return NextResponse.json({ error: "Sekolah tidak ditemukan." }, { status: 400 });
    }
  }
  const r = await query<{ id: number }>(
    `INSERT INTO users (name, username, password_hash, role, school_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [name, username, await hashPassword(password), role, schoolId]
  );
  const id = r.rows[0].id;
  if (role === "guru") {
    for (const c of [...new Set(classes)]) {
      await query(
        `INSERT INTO teacher_classes (user_id, class_name) VALUES ($1, $2)
         ON CONFLICT (user_id, class_name) DO NOTHING`,
        [id, c]
      );
    }
  }
  return NextResponse.json({ ok: true, id });
}
