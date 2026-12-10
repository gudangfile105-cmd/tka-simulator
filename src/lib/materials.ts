/**
 * Bahan soal yang di-upload guru — TERSIMPAN di database sebelum diekstrak.
 *
 * Alur yang diminta Este (2026-12-10): guru meng-upload PDF/Word -> bahan
 * TERSIMPAN dulu (tabel material_uploads) -> guru mengklik tombol
 * "Ekstrak Soal" -> AI membuat soal dari bahan yang sudah tersimpan itu ->
 * draf ditinjau -> disimpan ke Bank Soal. Upload tidak lagi hanya hidup
 * di memori browser.
 *
 * Tabel dibuat lewat migrasi `workspace/migrasi-bahan-tka.sql` (dijalankan
 * sekali di Supabase). Bila tabel belum ada (admin belum menjalankan
 * migrasi), semua fungsi di sini mengembalikan hasil "tidak tersimpan"
 * tanpa melempar — alur lama (teks bahan di memori) tetap jalan dengan
 * pesan yang jelas, bukan error misterius.
 */
import { query } from "./db";
import type { SessionUser } from "./auth";
import type { MaterialImage, MaterialParseResult } from "./material-parse";

export const CREATE_MATERIAL_UPLOADS_SQL = `
CREATE TABLE IF NOT EXISTS material_uploads (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  school_id  INT REFERENCES schools (id) ON DELETE SET NULL,
  file_name  TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('pdf', 'docx')),
  text       TEXT NOT NULL DEFAULT '',
  truncated  BOOLEAN NOT NULL DEFAULT FALSE,
  char_count INT NOT NULL DEFAULT 0,
  images     JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_material_uploads_user ON material_uploads (user_id, created_at DESC);
`.trim();

export interface SavedMaterial {
  id: number;
  fileName: string;
  kind: "pdf" | "docx";
  text: string;
  truncated: boolean;
  charCount: number;
  images: MaterialImage[];
  createdAt: string;
}

function isMissingTable(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return code === "42P01"; // undefined_table
}

function rowToMaterial(row: Record<string, unknown>): SavedMaterial {
  return {
    id: Number(row.id),
    fileName: String(row.file_name),
    kind: row.kind as "pdf" | "docx",
    text: String(row.text ?? ""),
    truncated: Boolean(row.truncated),
    charCount: Number(row.char_count ?? 0),
    images: Array.isArray(row.images) ? (row.images as MaterialImage[]) : [],
    createdAt: String(row.created_at),
  };
}

/** Simpan hasil ekstraksi bahan. Mengembalikan id, atau null bila tabel belum ada. */
export async function saveMaterial(
  me: SessionUser,
  result: MaterialParseResult
): Promise<{ id: number | null; tableMissing: boolean }> {
  // Pertahanan kedua terhadap byte NUL (Postgres menolaknya di kolom TEXT
  // dengan error 22021) — cleanText di material-parse sudah membuangnya,
  // tapi jangan biarkan satu jalur lain pun menggagalkan simpan.
  const safeText = (result.text ?? "").replace(/\u0000/g, "");
  try {
    const res = await query<{ id: number }>(
      `INSERT INTO material_uploads (user_id, school_id, file_name, kind, text, truncated, char_count, images)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) RETURNING id`,
      [
        me.id,
        me.schoolId ?? null,
        result.fileName,
        result.kind,
        safeText,
        result.truncated,
        safeText.length,
        JSON.stringify(result.images),
      ]
    );
    return { id: res.rows[0]?.id ?? null, tableMissing: false };
  } catch (e) {
    if (isMissingTable(e)) return { id: null, tableMissing: true };
    throw e;
  }
}

/** Ambil satu bahan tersimpan milik guru/admin yang meminta (isolasi per sekolah). */
export async function getMaterial(
  me: SessionUser,
  id: number
): Promise<{ material: SavedMaterial | null; tableMissing: boolean }> {
  try {
    const res = await query<Record<string, unknown>>(
      `SELECT id, file_name, kind, text, truncated, char_count, images, created_at
       FROM material_uploads
       WHERE id = $1 AND (user_id = $2 OR $3 = TRUE)`,
      [id, me.id, me.role === "admin"]
    );
    const row = res.rows[0];
    return { material: row ? rowToMaterial(row) : null, tableMissing: false };
  } catch (e) {
    if (isMissingTable(e)) return { material: null, tableMissing: true };
    throw e;
  }
}

/** Daftar bahan tersimpan terbaru milik pengguna (maks. 5). */
export async function listMaterials(
  me: SessionUser
): Promise<{ materials: SavedMaterial[]; tableMissing: boolean }> {
  try {
    const res = await query<Record<string, unknown>>(
      `SELECT id, file_name, kind, text, truncated, char_count, images, created_at
       FROM material_uploads
       WHERE user_id = $1 OR $2 = TRUE
       ORDER BY created_at DESC LIMIT 5`,
      [me.id, me.role === "admin"]
    );
    return { materials: res.rows.map(rowToMaterial), tableMissing: false };
  } catch (e) {
    if (isMissingTable(e)) return { materials: [], tableMissing: true };
    throw e;
  }
}
