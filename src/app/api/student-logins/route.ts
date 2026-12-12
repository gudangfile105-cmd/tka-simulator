import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Data Siswa yang Login — tab tersendiri di halaman Data Sekolah &
 * Pengguna (admin saja), terpisah dari Akun Petugas.
 *
 * Siswa yang pernah login punya akun internal role 'siswa' di tabel
 * users (dibuat otomatis saat login nama + kelas) yang tertaut ke baris
 * students lewat students.user_id. Daftar ini mengambil akun-akun itu
 * beserta nama sekolahnya, bisa difilter per sekolah:
 *   GET /api/student-logins              -> semua sekolah
 *   GET /api/student-logins?schoolId=3   -> satu sekolah
 *   GET /api/student-logins?schoolId=none -> yang belum punya sekolah
 */
export async function GET(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const sp = new URL(req.url).searchParams;
  const raw = sp.get("schoolId");

  const conds: string[] = ["u.role = 'siswa'"];
  const params: unknown[] = [];
  if (raw === "none") {
    conds.push("COALESCE(s.school_id, u.school_id) IS NULL");
  } else if (raw) {
    const schoolId = Number(raw);
    if (!Number.isInteger(schoolId) || schoolId <= 0) {
      return NextResponse.json({ error: "Sekolah tidak valid." }, { status: 400 });
    }
    params.push(schoolId);
    conds.push(`COALESCE(s.school_id, u.school_id) = $${params.length}`);
  }

  const r = await query<{
    user_id: number;
    student_id: number | null;
    name: string;
    username: string;
    nis: string | null;
    rombel: string | null;
    school_id: number | null;
    school_name: string | null;
    locked: boolean;
    created_at: string;
  }>(
    `SELECT u.id AS user_id, s.id AS student_id,
            COALESCE(s.name, u.name) AS name, u.username,
            s.nis, s.rombel,
            COALESCE(s.school_id, u.school_id) AS school_id,
            sc.name AS school_name,
            u.locked, u.created_at
       FROM users u
       LEFT JOIN students s ON s.user_id = u.id
       LEFT JOIN schools sc ON sc.id = COALESCE(s.school_id, u.school_id)
      WHERE ${conds.join(" AND ")}
      ORDER BY sc.name NULLS LAST, COALESCE(s.name, u.name)`,
    params as never[]
  );
  return NextResponse.json({ studentLogins: r.rows });
}
