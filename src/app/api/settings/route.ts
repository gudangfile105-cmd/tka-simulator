import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const KEYS = ["school_name", "school_address", "school_principal", "school_year"];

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
