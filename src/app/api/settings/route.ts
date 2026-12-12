import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { normalizeAppTitle, normalizeLogoUrl, normalizeSubTitle } from "@/lib/app-title";

export const dynamic = "force-dynamic";

// app_title = judul aplikasi yang tampil di halaman login dan di semua
// halaman pengguna; logo_url = link logo 1:1 di bawah judul; sub_title =
// teks kecil di bawah logo (urutan tampil: judul -> logo -> sub judul).
// Ketiganya diubah admin dari Profil Sekolah, tanpa deploy ulang.
const KEYS = ["school_name", "school_address", "school_principal", "school_year", "app_title", "logo_url", "sub_title"];

/**
 * Kunci API Gemini (gemini_api_key) TIDAK PERNAH dikembalikan nilainya —
 * hanya status "sudah diatur / belum" lewat gemini_api_key_configured,
 * supaya guru hanya tahu ada/tidaknya kunci, bukan isinya.
 */
export async function GET() {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const r = await query<{ key: string; value: string }>(
    `SELECT key, value FROM settings`
  );
  const out: Record<string, string> = {};
  let keyConfigured = false;
  for (const row of r.rows) {
    if (row.key === "gemini_api_key") {
      keyConfigured = row.value.trim().length > 0;
      continue;
    }
    out[row.key] = row.value;
  }
  out.gemini_api_key_configured = keyConfigured ? "true" : "false";
  return NextResponse.json({ settings: out });
}

export async function PUT(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const body = await req.json();
  // Judul aplikasi wajib tidak kosong dan maks. 100 karakter.
  if (typeof body.app_title === "string") {
    const title = normalizeAppTitle(body.app_title);
    if (!title) {
      return NextResponse.json(
        { error: "Judul aplikasi tidak boleh kosong (maks. 100 karakter)." },
        { status: 400 }
      );
    }
    body.app_title = title;
  }
  // Link logo hanya http/https (kosong = tidak memakai logo).
  if (typeof body.logo_url === "string") {
    const logo = normalizeLogoUrl(body.logo_url);
    if (logo === null) {
      return NextResponse.json(
        { error: "Link logo tidak valid. Tempel URL gambar yang diawali http:// atau https://, atau kosongkan." },
        { status: 400 }
      );
    }
    body.logo_url = logo;
  }
  // Sub judul boleh kosong (tidak ditampilkan), maks. 100 karakter.
  if (typeof body.sub_title === "string") {
    const sub = normalizeSubTitle(body.sub_title);
    if (sub === null) {
      return NextResponse.json(
        { error: "Sub judul terlalu panjang (maks. 100 karakter)." },
        { status: 400 }
      );
    }
    body.sub_title = sub;
  }
  for (const k of KEYS) {
    if (typeof body[k] === "string") {
      await query(
        `INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [k, body[k]]
      );
    }
  }
  // Nama model Gemini — hanya admin yang boleh mengaturnya.
  // Nilai kosong = hapus pengaturan, kembali ke model bawaan.
  if (typeof body.gemini_model === "string") {
    const v = body.gemini_model.trim();
    if (!v) {
      await query(`DELETE FROM settings WHERE key = 'gemini_model'`);
    } else if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v)) {
      return NextResponse.json(
        { error: "Nama model tidak valid. Contoh: gemini-3.8-flash." },
        { status: 400 }
      );
    } else {
      await query(
        `INSERT INTO settings (key, value) VALUES ('gemini_model', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [v]
      );
    }
  }
  // Kunci API Gemini — hanya admin yang boleh mengaturnya. Nilai kosong = hapus.
  if (typeof body.gemini_api_key === "string") {
    const v = body.gemini_api_key.trim();
    if (v) {
      await query(
        `INSERT INTO settings (key, value) VALUES ('gemini_api_key', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [v]
      );
    } else {
      await query(`DELETE FROM settings WHERE key = 'gemini_api_key'`);
    }
  }
  return NextResponse.json({ ok: true });
}
