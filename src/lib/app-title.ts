/**
 * Judul aplikasi TKA SIMULATOR v2 — bisa diubah admin dari Profil Sekolah
 * (menu Data Sekolah & Pengguna) tanpa deploy ulang. Judul disimpan di
 * tabel settings dengan key "app_title" dan dibaca semua pengguna lewat
 * endpoint publik /api/public-settings (hanya app_title + school_name,
 * tanpa rahasia apa pun) atau lewat /api/dashboard (untuk yang sudah login).
 * Modul murni (tanpa dependensi) supaya bisa diuji tanpa database.
 */

export const DEFAULT_APP_TITLE = "TKA SIMULATOR";

/**
 * Sub judul bawaan (teks kecil di bawah logo) bila admin belum pernah
 * mengisinya di Profil Sekolah. Bila admin mengosongkannya, sub judul
 * tidak ditampilkan sama sekali.
 */
export const DEFAULT_SUB_TITLE = "Tes Kemampuan Akademik \u2022 Kelas VI";

/** Panjang maksimum sub judul (karakter). */
export const SUB_TITLE_MAX_LENGTH = 100;

/**
 * Normalisasi sub judul: buang spasi di ujung dan rapikan spasi ganda.
 * Kosong = tidak memakai sub judul (mengembalikan ""). Lebih dari
 * SUB_TITLE_MAX_LENGTH karakter atau bukan string ditolak dengan null.
 */
export function normalizeSubTitle(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  if (t.length > SUB_TITLE_MAX_LENGTH) return null;
  return t;
}

/** Panjang maksimum judul aplikasi (karakter). */
export const APP_TITLE_MAX_LENGTH = 100;

/**
 * Normalisasi judul aplikasi: buang spasi di ujung, tolak judul kosong
 * atau lebih dari APP_TITLE_MAX_LENGTH karakter.
 * Mengembalikan judul yang bersih, atau null bila tidak valid.
 */
export function normalizeAppTitle(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  if (!t || t.length > APP_TITLE_MAX_LENGTH) return null;
  return t;
}

/** Panjang maksimum URL logo (karakter). */
export const LOGO_URL_MAX_LENGTH = 1000;

/**
 * Normalisasi URL logo aplikasi (1:1, diatur admin di Profil Sekolah).
 * Kosong = tidak memakai logo (mengembalikan ""). Selain itu hanya
 * http/https yang diterima; skema lain (javascript:, data:, file:, ...)
 * dan URL rusak ditolak dengan null.
 */
export function normalizeLogoUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return "";
  if (t.length > LOGO_URL_MAX_LENGTH || /\s/.test(t)) return null;
  try {
    const u = new URL(t);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    return t;
  } catch {
    return null;
  }
}

/** Kunci settings yang boleh dibaca publik (tanpa login). */
export const PUBLIC_SETTINGS_KEYS = ["app_title", "school_name", "logo_url", "sub_title"] as const;

/**
 * Bentuk respons /api/public-settings dari baris-baris tabel settings.
 * Hanya field aman yang dikembalikan — kunci API, URL database, dan
 * kunci lain apa pun tidak pernah ikut, apa pun isi tabelnya.
 */
export function publicSettingsFromRows(
  rows: { key: string; value: string }[]
): { app_title: string; school_name: string; logo_url: string; sub_title: string } {
  let appTitle = DEFAULT_APP_TITLE;
  let schoolName = "";
  let logoUrl = "";
  // Belum pernah diatur admin -> sub judul bawaan; sudah diatur lalu
  // dikosongkan admin -> tetap kosong (tidak ditampilkan).
  let subTitle = DEFAULT_SUB_TITLE;
  for (const row of rows) {
    if (row.key === "app_title") {
      const t = normalizeAppTitle(row.value);
      if (t) appTitle = t;
    } else if (row.key === "school_name") {
      schoolName = row.value.trim();
    } else if (row.key === "logo_url") {
      logoUrl = normalizeLogoUrl(row.value) ?? "";
    } else if (row.key === "sub_title") {
      subTitle = normalizeSubTitle(row.value) ?? "";
    }
    // Kunci lain (gemini_api_key, gemini_model, ...) sengaja diabaikan.
  }
  return { app_title: appTitle, school_name: schoolName, logo_url: logoUrl, sub_title: subTitle };
}
