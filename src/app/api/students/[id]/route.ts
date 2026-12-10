import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { allClasses, visibleClasses } from "@/lib/scope";
import {
  normalizeStudentName,
  normalizeRombel,
} from "@/lib/student-identity";

export const dynamic = "force-dynamic";

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const body = await req.json();
  // Koreksi data saja — tidak ada kata sandi; nomor peserta boleh
  // dikosongkan (pakai yang sudah ada).
  const name = normalizeStudentName(String(body.name ?? ""));
  const nis = String(body.nis ?? "").trim();
  const rombel = normalizeRombel(String(body.rombel ?? ""));
  const room = String(body.room ?? "").trim() || null;
  if (!name || !rombel) {
    return NextResponse.json(
      { error: "Nama dan rombel wajib diisi." },
      { status: 400 }
    );
  }
  const cur = await query<{ user_id: number | null; nis: string; rombel: string; school_id: number | null }>(
    `SELECT user_id, nis, rombel, school_id FROM students WHERE id = $1`,
    [id]
  );
  if (cur.rows.length === 0) {
    return NextResponse.json({ error: "Siswa tidak ditemukan." }, { status: 404 });
  }
  // Guru hanya boleh mengubah siswa di kelas yang diampunya, dan tidak
  // boleh memindahkan siswa ke kelas lain yang bukan ampuannya.
  if (me.role === "guru") {
    const mine = await visibleClasses(me);
    if (!mine.includes(normalizeRombel(cur.rows[0].rombel)) || !mine.includes(rombel) || (cur.rows[0].school_id !== null && me.schoolId !== null && cur.rows[0].school_id !== me.schoolId)) {
      return NextResponse.json(
        { error: "Siswa ini bukan kelas Anda." },
        { status: 403 }
      );
    }
  }
  const dupName = await query(
    `SELECT id FROM students
     WHERE LOWER(name) = LOWER($1) AND rombel = $2 AND id <> $3`,
    [name, rombel, id]
  );
  if (dupName.rows.length > 0) {
    return NextResponse.json(
      { error: "Siswa dengan nama dan kelas tersebut sudah terdaftar." },
      { status: 400 }
    );
  }
  const newNis = nis || cur.rows[0].nis;
  if (nis && nis !== cur.rows[0].nis) {
    const dup = await query(`SELECT id FROM students WHERE nis = $1`, [nis]);
    if (dup.rows.length > 0) {
      return NextResponse.json({ error: "No. peserta sudah terdaftar." }, { status: 400 });
    }
  }
  await query(
    `UPDATE students SET name = $1, nis = $2, rombel = $3, room = $4 WHERE id = $5`,
    [name, newNis, rombel, room, id]
  );
  if (cur.rows[0].user_id) {
    // Username internal tidak dipakai untuk login lagi — hanya nama yang
    // diselaraskan.
    await query(`UPDATE users SET name = $1 WHERE id = $2`, [
      name,
      cur.rows[0].user_id,
    ]);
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
  const cur = await query<{ user_id: number | null }>(
    `SELECT user_id FROM students WHERE id = $1`,
    [id]
  );
  await query(`DELETE FROM students WHERE id = $1`, [id]);
  if (cur.rows[0]?.user_id) {
    await query(`DELETE FROM users WHERE id = $1`, [cur.rows[0].user_id]);
  }
  return NextResponse.json({ ok: true });
}
