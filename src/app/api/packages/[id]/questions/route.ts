import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canEditPackage, canSeePackage } from "@/lib/scope";
import { validateDraft, draftToRow } from "@/lib/question-types";
import { saveWithQuestionColumns } from "@/lib/question-columns";

export const dynamic = "force-dynamic";

async function loadPackage(id: string) {
  const r = await query<{ id: number; owner_id: number | null }>(
    `SELECT id, owner_id, school_id FROM packages WHERE id = $1`,
    [id]
  );
  return r.rows[0] ?? null;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const p = await loadPackage(id);
  if (!p) return NextResponse.json({ error: "Paket tidak ditemukan." }, { status: 404 });
  if (!canSeePackage(me, p)) {
    return NextResponse.json(
      { error: "Paket ini milik guru lain dan tidak dapat dibuka." },
      { status: 403 }
    );
  }
  // Pembahasan ikut dikirim (untuk "Bank Soal, Kunci & Pembahasan").
  // Bila kolom explanation belum ada (migrasi belum dijalankan),
  // kembalikan soal tanpa pembahasan ("") supaya halaman tidak gagal.
  type QRow = {
    id: number;
    question_text: string;
    options: string[];
    correct_index: number;
    weight: number;
    image_url: string | null;
    image_caption: string | null;
    sort_order: number;
    type: string;
    answer: Record<string, unknown> | null;
    explanation?: string;
    image_position?: string;
  };
  let rows: QRow[];
  try {
    const r = await query<QRow>(
      `SELECT id, question_text, options, correct_index, weight, image_url, image_caption, sort_order,
              type, answer, COALESCE(explanation, '') AS explanation,
              COALESCE(image_position, 'below') AS image_position
       FROM questions WHERE package_id = $1 ORDER BY sort_order, id`,
      [id]
    );
    rows = r.rows;
  } catch (e) {
    if (!(e instanceof Error) || !/explanation|image_position/.test(e.message)) throw e;
    const r = await query<QRow>(
      `SELECT id, question_text, options, correct_index, weight, image_url, image_caption, sort_order,
              type, answer
       FROM questions WHERE package_id = $1 ORDER BY sort_order, id`,
      [id]
    );
    rows = r.rows.map((q) => ({ ...q, explanation: "", image_position: "below" }));
  }
  return NextResponse.json({ questions: rows });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const p = await loadPackage(id);
  if (!p) return NextResponse.json({ error: "Paket tidak ditemukan." }, { status: 404 });
  // Tambah soal HANYA admin (2026-12-10): akun guru/sekolah baca saja.
  if (me.role === "guru") {
    return NextResponse.json(
      { error: "Akun sekolah hanya dapat melihat soal, tidak dapat menambah soal." },
      { status: 403 }
    );
  }
  if (!canEditPackage(me, p)) {
    return NextResponse.json(
      {
        error:
          p.owner_id === null
            ? "Paket bersama hanya dapat diubah oleh admin."
            : "Paket ini bukan milik Anda dan tidak dapat diubah.",
      },
      { status: 403 }
    );
  }
  const body = await req.json();
  const weight = Number(body.weight ?? 1) || 1;
  const imageUrl = String(body.image_url ?? "").trim() || null;
  const imageCaption = String(body.image_caption ?? "").trim() || null;
  // Bentuk draf lengkap (dengan jenis soal) divalidasi per jenis; tanpa
  // field `type` dipakai jalur lama (pilihan ganda biasa).
  let rowData: {
    type: string;
    question_text: string;
    options: string[];
    correct_index: number;
    answer: Record<string, unknown> | null;
    image_url?: string | null;
    image_caption?: string | null;
    image_position?: string;
    explanation?: string;
  };
  if (typeof body.type === "string" && body.type) {
    const v = validateDraft({ ...body, weight });
    if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
    rowData = draftToRow(v.draft);
  } else {
    const text = String(body.question_text ?? "").trim();
    const options: string[] = Array.isArray(body.options)
      ? body.options.map((o: unknown) => String(o ?? "").trim())
      : [];
    const correct = Number(body.correct_index);
    if (!text || options.length < 2 || options.some((o) => !o)) {
      return NextResponse.json(
        { error: "Soal dan minimal 2 pilihan jawaban wajib diisi." },
        { status: 400 }
      );
    }
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) {
      return NextResponse.json({ error: "Kunci jawaban tidak valid." }, { status: 400 });
    }
    rowData = {
      type: "pilihan_ganda",
      question_text: text,
      options,
      correct_index: correct,
      answer: null,
    };
  }
  const max = await query<{ m: number | null }>(
    `SELECT MAX(sort_order) AS m FROM questions WHERE package_id = $1`,
    [id]
  );
  const sortOrder = (max.rows[0]?.m ?? 0) + 1;
  // Pembahasan + posisi gambar ikut tersimpan. Bila kolom belum ada,
  // aplikasi mencoba membuatnya sendiri lalu mengulang simpan DENGAN
  // kolom (bug 2026-12-10: pilihan "Di atas soal" hilang diam-diam).
  // Bila pembuatan kolom gagal juga, simpan tetap jalan tanpa kolom itu
  // TETAPI respons membawa `warning` supaya admin tahu.
  const insertWithColumns = () =>
    query<{ id: number }>(
      `INSERT INTO questions (package_id, question_text, options, correct_index, weight, image_url, image_caption, sort_order, type, answer, explanation, image_position)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [
        id,
        rowData.question_text,
        JSON.stringify(rowData.options),
        rowData.correct_index,
        weight,
        rowData.image_url ?? imageUrl,
        rowData.image_caption ?? imageCaption,
        sortOrder,
        rowData.type,
        rowData.answer ? JSON.stringify(rowData.answer) : null,
        rowData.explanation ?? "",
        rowData.image_position ?? "below",
      ]
    );
  const insertWithoutColumns = () =>
    query<{ id: number }>(
      `INSERT INTO questions (package_id, question_text, options, correct_index, weight, image_url, image_caption, sort_order, type, answer)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        id,
        rowData.question_text,
        JSON.stringify(rowData.options),
        rowData.correct_index,
        weight,
        rowData.image_url ?? imageUrl,
        rowData.image_caption ?? imageCaption,
        sortOrder,
        rowData.type,
        rowData.answer ? JSON.stringify(rowData.answer) : null,
      ]
    );
  const { result: r, warning } = await saveWithQuestionColumns(insertWithColumns, insertWithoutColumns);
  return NextResponse.json({ ok: true, id: r.rows[0].id, ...(warning ? { warning } : {}) });
}
