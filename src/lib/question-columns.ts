import { query } from "./db";

/**
 * Kolom questions.explanation + questions.image_position dibuat otomatis
 * bila belum ada (2026-12-10).
 *
 * Akar bug yang dilaporkan Este: ia memilih "Di atas soal" di form Ubah,
 * menekan Simpan Perubahan, dan mendapat "Soal diperbarui." — tetapi
 * gambar tetap tampil di bawah soal. Penyebabnya: di database live kolom
 * image_position BELUM ADA (migrasi-posisi-gambar-tka.sql belum dijalankan),
 * dan jalur simpan diam-diam jatuh ke UPDATE tanpa kolom itu, jadi pilihan
 * "Di atas soal" dibuang tanpa pesan apa pun.
 *
 * Sekarang jalur tulis tidak lagi membuang pilihan itu diam-diam: bila
 * UPDATE/INSERT gagal karena kolom belum ada, aplikasi mencoba membuat
 * kedua kolom itu sendiri (ALTER TABLE ... IF NOT EXISTS, aman diulang)
 * lalu mengulang simpan DENGAN kolom. Bila pembuatan kolom gagal juga
 * (mis. pengguna DB tanpa hak DDL), simpan tetap jalan tanpa kolom itu —
 * tetapi respons membawa `warning` yang ditampilkan ke admin, jadi tidak
 * ada lagi "berhasil" yang palsu.
 *
 * Dipanggil HANYA dari jalur catch penulisan soal (bukan tiap request),
 * dan hasilnya di-cache per proses bila berhasil.
 */
export const QUESTION_COLUMNS_WARNING =
  "Tata letak gambar dan pembahasan tidak tersimpan — jalankan migrasi-posisi-gambar-tka.sql dan migrasi-pembahasan-tka.sql sekali di SQL Editor Supabase project tka-simulator.";

let ensured: Promise<boolean> | null = null;

export async function ensureQuestionColumns(): Promise<boolean> {
  if (!ensured) {
    ensured = (async () => {
      try {
        await query(
          `ALTER TABLE questions ADD COLUMN IF NOT EXISTS explanation TEXT NOT NULL DEFAULT ''`
        );
        await query(
          `ALTER TABLE questions ADD COLUMN IF NOT EXISTS image_position TEXT NOT NULL DEFAULT 'below' CHECK (image_position IN ('above', 'below'))`
        );
        return true;
      } catch {
        // Gagal (mis. tanpa hak DDL): jangan cache kegagalan, supaya
        // percobaan berikutnya — misalnya setelah admin menjalankan
        // migrasi manual — bisa berhasil.
        ensured = null;
        return false;
      }
    })();
  }
  return ensured;
}

function isMissingColumnError(e: unknown): boolean {
  return e instanceof Error && /explanation|image_position/.test(e.message);
}

/** Hapus cache "kolom sudah ada" — dipakai bila simpan ulang ternyata
 *  kolom tetap hilang (mis. kolom dihapus setelah cache dibuat). */
export function invalidateQuestionColumnsCache(): void {
  ensured = null;
}

/**
 * Simpan soal dengan kolom explanation + image_position, dengan
 * pemulihan otomatis bila kolom belum ada. Dipakai PUT soal, POST soal
 * manual, dan simpan draf AI. Mengembalikan hasil simpan + `warning`
 * (bila kolom tidak bisa dibuat sehingga posisi/pembahasan tidak
 * tersimpan — admin harus tahu, bukan mendapat "berhasil" palsu).
 * Error lain (bukan kolom hilang) tetap dilempar.
 */
export async function saveWithQuestionColumns<T>(
  withColumns: () => Promise<T>,
  withoutColumns: () => Promise<T>
): Promise<{ result: T; warning?: string }> {
  try {
    return { result: await withColumns() };
  } catch (e) {
    if (!isMissingColumnError(e)) throw e;
  }
  // Kolom belum ada: coba buat, lalu simpan ulang dengan kolom.
  if (await ensureQuestionColumns()) {
    try {
      return { result: await withColumns() };
    } catch (e) {
      if (!isMissingColumnError(e)) throw e;
      // Cache sempat bilang kolom "ada" tetapi ternyata tetap hilang
      // (mis. kolom dihapus setelah cache dibuat): batalkan cache,
      // buat ulang sekali lagi, lalu coba terakhir kali.
      invalidateQuestionColumnsCache();
      if (await ensureQuestionColumns()) {
        return { result: await withColumns() };
      }
    }
  }
  // Pembuatan kolom gagal (mis. tanpa hak DDL): simpan tetap jalan
  // tanpa kolom itu, tetapi dengan warning — bukan "berhasil" palsu.
  return { result: await withoutColumns(), warning: QUESTION_COLUMNS_WARNING };
}
