/**
 * Batas bahan soal (PDF/Word) — modul TANPA dependensi, aman diimpor
 * komponen client maupun route server.
 *
 * Batas hosting Vercel: fungsi serverless menolak body permintaan di atas
 * 4,5 MB SEBELUM route sempat jalan (jadi error 500/413 dari platform,
 * bukan dari aplikasi). Dulu batas aplikasi 10 MB — file 4,5–10 MB selalu
 * gagal live dengan banner 500 misterius meski lolos di tes lokal.
 * Batas baru 4 MB memberi margin aman di bawah batas platform.
 */
export const MAX_MATERIAL_FILE_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_MATERIAL_TEXT_CHARS = 12_000;
export const MAX_MATERIAL_IMAGES = 10;
/** Batas waktu ekstraksi gambar PDF — lihat material-parse.ts. */
export const MAX_IMAGE_EXTRACT_MS = 6_000;
