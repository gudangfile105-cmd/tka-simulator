import { query } from "./db";
import type { SessionUser } from "./auth";

/** Daftar semua kelas (rombel) yang ada di data siswa. */
export async function allClasses(): Promise<string[]> {
  const r = await query<{ rombel: string }>(
    `SELECT DISTINCT rombel FROM students ORDER BY rombel`
  );
  return r.rows.map((x) => x.rombel);
}

/** Kelas yang boleh dilihat user ini. Admin: semua kelas. */
export async function visibleClasses(user: SessionUser): Promise<string[]> {
  if (user.role === "admin") return allClasses();
  if (user.role === "guru") return user.classes ?? [];
  if (user.role === "siswa") return user.rombel ? [user.rombel] : [];
  return [];
}

/** Apakah user boleh melihat paket soal ini (daftar, pemilih jadwal, analisis)? */
export function canSeePackage(
  user: SessionUser,
  pkg: { owner_id: number | null; school_id?: number | null }
): boolean {
  if (user.role === "admin") return true;
  if (user.role === "guru") {
    if (pkg.school_id !== undefined && pkg.school_id !== null && user.schoolId !== undefined && user.schoolId !== null && pkg.school_id !== user.schoolId) return false;
    return pkg.owner_id === null || pkg.owner_id === user.id;
  }
  return false;
}

/** Apakah user boleh mengubah/menghapus paket soal ini (dan soalnya)? */
export function canEditPackage(
  user: SessionUser,
  pkg: { owner_id: number | null; school_id?: number | null }
): boolean {
  if (user.role === "admin") return true;
  if (user.role === "guru") {
    if (pkg.school_id !== undefined && pkg.school_id !== null && user.schoolId !== undefined && user.schoolId !== null && pkg.school_id !== user.schoolId) return false;
    // Paket bersama (owner null) hanya bisa diubah admin.
    return pkg.owner_id !== null && pkg.owner_id === user.id;
  }
  return false;
}

/** Label pemilik paket seperti di aplikasi asli. */
export function ownerLabel(
  pkg: { owner_id: number | null; owner_name: string | null },
  me: SessionUser
): string {
  if (pkg.owner_id === null) return "Paket bersama • Admin";
  if (pkg.owner_id === me.id) return "Paket saya";
  return `Milik ${pkg.owner_name ?? "guru"}`;
}

/** Klausa SQL untuk memfilter baris berdasarkan rombel yang terlihat user. */
export function classFilter(
  user: SessionUser,
  column: string,
  classes: string[]
): { clause: string; params: string[] } {
  if (user.role === "admin") return { clause: "TRUE", params: [] };
  if (classes.length === 0) return { clause: "FALSE", params: [] };
  const placeholders = classes.map((_, i) => `$${i + 1}`).join(", ");
  return { clause: `${column} IN (${placeholders})`, params: classes };
}

/** Klausa SQL untuk memfilter baris berdasarkan sekolah user. Admin: semua. */
export function schoolFilter(
  user: SessionUser,
  column: string
): { clause: string; params: (number | null)[] } {
  if (user.role === "admin") return { clause: "TRUE", params: [] };
  if (user.schoolId === undefined || user.schoolId === null) return { clause: `${column} IS NULL`, params: [] };
  return { clause: `${column} = $1`, params: [user.schoolId] };
}
