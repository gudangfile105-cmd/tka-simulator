import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canEditPackage } from "@/lib/scope";
import { validateDraft, draftToRow } from "@/lib/question-types";
import { saveWithQuestionColumns } from "@/lib/question-columns";

export const dynamic = "force-dynamic";

async function loadQuestion(id: string) {
  const r = await query<{ id: number; package_id: number; owner_id: number | null; school_id: number | null }>(
    `SELECT q.id, q.package_id, p.owner_id, p.school_id
     FROM questions q JOIN packages p ON p.id = q.package_id WHERE q.id = $1`,
    [id]
  );
  return r.rows[0] ?? null;
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const q = await loadQuestion(id);
  if (!q) return NextResponse.json({ error: "Soal tidak ditemukan." }, { status: 404 });
  // Ubah soal HANYA admin (2026-12-10): akun guru/sekolah baca saja.
  if (me.role === "guru") {
    return NextResponse.json(
      { error: "Akun sekolah hanya dapat melihat soal, tidak dapat mengubahnya." },
      { status: 403 }
    );
  }
  if (!canEditPackage(me, { owner_id: q.owner_id, school_id: q.school_id })) {
    return NextResponse.json(
      { error: "Paket ini bukan milik Anda dan tidak dapat diubah." },
      { status: 403 }
    );
  }
  const body = await req.json();
  const weight = Number(body.weight ?? 1) || 1;
  const imageUrl = String(body.image_url ?? "").trim() || null;
  const imageCaption = String(body.image_caption ?? "").trim() || null;
  // Sama seperti POST: bentuk draf lengkap divalidasi per jenis soal;
  // tanpa field `type` dipakai jalur lama (pilihan ganda biasa).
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
  // Pembahasan + posisi gambar ikut tersimpan. Bila kolom belum ada
  // (migrasi belum dijalankan), aplikasi mencoba membuat kedua kolom itu
  // sendiri lalu mengulang simpan DENGAN kolom — pilihan "Di atas soal"
  // tidak boleh lagi hilang diam-diam (bug 2026-12-10). Bila pembuatan
  // kolom gagal juga, simpan tetap jalan tanpa kolom itu TETAPI respons
  // membawa `warning` supaya admin tahu posisinya tidak tersimpan.
  const updateWithColumns = () =>
    query(
      `UPDATE questions SET question_text = $1, options = $2, correct_index = $3,
       weight = $4, image_url = $5, image_caption = $6, type = $7, answer = $8,
       explanation = $9, image_position = $10 WHERE id = $11`,
      [
        rowData.question_text,
        JSON.stringify(rowData.options),
        rowData.correct_index,
        weight,
        rowData.image_url ?? imageUrl,
        rowData.image_caption ?? imageCaption,
        rowData.type,
        rowData.answer ? JSON.stringify(rowData.answer) : null,
        rowData.explanation ?? "",
        rowData.image_position ?? "below",
        id,
      ]
    );
  const updateWithoutColumns = () =>
    query(
      `UPDATE questions SET question_text = $1, options = $2, correct_index = $3,
       weight = $4, image_url = $5, image_caption = $6, type = $7, answer = $8 WHERE id = $9`,
      [
        rowData.question_text,
        JSON.stringify(rowData.options),
        rowData.correct_index,
        weight,
        rowData.image_url ?? imageUrl,
        rowData.image_caption ?? imageCaption,
        rowData.type,
        rowData.answer ? JSON.stringify(rowData.answer) : null,
        id,
      ]
    );
  const { warning } = await saveWithQuestionColumns(updateWithColumns, updateWithoutColumns);
  return NextResponse.json({ ok: true, ...(warning ? { warning } : {}) });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { id } = await params;
  const q = await loadQuestion(id);
  if (!q) return NextResponse.json({ error: "Soal tidak ditemukan." }, { status: 404 });
  // Hapus soal HANYA admin (2026-12-10): akun guru/sekolah baca saja.
  if (me.role === "guru") {
    return NextResponse.json(
      { error: "Akun sekolah hanya dapat melihat soal, tidak dapat menghapusnya." },
      { status: 403 }
    );
  }
  if (!canEditPackage(me, { owner_id: q.owner_id, school_id: q.school_id })) {
    return NextResponse.json(
      { error: "Paket ini bukan milik Anda dan tidak dapat diubah." },
      { status: 403 }
    );
  }
  await query(`DELETE FROM questions WHERE id = $1`, [id]);
  return NextResponse.json({ ok: true });
}
