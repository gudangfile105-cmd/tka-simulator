import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { allClasses } from "@/lib/scope";
import { normalizeRombel } from "@/lib/student-identity";

export const dynamic = "force-dynamic";

/** Daftar penugasan kelas semua guru (admin). */
export async function GET() {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const teachers = await query<{ id: number; name: string; username: string }>(
    `SELECT id, name, username FROM users WHERE role = 'guru' ORDER BY name`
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
    teachers: teachers.rows.map((t) => ({
      ...t,
      classes: byUser.get(t.id) ?? [],
    })),
    allClasses: await allClasses(),
  });
}

/** Atur kelas yang diampu satu guru (mengganti seluruh daftar). */
export async function POST(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  const userId = Number(body.userId);
  const classes: string[] = Array.isArray(body.classes)
    ? [
        ...new Set(
          (body.classes as unknown[])
            .map((c) => normalizeRombel(String(c)))
            .filter(Boolean)
        ),
      ]
    : [];
  if (!userId || classes.length === 0) {
    return NextResponse.json(
      { error: "Pilih guru dan minimal satu kelas." },
      { status: 400 }
    );
  }
  const t = await query(`SELECT id FROM users WHERE id = $1 AND role = 'guru'`, [userId]);
  if (t.rows.length === 0) {
    return NextResponse.json({ error: "Guru tidak ditemukan." }, { status: 404 });
  }
  await query(`DELETE FROM teacher_classes WHERE user_id = $1`, [userId]);
  for (const c of [...new Set(classes)]) {
    await query(
      `INSERT INTO teacher_classes (user_id, class_name) VALUES ($1, $2)
       ON CONFLICT (user_id, class_name) DO NOTHING`,
      [userId, c]
    );
  }
  return NextResponse.json({ ok: true });
}
