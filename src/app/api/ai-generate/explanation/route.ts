import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import {
  generateExplanation,
  isRateLimitError,
} from "@/lib/ai-generate";
import { validateDraft } from "@/lib/question-types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/ai-generate/explanation — Generate Pembahasan untuk SATU
 * soal manual (2026-12-10, permintaan Este).
 *
 * Admin saja (akun guru/sekolah baca saja, tanpa generate). Body adalah
 * draf soal lengkap (seperti yang dikirim form Tambah Soal Manual):
 * divalidasi dulu dengan validateDraft supaya soal + kuncinya sah
 * sebelum Gemini diminta membuat pembahasan. Tidak butuh bahan upload.
 * Mengembalikan { explanation } — client mengisi kolom Pembahasan
 * (bisa diubah lagi sebelum soal disimpan).
 */
export async function POST(req: Request) {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Data tidak valid." }, { status: 400 });
  }
  const v = validateDraft(body);
  if (!v.ok) {
    return NextResponse.json(
      { error: `Isi soal dan kunci jawaban dulu: ${v.error}` },
      { status: 400 }
    );
  }
  const d = v.draft;
  try {
    const explanation = await generateExplanation({
      question_text: d.question_text,
      type: d.type,
      options: d.options,
      correct_index: d.correct_index,
      correct_indexes: d.correct_indexes,
      category_pair: d.category_pair,
      correct_values: d.correct_values,
      subject: typeof body.subject === "string" ? body.subject : undefined,
    });
    return NextResponse.json({ explanation });
  } catch (e) {
    const status =
      isRateLimitError(e) || (e as { status?: number })?.status === 429
        ? 429
        : 500;
    return NextResponse.json(
      {
        error:
          e instanceof Error
            ? e.message
            : "Gagal membuat pembahasan. Coba lagi.",
      },
      { status }
    );
  }
}
