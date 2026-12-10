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
 * v2: semua 4 jenis soal dinilai otomatis (termasuk menjodohkan, kredit
 * sebagian per pasangan). `manual` selalu 0, dipertahankan untuk
 * kompatibilitas bentuk hasil lama.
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
