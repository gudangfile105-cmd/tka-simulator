import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { publicSettingsFromRows } from "@/lib/app-title";

export const dynamic = "force-dynamic";

/**
 * Endpoint PUBLIK (tanpa login) — dipakai halaman login dan panel samping
 * untuk menampilkan judul aplikasi + logo yang diatur admin. Hanya
 * mengembalikan app_title, school_name, dan logo_url; kunci API, URL
 * database, dan kunci settings lain TIDAK PERNAH dikembalikan di sini
 * (lihat publicSettingsFromRows).
 */
export async function GET() {
  try {
    const r = await query<{ key: string; value: string }>(
      `SELECT key, value FROM settings WHERE key IN ('app_title', 'school_name', 'logo_url')`
    );
    return NextResponse.json(publicSettingsFromRows(r.rows));
  } catch {
    // Database belum siap — kembalikan judul bawaan supaya halaman login
    // tetap tampil, bukan error.
    return NextResponse.json({ app_title: "TKA SIMULATOR", school_name: "", logo_url: "" });
  }
}
