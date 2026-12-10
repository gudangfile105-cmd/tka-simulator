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
import { getMaterial } from "@/lib/materials";
import {
  BIN_COMPETENCIES,
  MATH_ELEMENTS,
  MATH_LEVELS,
  TKA_SUBJECTS,
  isBinCompetency,
  isMathElement,
  isMathLevel,
  isTkaSubject,
} from "@/lib/tka-framework";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Status kunci API — hanya memberi tahu SUDAH/BELUM diatur, bukan nilainya.
 * Generate soal HANYA untuk admin (2026-12-10): akun guru/sekolah tidak
 * lagi membuat soal — paket admin otomatis tampil di akun mereka.
 */
export async function GET() {
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  const { configured } = await resolveGeminiApiKey();
  return NextResponse.json({ configured });
}

const COUNT_KEYS: QuestionType[] = [
  "pilihan_ganda",
  "pilihan_ganda_kompleks",
  "pgk_kategori",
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
  // Generate soal HANYA untuk admin — guru yang mencoba langsung ke API
  // ditolak 403 (bukan hanya tombolnya yang disembunyikan).
  const me = await requireUser(["admin"]);
  if (me instanceof Response) return me;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Data tidak valid." }, { status: 400 });
  }
  const subject = String(body.subject ?? "").trim();
  let material = String(body.material ?? "").trim();
  let imageCount = Number(body.imageCount ?? 0) || 0;
  const rombel = String(body.rombel ?? "").trim();
  // Bahan tersimpan: bila client mengirim materialId, teks + gambar bahan
  // diambil dari database (bahan yang sudah TERSIMPAN saat upload), bukan
  // dari teks yang dikirim ulang client. Pemilik bahan diverifikasi.
  const materialIdRaw = body.materialId;
  let savedImages: { page?: number }[] = [];
  if (materialIdRaw !== undefined && materialIdRaw !== null && materialIdRaw !== "") {
    const materialId = Number(materialIdRaw);
    if (!Number.isInteger(materialId) || materialId <= 0) {
      return NextResponse.json({ error: "Bahan tersimpan tidak dikenal." }, { status: 400 });
    }
    const { material: saved, tableMissing } = await getMaterial(me, materialId);
    if (tableMissing) {
      return NextResponse.json(
        { error: "Tabel bahan belum ada — jalankan migrasi-bahan-tka.sql sekali di Supabase, lalu upload ulang bahannya." },
        { status: 400 }
      );
    }
    if (!saved) {
      return NextResponse.json(
        { error: "Bahan tersimpan tidak ditemukan. Upload ulang file PDF/Word-nya." },
        { status: 400 }
      );
    }
    material = saved.text;
    imageCount = saved.images.length;
    savedImages = saved.images;
  }
  // Daftar gambar bahan (nomor, halaman, konteks teks) untuk prompt AI —
  // supaya AI bisa mengaitkan gambar ke soal yang bersangkutan lewat
  // field image_index. Bila client tidak mengirimnya, hitung dari bahan
  // tersimpan (halaman saja, tanpa konteks).
  let images: { index: number; page?: number; context?: string }[] | undefined;
  if (Array.isArray(body.images)) {
    images = (body.images as unknown[])
      .map((x) => x as Record<string, unknown>)
      .filter((x) => typeof x?.index === "number")
      .slice(0, 10)
      .map((x) => ({
        index: Math.floor(x.index as number),
        page: typeof x.page === "number" ? Math.floor(x.page as number) : undefined,
        context: typeof x.context === "string" ? x.context.slice(0, 200) : undefined,
      }));
    if (images.length === 0) images = undefined;
  }
  if (!images && imageCount > 0) {
    images = Array.from({ length: Math.min(imageCount, 10) }, (_, i) => ({
      index: i,
      page: savedImages[i]?.page,
    }));
  }
  // TKA 2026 SD (Perkaban BSKAP 047/H/AN/2025): hanya 2 mata uji.
  if (!subject) {
    return NextResponse.json(
      { error: "Mata pelajaran wajib diisi." },
      { status: 400 }
    );
  }
  if (!isTkaSubject(subject)) {
    return NextResponse.json(
      {
        error: `TKA 2026 jenjang SD hanya menguji ${TKA_SUBJECTS.join(" dan ")}.`,
      },
      { status: 400 }
    );
  }
  // Pilihan kerangka TKA — divalidasi sesuai mapel (BIN: kompetensi;
  // Matematika: unsur + level). Level L1/L2/L3 tidak berlaku untuk BIN.
  const tkaRaw = (body.tka ?? {}) as Record<string, unknown>;
  const tka: {
    competency?: string;
    subCompetency?: string;
    element?: string;
    cognitiveLevel?: string;
  } = {};
  if (subject === "Bahasa Indonesia") {
    if (tkaRaw.competency !== undefined && tkaRaw.competency !== "") {
      if (!isBinCompetency(tkaRaw.competency)) {
        return NextResponse.json(
          { error: "Kompetensi Bahasa Indonesia tidak dikenal." },
          { status: 400 }
        );
      }
      tka.competency = String(tkaRaw.competency);
      const comp = BIN_COMPETENCIES.find((c) => c.value === tka.competency);
      if (tkaRaw.subCompetency !== undefined && tkaRaw.subCompetency !== "") {
        const sub = String(tkaRaw.subCompetency);
        if (!comp || !(comp.sub as readonly string[]).includes(sub)) {
          return NextResponse.json(
            { error: "Sub-kompetensi tidak cocok dengan kompetensi yang dipilih." },
            { status: 400 }
          );
        }
        tka.subCompetency = sub;
      }
    }
  } else {
    if (tkaRaw.element !== undefined && tkaRaw.element !== "") {
      if (!isMathElement(tkaRaw.element)) {
        return NextResponse.json(
          { error: "Unsur materi Matematika tidak dikenal." },
          { status: 400 }
        );
      }
      tka.element = String(tkaRaw.element);
    }
    if (tkaRaw.cognitiveLevel !== undefined && tkaRaw.cognitiveLevel !== "") {
      if (!isMathLevel(tkaRaw.cognitiveLevel)) {
        return NextResponse.json(
          { error: "Level kognitif tidak dikenal. Pilih L1, L2, atau L3." },
          { status: 400 }
        );
      }
      tka.cognitiveLevel = String(tkaRaw.cognitiveLevel);
    }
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
  // Admin: kelas harus dikenal (dari data siswa / penugasan guru).
  // (Cabang guru dihapus 2026-12-10: generate hanya untuk admin.)
  {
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
    // imageCount dari bahan tersimpan (materialId) sudah dihitung di atas;
    // bila tidak ada materialId, pakai angka dari client.
    const finalImageCount =
      materialIdRaw !== undefined && materialIdRaw !== null && materialIdRaw !== ""
        ? imageCount
        : typeof body.imageCount === "number" && body.imageCount > 0
          ? Math.floor(body.imageCount)
          : 0;
    // "Lanjutkan Sisa": teks soal yang sudah ada — soal baru tidak boleh
    // sama dengan ini (dedup di server).
    const existingTexts = Array.isArray(body.existingTexts)
      ? (body.existingTexts as unknown[])
          .filter((x): x is string => typeof x === "string" && x.trim() !== "")
          .slice(0, 100)
      : [];
    const result = await generateDraftQuestions(
      { subject, material, rombel, counts, difficulty, imageCount: finalImageCount, images, tka, existingTexts },
      { apiKey: key }
    );
    return NextResponse.json({
      drafts: result.drafts,
      rejected: result.rejected,
      rejectedErrors: result.rejectedErrors,
      warnings: result.warnings,
      requested: result.requested,
      got: result.got,
      missing: result.missing,
      quotaExhausted: result.quotaExhausted,
      incomplete: result.incomplete,
    });
  } catch (e) {
    const msg =
      e instanceof Error ? e.message : "Gagal membuat soal. Coba lagi.";
    const status = /kuota|waktu|menghubungi|Server AI/i.test(msg) ? 502 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
