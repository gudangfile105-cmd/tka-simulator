import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canEditPackage } from "@/lib/scope";
import {
  validateDraft,
  draftToRow,
  MAX_GENERATE_TOTAL,
  type DraftQuestion,
} from "@/lib/question-types";

export const dynamic = "force-dynamic";

/** Batas simpan mengikuti batas generate (40) supaya hasil generate bisa disimpan sekaligus. */
const MAX_SAVE = MAX_GENERATE_TOTAL;

/** Simpan draf soal hasil generate AI ke paket. Hanya admin (generate
 *  hanya admin sejak 2026-12-10). */
export async function POST(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Data tidak valid." }, { status: 400 });
  }
  const rawDrafts = body.drafts;
  if (!Array.isArray(rawDrafts) || rawDrafts.length === 0) {
    return NextResponse.json(
      { error: "Tidak ada soal yang dipilih untuk disimpan." },
      { status: 400 }
    );
  }
  if (rawDrafts.length > MAX_SAVE) {
    return NextResponse.json(
      { error: `Maksimal ${MAX_SAVE} soal sekali simpan.` },
      { status: 400 }
    );
  }
  // Validasi ulang di server — draf dari client tidak dipercaya begitu saja.
  const drafts: DraftQuestion[] = [];
  for (let i = 0; i < rawDrafts.length; i++) {
    const v = validateDraft(rawDrafts[i]);
    if (!v.ok) {
      return NextResponse.json(
        { error: `Soal ke-${i + 1} tidak valid: ${v.error}` },
        { status: 400 }
      );
    }
    drafts.push(v.draft);
  }

  const subject = String(body.subject ?? "").trim();
  let packageId: number | null = null;

  if (body.packageId !== undefined && body.packageId !== null && body.packageId !== "") {
    packageId = Number(body.packageId);
    if (!Number.isInteger(packageId)) {
      return NextResponse.json({ error: "Paket tidak valid." }, { status: 400 });
    }
    const p = await query<{ id: number; owner_id: number | null; school_id: number | null }>(
      `SELECT id, owner_id, school_id FROM packages WHERE id = $1`,
      [packageId]
    );
    if (p.rows.length === 0) {
      return NextResponse.json({ error: "Paket tidak ditemukan." }, { status: 404 });
    }
    if (!canEditPackage(me, p.rows[0])) {
      return NextResponse.json(
        { error: "Paket ini bukan milik Anda dan tidak dapat ditambah soal." },
        { status: 403 }
      );
    }
  } else {
    // Paket baru — dimiliki guru pembuatnya (admin = Paket bersama).
    const title = String(body.newPackageTitle ?? "").trim();
    if (!title) {
      return NextResponse.json(
        { error: "Judul paket baru wajib diisi." },
        { status: 400 }
      );
    }
    const ownerId = me.role === "guru" ? me.id : null;
    const r = await query<{ id: number }>(
      `INSERT INTO packages (title, subject, description, owner_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [title, subject, "Dibuat dengan Buat Soal dengan AI.", ownerId]
    );
    packageId = r.rows[0].id;
  }

  const max = await query<{ m: number | null }>(
    `SELECT MAX(sort_order) AS m FROM questions WHERE package_id = $1`,
    [packageId]
  );
  let order = (max.rows[0]?.m ?? 0) + 1;
  for (const d of drafts) {
    const row = draftToRow(d);
    // Pembahasan + posisi gambar ikut tersimpan. Bila kolom belum ada
    // (migrasi belum dijalankan), simpan tanpa kolom itu supaya simpan
    // tidak gagal total.
    try {
      await query(
        `INSERT INTO questions (package_id, question_text, options, correct_index, weight, image_url, sort_order, type, answer, explanation, image_position)
         VALUES ($1, $2, $3, $4, $5, NULL, $6, $7, $8, $9, $10)`,
        [
          packageId,
          row.question_text,
          JSON.stringify(row.options),
          row.correct_index,
          d.weight,
          order++,
          row.type,
          row.answer ? JSON.stringify(row.answer) : null,
          row.explanation ?? "",
          row.image_position ?? "below",
        ]
      );
    } catch (e) {
      if (!(e instanceof Error) || !/explanation|image_position/.test(e.message)) throw e;
      await query(
        `INSERT INTO questions (package_id, question_text, options, correct_index, weight, image_url, sort_order, type, answer)
         VALUES ($1, $2, $3, $4, $5, NULL, $6, $7, $8)`,
        [
          packageId,
          row.question_text,
          JSON.stringify(row.options),
          row.correct_index,
          d.weight,
          order - 1,
          row.type,
          row.answer ? JSON.stringify(row.answer) : null,
        ]
      );
      // order sudah naik saat percobaan pertama (order++), jadi tidak
      // perlu dinaikkan lagi di jalur fallback ini.
    }
  }
  return NextResponse.json({ ok: true, packageId, saved: drafts.length });
}
