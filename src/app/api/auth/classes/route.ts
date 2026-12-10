import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { dedupeRombels } from "@/lib/student-identity";

export const dynamic = "force-dynamic";

/**
 * Daftar kelas yang dikenal sistem (dari data siswa, penugasan guru, dan
 * jadwal). Publik — dipakai dropdown kelas di halaman login siswa.
 * Siswa tetap boleh mengetik kelas baru bila kelasnya belum terdaftar.
 * Ejaan ganda dibuang ("V" dan "Kelas V" hanya tampil satu kali).
 */
export async function GET() {
  try {
    const [s, t, j] = await Promise.all([
      query<{ rombel: string }>(`SELECT rombel FROM students ORDER BY rombel`),
      query<{ rombel: string }>(
        `SELECT class_name AS rombel FROM teacher_classes ORDER BY class_name`
      ),
      query<{ rombel: string }>(`SELECT rombel FROM schedules ORDER BY rombel`),
    ]);
    const classes = dedupeRombels([
      ...s.rows.map((x) => x.rombel),
      ...t.rows.map((x) => x.rombel),
      ...j.rows.map((x) => x.rombel),
    ]).sort();
    let schools: { id: number; name: string }[] = [];
    try {
      const sc = await query<{ id: number; name: string }>(`SELECT id, name FROM schools ORDER BY name`);
      schools = sc.rows;
    } catch {
      schools = [];
    }
    return NextResponse.json({ classes, schools });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Terjadi kesalahan server." }, { status: 500 });
  }
}
