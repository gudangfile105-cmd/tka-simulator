import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { allClasses, visibleClasses } from "@/lib/scope";
import {
  normalizeStudentName,
  normalizeRombel,
} from "@/lib/student-identity";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const classes = await visibleClasses(me);
  // Daftar siswa + daftar semua kelas independen — jalankan serentak.
  const [r, all] = await Promise.all([
    query<{
      id: number;
      name: string;
      nis: string;
      rombel: string;
      room: string | null;
      locked: boolean;
      has_account: boolean;
    }>(
      me.role === "admin"
        ? `SELECT s.id, s.name, s.nis, s.rombel, s.room, COALESCE(u.locked, false) AS locked,
                  (u.id IS NOT NULL) AS has_account
           FROM students s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.rombel, s.name`
        : `SELECT s.id, s.name, s.nis, s.rombel, s.room, COALESCE(u.locked, false) AS locked,
                  (u.id IS NOT NULL) AS has_account
           FROM students s LEFT JOIN users u ON u.id = s.user_id
           WHERE s.rombel = ANY($1) AND s.school_id IS NOT DISTINCT FROM $2 ORDER BY s.rombel, s.name`,
      me.role === "admin" ? [] : [classes, me.schoolId ?? null]
    ),
    allClasses(),
  ]);
  // Guru hanya ditawari kelas yang diampunya di formulir tambah/ubah.
  return NextResponse.json({ students: r.rows, classes: me.role === "admin" ? all : classes });
}

export async function POST(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  // Form ini hanya alat koreksi data — siswa mendaftar sendiri lewat
  // login nama + kelas, jadi tidak ada kata sandi dan tidak dibuatkan akun.
  // Nomor peserta boleh dikosongkan (diisi otomatis P-0001, ...).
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
  // Guru hanya boleh menambah siswa ke kelas yang diampunya.
  if (me.role === "guru") {
    const mine = await visibleClasses(me);
    if (!mine.includes(rombel)) {
      return NextResponse.json(
        { error: "Kelas ini bukan kelas yang Anda ampu." },
        { status: 403 }
      );
    }
  }
  const schoolId = me.role === "guru" ? (me.schoolId ?? null) : (body.school_id ? Number(body.school_id) : null);
  const dupName = await query(
    `SELECT id FROM students WHERE LOWER(name) = LOWER($1) AND rombel = $2 AND school_id IS NOT DISTINCT FROM $3`,
    [name, rombel, schoolId]
  );
  if (dupName.rows.length > 0) {
    return NextResponse.json(
      { error: "Siswa dengan nama dan kelas tersebut sudah terdaftar." },
      { status: 400 }
    );
  }
  if (nis) {
    const exists = await query(`SELECT id FROM students WHERE nis = $1`, [nis]);
    if (exists.rows.length > 0) {
      return NextResponse.json({ error: "No. peserta sudah terdaftar." }, { status: 400 });
    }
  }
  const r = await query<{ id: number }>(
    nis
      ? `INSERT INTO students (user_id, school_id, name, nis, rombel, room)
         VALUES (NULL, $1, $2, $3, $4, $5) RETURNING id`
      : `INSERT INTO students (user_id, school_id, name, nis, rombel, room)
         VALUES (NULL, $1, $2, 'P-' || LPAD(nextval('student_no_seq')::text, 4, '0'), $3, $4)
         RETURNING id`,
    nis ? [schoolId, name, nis, rombel, room] : [schoolId, name, rombel, room]
  );
  return NextResponse.json({ ok: true, id: r.rows[0].id });
}
