import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { query, withTx } from "@/lib/db";
import { createSession, sessionCookie, hashInternalPassword } from "@/lib/auth";
import {
  normalizeStudentName,
  resolveRombel,
  dedupeRombels,
} from "@/lib/student-identity";

export const dynamic = "force-dynamic";

/**
 * Login siswa dengan nama + kelas saja (tanpa NIS/kata sandi).
 *
 * Alur: cari siswa berdasarkan (nama, kelas) — pencocokan tidak membedakan
 * huruf besar/kecil dan spasi ganda. Bila belum ada, buat barisnya secara
 * otomatis dengan nomor peserta otomatis (P-0001, ...). Baris itu langsung
 * tampil di daftar siswa guru kelas tersebut, monitoring, hasil, dan
 * hitungan dashboard.
 *
 * Anti-duplikat: kelas pernah tersimpan dalam dua ejaan ("V" dari impor
 * Excel, "Kelas V" dari penugasan guru), dan pencocokan lama memakai
 * rombel persis — siswa yang sudah ada tidak ketemu lalu dibuatkan baris
 * baru. Sekarang pencocokan mengabaikan awalan "Kelas " (langkah 0 di
 * bawah), dan daftar kelas yang dikenal dibuang ejaan gandanya dengan
 * ejaan data siswa didahulukan, jadi ejaan hasil resolusi selalu sama.
 *
 * Atomisitas: pencocokan/pembuatan memakai upsert dengan indeks unik
 * (LOWER(name), rombel) di dalam satu transaksi, jadi dua perangkat yang
 * masuk sebagai siswa yang sama pada saat bersamaan tidak pernah membuat
 * dua baris atau memecah jawaban siswa. Akun pengguna internal (username
 * acak, kata sandi acak — tidak pernah ditampilkan) dibuat dan ditautkan
 * di transaksi yang sama, supaya sesi selalu menunjuk ke baris siswa
 * yang sama.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = normalizeStudentName(String(body.name ?? ""));
    if (!name || name.length > 100) {
      return NextResponse.json(
        { error: "Nama wajib diisi (maksimal 100 karakter)." },
        { status: 400 }
      );
    }
    if (!String(body.rombel ?? "").trim()) {
      return NextResponse.json(
        { error: "Kelas wajib dipilih." },
        { status: 400 }
      );
    }
    // Daftar kelas yang dikenal: siswa dulu (ejaannya yang menang),
    // lalu penugasan guru dan jadwal; ejaan ganda dibuang ("V" dan
    // "Kelas V" -> satu, bentuk tanpa awalan didahulukan). Urutan ini
    // deterministik — sebelumnya UNION tanpa ORDER BY membuat urutan
    // berubah-ubah dan ejaan hasil resolusi tidak bisa ditebak.
    const [st, tc, sc] = await Promise.all([
      query<{ rombel: string }>(`SELECT rombel FROM students ORDER BY rombel`),
      query<{ rombel: string }>(
        `SELECT class_name AS rombel FROM teacher_classes ORDER BY class_name`
      ),
      query<{ rombel: string }>(`SELECT rombel FROM schedules ORDER BY rombel`),
    ]);
    const known = dedupeRombels([
      ...st.rows.map((r) => r.rombel),
      ...tc.rows.map((r) => r.rombel),
      ...sc.rows.map((r) => r.rombel),
    ]);
    const rombel = resolveRombel(String(body.rombel), known);
    const schoolId = body.school_id !== undefined && body.school_id !== null && String(body.school_id) !== "" ? Number(body.school_id) : null;
    if (schoolId !== null && (!Number.isInteger(schoolId) || schoolId <= 0)) {
      return NextResponse.json({ error: "Sekolah tidak valid." }, { status: 400 });
    }
    if (schoolId !== null) {
      const sc = await query<{ id: number }>(`SELECT id FROM schools WHERE id = $1`, [schoolId]);
      if (!sc.rows[0]) return NextResponse.json({ error: "Sekolah tidak ditemukan." }, { status: 400 });
    }

    // Hash akun internal dihitung DI LUAR transaksi: bcrypt cost 10
    // menahan koneksi pool ~150ms — saat 150 siswa masuk bersamaan,
    // 150 hash berurutan membuat antrean koneksi menumpuk sampai
    // timeout. Akun internal memakai hashInternalPassword (cost 4,
    // ~4ms; kata sandinya acak 192-bit yang tak pernah diketik).
    // Dihitung sebelum transaksi supaya tidak pernah menahan koneksi.
    const internalUsername = `siswa-${randomBytes(6).toString("hex")}`;
    const internalPasswordHash = await hashInternalPassword(
      randomBytes(24).toString("hex")
    );

    const { studentId, userId, studentRombel } = await withTx(async (client) => {
      // 0) Cari dulu baris yang sudah ada dengan pencocokan yang
      //    mengabaikan awalan "Kelas " ("V" cocok dengan "Kelas V").
      //    Apa pun ejaan kelas yang diketik siswa, ia masuk ke baris
      //    yang sama — bukan baris baru. Ejaan tersimpan dipertahankan.
      const found = await client.query<{ id: number; rombel: string }>(
        `SELECT id, rombel FROM students
         WHERE LOWER(name) = LOWER($1)
           AND LOWER(REGEXP_REPLACE(rombel, '^kelas\\s+', '', 'i'))
             = LOWER(REGEXP_REPLACE($2, '^kelas\\s+', '', 'i'))
           AND COALESCE(school_id, 0) = COALESCE($3, 0)
         ORDER BY (user_id IS NULL), id LIMIT 1`,
        [name, rombel, schoolId]
      );
      let studentId: number;
      let studentRombel: string;
      if (found.rows[0]) {
        studentId = found.rows[0].id;
        studentRombel = found.rows[0].rombel;
      } else {
        // 1) Upsert atomik: pemenang INSERT, yang kalah mendapat 0 baris
        //    (INSERT yang berkonflik menunggu transaksi pemenang selesai).
        const ins = await client.query<{ id: number }>(
          `INSERT INTO students (user_id, school_id, name, nis, rombel)
           VALUES (NULL, $3, $1, 'P-' || LPAD(nextval('student_no_seq')::text, 4, '0'), $2)
           ON CONFLICT (LOWER(name), rombel, COALESCE(school_id, 0)) DO NOTHING RETURNING id`,
          [name, rombel, schoolId]
        );
        if (ins.rows[0]) {
          studentId = ins.rows[0].id;
          studentRombel = rombel;
        } else {
          const sel = await client.query<{ id: number; rombel: string }>(
            `SELECT id, rombel FROM students
             WHERE LOWER(name) = LOWER($1)
               AND LOWER(REGEXP_REPLACE(rombel, '^kelas\\s+', '', 'i'))
                 = LOWER(REGEXP_REPLACE($2, '^kelas\\s+', '', 'i'))
               AND COALESCE(school_id, 0) = COALESCE($3, 0)`,
            [name, rombel, schoolId]
          );
          if (!sel.rows[0]) {
            throw new Error("Gagal masuk. Coba lagi.");
          }
          studentId = sel.rows[0].id;
          studentRombel = sel.rows[0].rombel;
        }
      }

      // 2) Pastikan ada akun pengguna tertaut (dibuat saat pertama masuk).
      const cur = await client.query<{ user_id: number | null }>(
        `SELECT user_id FROM students WHERE id = $1`,
        [studentId]
      );
      let userId = cur.rows[0]?.user_id ?? null;
      if (!userId) {
        const u = await client.query<{ id: number }>(
          `INSERT INTO users (name, username, password_hash, role, school_id)
           VALUES ($1, $2, $3, 'siswa', $4) RETURNING id`,
          [name, internalUsername, internalPasswordHash, schoolId]
        );
        userId = u.rows[0].id;
        await client.query(
          `UPDATE students SET user_id = $1 WHERE id = $2`,
          [userId, studentId]
        );
      }
      return { studentId, userId, studentRombel };
    });

    const locked = await query<{ locked: boolean }>(
      `SELECT locked FROM users WHERE id = $1`,
      [userId]
    );
    if (locked.rows[0]?.locked) {
      return NextResponse.json(
        { error: "Akun dikunci oleh pengawas. Hubungi admin." },
        { status: 403 }
      );
    }

    const token = await createSession(userId);
    const res = NextResponse.json({
      ok: true,
      user: { id: userId, name, role: "siswa" },
      student: { id: studentId, name, rombel: studentRombel },
    });
    res.cookies.set(sessionCookie(token));
    return res;
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Terjadi kesalahan server." }, { status: 500 });
  }
}
