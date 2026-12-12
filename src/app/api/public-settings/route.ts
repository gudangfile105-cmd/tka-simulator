import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { DEFAULT_SUB_TITLE, publicSettingsFromRows } from "@/lib/app-title";

export const dynamic = "force-dynamic";

/**
 * Endpoint PUBLIK (tanpa login) — dipakai halaman login dan panel samping
 * untuk menampilkan judul aplikasi + logo + sub judul yang diatur admin.
 * Hanya mengembalikan app_title, school_name, logo_url, dan sub_title;
 * kunci API, URL
 * database, dan kunci settings lain TIDAK PERNAH dikembalikan di sini
 * (lihat publicSettingsFromRows).
 */
export async function GET() {
  try {
    const r = await query<{ key: string; value: string }>(
      `SELECT key, value FROM settings WHERE key IN ('app_title', 'school_name', 'logo_url', 'sub_title')`
    );
    return NextResponse.json(publicSettingsFromRows(r.rows));
  } catch {
    // Database belum siap — kembalikan judul bawaan supaya halaman login
    // tetap tampil, bukan error.
    return NextResponse.json({ app_title: "TKA SIMULATOR", school_name: "", logo_url: "", sub_title: DEFAULT_SUB_TITLE });
  }
}
