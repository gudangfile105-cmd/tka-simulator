import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { createSession, sessionCookie, verifyPassword } from "@/lib/auth";

export const dynamic = "force-dynamic";

// Pengunci percobaan login (admin & guru saja; siswa masuk tanpa kata sandi).
// 5 kali kata sandi salah berturut-turut -> akun terkunci 15 menit.
// Kunci ini otomatis lepas sendiri, jadi tidak ada risiko admin terkunci
// permanen menjelang ujian. Kolomnya dibuat oleh kunci-login-admin-guru.sql
// (atau db:setup pada database baru). Bila kolom belum ada di database
// (zip sudah diunggah tapi SQL belum dijalankan), login tetap jalan seperti
// biasa tanpa pengunci — gagal terbuka (fail-open), bukan gagal tertutup.
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

type LoginRow = {
  id: number;
  name: string;
  username: string;
  role: string;
  locked: boolean;
  password_hash: string;
  failed_login_count: number | null;
  locked_until: string | null;
};

export async function POST(req: Request) {
  try {
    const { username, password } = await req.json();
    if (!username || !password) {
      return NextResponse.json(
        { error: "Username dan kata sandi wajib diisi." },
        { status: 400 }
      );
    }
    const name = String(username).trim();

    // Ambil baris pengguna beserta hitungan gagal. Bila kolom pengunci
    // belum ada (kode 42703 = undefined_column), ulangi tanpa kolom itu
    // dan lanjutkan tanpa pengunci.
    let u: LoginRow | undefined;
    let lockoutEnabled = true;
    try {
      const r = await query<LoginRow>(
        `SELECT id, name, username, role, locked, password_hash,
                failed_login_count, locked_until
         FROM users WHERE username = $1`,
        [name]
      );
      u = r.rows[0];
    } catch (e) {
      if ((e as { code?: string }).code !== "42703") throw e;
      lockoutEnabled = false;
      const r = await query<LoginRow>(
        `SELECT id, name, username, role, locked, password_hash
         FROM users WHERE username = $1`,
        [name]
      );
      u = r.rows[0];
    }

    if (u && lockoutEnabled && u.locked_until) {
      const until = new Date(u.locked_until).getTime();
      const remainingMs = until - Date.now();
      if (remainingMs > 0) {
        const minutes = Math.max(1, Math.ceil(remainingMs / 60000));
        return NextResponse.json(
          {
            error: `Terlalu banyak percobaan gagal. Akun terkunci, coba lagi dalam ${minutes} menit.`,
          },
          { status: 429 }
        );
      }
    }

    if (!u || !(await verifyPassword(String(password), u.password_hash))) {
      // Kata sandi salah (atau username tidak ada): hitung hanya bila
      // penggunanya ada dan kolom pengunci tersedia. Username yang tidak
      // dikenal sengaja tidak dihitung, supaya penyerang tidak bisa
      // mengunci akun yang bahkan tidak ada — dan pesannya tetap generik.
      if (u && lockoutEnabled) {
        const failed = (u.failed_login_count ?? 0) + 1;
        await query(
          `UPDATE users SET
             failed_login_count = $2::int,
             locked_until = CASE WHEN $2::int >= $3::int
               THEN NOW() + ($4::text || ' minutes')::interval
               ELSE locked_until END
           WHERE id = $1`,
          [u.id, failed, MAX_FAILED, String(LOCK_MINUTES)]
        ).catch(() => undefined);
      }
      return NextResponse.json(
        { error: "Username atau kata sandi salah." },
        { status: 401 }
      );
    }
    if (u.role === "siswa") {
      // Siswa tidak lagi masuk dengan NIS/kata sandi — pakai nama + kelas
      // di halaman login siswa.
      return NextResponse.json(
        { error: "Siswa masuk dengan nama dan kelas (tab Siswa)." },
        { status: 400 }
      );
    }
    if (u.locked) {
      return NextResponse.json(
        { error: "Akun dikunci oleh pengawas. Hubungi admin." },
        { status: 403 }
      );
    }
    // Login berhasil: reset hitungan gagal dan buka kunci waktu.
    if (lockoutEnabled) {
      await query(
        `UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1`,
        [u.id]
      ).catch(() => undefined);
    }
    const token = await createSession(u.id);
    const res = NextResponse.json({
      ok: true,
      user: { id: u.id, name: u.name, username: u.username, role: u.role },
    });
    res.cookies.set(sessionCookie(token));
    return res;
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Terjadi kesalahan server." }, { status: 500 });
  }
}
