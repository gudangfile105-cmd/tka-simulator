import { cookies } from "next/headers";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { query } from "./db";
import { dedupeRombels } from "./student-identity";

export type Role = "admin" | "guru" | "siswa";

export interface SessionUser {
  id: number;
  name: string;
  username: string;
  role: Role;
  locked: boolean;
  rombel?: string | null; // untuk siswa
  studentId?: number | null; // untuk siswa
  classes?: string[]; // untuk guru
  schoolId?: number | null; // sekolah guru/siswa (admin: null = semua)
  schoolName?: string | null;
}

const COOKIE = "cbt_session";
const SESSION_DAYS = 7;

export async function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 10);
}

/**
 * Hash untuk akun internal siswa (dibuat otomatis saat login nama+kelas).
 * Kata sandinya acak 192-bit yang tidak pernah diketik manusia dan tidak
 * pernah ditampilkan — tidak ada yang bisa menebaknya — jadi cost 4 sudah
 * cukup, dan jauh lebih cepat (~4ms vs ~150ms) saat 100+ siswa masuk
 * bersamaan untuk pertama kali. Kata sandi manusia (admin/guru) tetap
 * memakai hashPassword cost 10.
 */
export async function hashInternalPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 4);
}

export async function verifyPassword(
  pw: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: number): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '${SESSION_DAYS} days')`,
    [userId, hashToken(token)]
  );
  return token;
}

export async function destroySession(token: string): Promise<void> {
  await query(`DELETE FROM sessions WHERE token_hash = $1`, [hashToken(token)]);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const res = await query<{
    id: number;
    name: string;
    username: string;
    role: Role;
    locked: boolean;
    student_id: number | null;
    rombel: string | null;
    school_id: number | null;
    eff_school_id: number | null;
    school_name: string | null;
  }>(
    // Satu query saja (bukan dua berurutan): LEFT JOIN students supaya
    // setiap permintaan terautentikasi siswa hemat satu round-trip DB —
    // pada 150 siswa serentak, satu round-trip yang dihemat terasa.
    `SELECT u.id, u.name, u.username, u.role, u.locked, u.school_id,
            COALESCE(u.school_id, st.school_id) AS eff_school_id,
            sc.name AS school_name,
            st.id AS student_id, st.rombel
     FROM sessions s JOIN users u ON u.id = s.user_id
     LEFT JOIN schools sc ON sc.id = u.school_id
     LEFT JOIN students st ON st.user_id = u.id
     WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
    [hashToken(token)]
  );
  const u = res.rows[0];
  if (!u) return null;
  const user: SessionUser = {
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    locked: u.locked,
    schoolId: u.eff_school_id ?? u.school_id,
    schoolName: u.school_name,
  };
  if (u.role === "siswa") {
    user.studentId = u.student_id;
    // Ejaan tersimpan dipakai apa adanya — filter jadwal membandingkan
    // dengan rombel jadwal yang ejaannya sama (keduanya tanpa awalan).
    user.rombel = u.rombel;
  }
  if (u.role === "guru") {
    const c = await query<{ class_name: string }>(
      `SELECT class_name FROM teacher_classes WHERE user_id = $1 ORDER BY class_name`,
      [u.id]
    );
    // Buang ejaan ganda ("V" dan "Kelas V" menjadi satu "V") supaya
    // guru tidak melihat kelasnya dobel dan filter siswa/jadwal cocok.
    user.classes = dedupeRombels(c.rows.map((r) => r.class_name));
  }
  return user;
}

export function sessionCookie(token: string) {
  return {
    name: COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
    secure: process.env.NODE_ENV === "production",
  };
}

export function clearSessionCookie() {
  return {
    name: COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  };
}

/** Mengembalikan user atau Response 401/403. */
export async function requireUser(
  roles?: Role[]
): Promise<SessionUser | Response> {
  // PELAJARAN DARI ERROR 500 LIVE (2026-12-10): bila database tidak bisa
  // dihubungi (pooler mati, DATABASE_URL salah, koneksi habis),
  // getSessionUser MELEMPAR dan Next.js mengembalikan halaman HTML 500
  // kosong — di layar hanya muncul banner generik "Server sedang
  // bermasalah". Tangkap di sini dan kembalikan JSON 503 yang jelas,
  // supaya client selalu menerima pesan yang bisa ditindaklanjuti.
  let user: SessionUser | null;
  try {
    user = await getSessionUser();
  } catch {
    return Response.json(
      { error: "Database tidak dapat dihubungi. Coba lagi sebentar lagi; bila tetap, periksa status database di Supabase." },
      { status: 503 }
    );
  }
  if (!user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (roles && !roles.includes(user.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  return user;
}
