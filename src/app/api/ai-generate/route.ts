import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { allClasses } from "@/lib/scope";
import {
  generateDraftQuestions,
  resolveGeminiApiKey,
  isDifficulty,
  MAX_GENERATE_TOTAL,
  MAX_GENERATE_PER_TYPE,
  type Difficulty,
  type GenerateCounts,
} from "@/lib/ai-generate";
import type { QuestionType } from "@/lib/question-types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Status kunci API — hanya memberi tahu SUDAH/BELUM diatur, bukan nilainya. */
export async function GET() {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const { configured } = await resolveGeminiApiKey();
  return NextResponse.json({ configured });
}

const COUNT_KEYS: QuestionType[] = [
  "pilihan_ganda",
  "pilihan_ganda_kompleks",
  "benar_salah",
  "menjodohkan",
];

function parseCounts(body: Record<string, unknown>): GenerateCounts | string {
  const raw = body.counts;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return "Jumlah soal per jenis wajib diisi.";
  }
  const counts = {} as GenerateCounts;
  let total = 0;
  for (const k of COUNT_KEYS) {
    const v = Number((raw as Record<string, unknown>)[k] ?? 0);
    if (!Number.isInteger(v) || v < 0 || v > MAX_GENERATE_PER_TYPE) {
      return `Jumlah soal ${k} harus bilangan 0–${MAX_GENERATE_PER_TYPE}.`;
    }
    counts[k] = v;
    total += v;
  }
  if (total < 1) return "Pilih minimal 1 soal untuk dibuat.";
  if (total > MAX_GENERATE_TOTAL) {
    return `Total soal maksimal ${MAX_GENERATE_TOTAL} per sekali generate.`;
  }
  return counts;
}

export async function POST(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Data tidak valid." }, { status: 400 });
  }
  const subject = String(body.subject ?? "").trim();
  const material = String(body.material ?? "").trim();
  const rombel = String(body.rombel ?? "").trim();
  if (!subject) {
    return NextResponse.json(
      { error: "Mata pelajaran wajib diisi." },
      { status: 400 }
    );
  }
  if (!material) {
    return NextResponse.json(
      { error: "Materi/topik wajib diisi." },
      { status: 400 }
    );
  }
  if (!rombel) {
    return NextResponse.json({ error: "Kelas wajib dipilih." }, { status: 400 });
  }
  // Guru hanya boleh generate untuk kelas yang diampunya.
  if (me.role === "guru") {
    const mine = me.classes ?? [];
    if (!mine.includes(rombel)) {
      return NextResponse.json(
        { error: `Anda tidak mengampu kelas ${rombel}.` },
        { status: 403 }
      );
    }
  } else {
    // Admin: kelas harus dikenal (dari data siswa / penugasan guru).
    const known = await allClasses();
    const assigned = await query<{ class_name: string }>(
      `SELECT DISTINCT class_name FROM teacher_classes`
    );
    const all = new Set([...known, ...assigned.rows.map((r) => r.class_name)]);
    if (!all.has(rombel)) {
      return NextResponse.json(
        { error: `Kelas ${rombel} belum ada di data sekolah.` },
        { status: 400 }
      );
    }
  }
  const counts = parseCounts(body);
  if (typeof counts === "string") {
    return NextResponse.json({ error: counts }, { status: 400 });
  }
  // Tingkat kesulitan: bila tidak dikirim, pakai "sedang"; bila dikirim
  // harus salah satu dari mudah/sedang/sulit.
  const difficultyRaw = body.difficulty;
  let difficulty: Difficulty = "sedang";
  if (difficultyRaw !== undefined && difficultyRaw !== null && difficultyRaw !== "") {
    if (!isDifficulty(difficultyRaw)) {
      return NextResponse.json(
        { error: "Tingkat kesulitan tidak dikenal. Pilih mudah, sedang, atau sulit." },
        { status: 400 }
      );
    }
    difficulty = difficultyRaw;
  }

  const { configured, key } = await resolveGeminiApiKey();
  if (!configured || !key) {
    return NextResponse.json(
      {
        error:
          "Kunci API Gemini belum diatur. Minta admin mengisinya di menu Data Sekolah & Pengguna (bagian Kunci API Gemini), atau atur variabel GEMINI_API_KEY di Vercel.",
        keyMissing: true,
      },
      { status: 400 }
    );
  }
  try {
    const imageCount =
      typeof body.imageCount === "number" && body.imageCount > 0
        ? Math.floor(body.imageCount)
        : 0;
    const result = await generateDraftQuestions(
      { subject, material, rombel, counts, difficulty, imageCount },
      { apiKey: key }
    );
    return NextResponse.json({
      drafts: result.drafts,
      rejected: result.rejected,
      rejectedErrors: result.rejectedErrors,
      warnings: result.warnings,
    });
  } catch (e) {
    const msg =
      e instanceof Error ? e.message : "Gagal membuat soal. Coba lagi.";
    const status = /kuota|waktu|menghubungi|Server AI/i.test(msg) ? 502 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
