/**
 * Waktu sekolah: Asia/Jakarta (WIB).
 *
 * Masalah yang diperbaiki modul ini: input `datetime-local` di browser tidak
 * membawa zona waktu ("2026-12-06T08:00"). Kalau string itu diurai di server
 * (Vercel = UTC), jam 08:00 WIB guru berubah menjadi 08:00 UTC — ujian baru
 * terbuka pukul 15:00 WIB. Karena itu:
 * - client mengirim ISO lengkap (dengan offset) — lihat halaman Jadwal;
 * - server memperlakukan string tanpa offset sebagai waktu WIB (bukan UTC);
 * - semua tampilan waktu memakai zona Asia/Jakarta supaya sama di semua perangkat.
 */
export const SCHOOL_TIME_ZONE = "Asia/Jakarta";

/** Ubah nilai waktu dari client menjadi ISO UTC untuk disimpan (TIMESTAMPTZ). */
export function parseScheduleTime(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim();
  if (!s) return null;
  // Sudah ada offset/zona (mis. "...Z" atau "+07:00") — pakai apa adanya.
  if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(s)) {
    return new Date(s).toISOString();
  }
  // Tanpa offset: ini waktu lokal pembuat jadwal (WIB) — bukan UTC server.
  return new Date(`${s}+07:00`).toISOString();
}

/** Format tampilan yang sama di semua perangkat: selalu zona WIB. */
export function formatSchoolDateTime(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  return d.toLocaleString("id-ID", {
    timeZone: SCHOOL_TIME_ZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
