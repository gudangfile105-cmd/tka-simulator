import { scoreAnswer } from "./question-types";

export interface ExamQuestion {
  id: number;
  type?: string | null;
  correct_index: number;
  answer?: Record<string, unknown> | null;
  weight: number | string;
}

/**
 * Nilai = bobot jawaban benar / total bobot × 100.
 * v2 (TKA 2026, Perkaban BSKAP 047/H/AN/2025): hanya 3 bentuk resmi
 * yang dinilai otomatis (PG, PG kompleks MCMA, PGK Kategori dengan
 * kredit sebagian per pernyataan). `manual` selalu 0, dipertahankan
 * untuk kompatibilitas bentuk hasil lama.
 * Baris lama bertipe "menjodohkan" DIABAIKAN sepenuhnya — tidak masuk
 * total bobot maupun jumlah soal — supaya paket lama tidak rusak
 * nilainya hanya karena berisi soal lama.
 */
export function computeScore(
  questions: ExamQuestion[],
  answers: Record<string, unknown>
): { score: number; correct: number; total: number; manual: number } {
  let totalWeight = 0;
  let earned = 0;
  let correct = 0;
  let total = 0;
  let manual = 0;
  for (const q of questions) {
    // Soal lama menjodohkan bukan bentuk TKA — abaikan dari penilaian.
    if (q.type === "menjodohkan") continue;
    void manual;
    const w = Number(q.weight) || 1;
    totalWeight += w;
    total += 1;
    const credit = scoreAnswer(q, answers[String(q.id)]);
    earned += credit * w;
    if (credit === 1) correct += 1;
  }
  const score = totalWeight > 0 ? (earned / totalWeight) * 100 : 0;
  return {
    score: Math.round(score * 100) / 100,
    correct,
    total,
    manual,
  };
}
