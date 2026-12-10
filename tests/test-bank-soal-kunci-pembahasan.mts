// Uji revisi "Bank Soal, Kunci & Pembahasan" (2026-12-10 16:04 WIB).
// Este mengonfirmasi: akun sekolah = akun GURU (1 guru = 1 sekolah);
// paket admin otomatis tampil ke SEMUA akun guru (baca saja);
// fitur generate soal DIHAPUS dari akun guru/sekolah.
// (1) Pembahasan: validateDraft/draftToRow/rowToDraft membawa
//     explanation; prompt AI mewajibkan explanation di tiap soal.
// (2) Visibilitas: paket admin (owner null) terlihat guru sekolah lain;
//     paket guru lain TIDAK terlihat guru.
// (3) Soal lama tanpa pembahasan -> "" (tampil "—"), tidak crash.
// Mock, tanpa kunci API / DB. Jalankan:
//   npx tsx tests/test-bank-soal-kunci-pembahasan.mts
import {
  validateDraft,
  draftToRow,
  rowToDraft,
} from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/question-types.ts";
import { buildAiPrompt } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/ai-generate.ts";
import { canSeePackage, canEditPackage } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/scope.ts";
import type { SessionUser } from "/home/hatch/workspace/aplikasi-ujian-sekolah-v2-deploy/src/lib/auth.ts";

let pass = 0, fail = 0;
const t = (n: string, c: boolean) => { c ? (pass++, console.log("PASS:", n)) : (fail++, console.log("FAIL:", n)); };

// --- (1) pembahasan dibawa validateDraft -> draft -> row -> draft ---
const pg = validateDraft({
  type: "pilihan_ganda",
  question_text: "Hasil dari \\frac{1}{2} + \\frac{1}{4} adalah …",
  options: ["\\frac{3}{4}", "\\frac{2}{6}", "\\frac{1}{8}", "\\frac{4}{4}"],
  correct_index: 0,
  explanation: "Samakan penyebut menjadi 4, lalu jumlahkan pembilangnya.",
  weight: 1,
});
t("validateDraft PG membawa explanation", pg.ok && pg.draft.explanation === "Samakan penyebut menjadi 4, lalu jumlahkan pembilangnya.");
if (pg.ok) {
  const row = draftToRow(pg.draft);
  t("draftToRow membawa explanation", row.explanation === "Samakan penyebut menjadi 4, lalu jumlahkan pembilangnya.");
  const back = rowToDraft({ ...row, options: row.options, correct_index: row.correct_index, answer: row.answer });
  t("rowToDraft membawa explanation kembali", back?.explanation === "Samakan penyebut menjadi 4, lalu jumlahkan pembilangnya.");
}
const mcma = validateDraft({
  type: "pilihan_ganda_kompleks",
  question_text: "Manakah yang benar?",
  options: ["A", "B", "C", "D"],
  correct_indexes: [0, 2],
  explanation: "A dan C benar karena keduanya disebutkan dalam teks.",
});
t("validateDraft MCMA membawa explanation", mcma.ok && mcma.draft.explanation === "A dan C benar karena keduanya disebutkan dalam teks.");
const kat = validateDraft({
  type: "pgk_kategori",
  question_text: "Tentukan Benar atau Salah untuk setiap pernyataan berikut!",
  options: ["P1.", "P2.", "P3."],
  category_pair: "benar_salah",
  correct_values: [true, false, true],
  explanation: "P1 dan P3 sesuai teks, P2 bertentangan dengan teks.",
});
t("validateDraft PGK Kategori membawa explanation", kat.ok && kat.draft.explanation === "P1 dan P3 sesuai teks, P2 bertentangan dengan teks.");
const noExp = validateDraft({
  type: "pilihan_ganda",
  question_text: "Soal lama?",
  options: ["A", "B", "C", "D"],
  correct_index: 1,
});
t("draf tanpa explanation tetap valid dengan explanation ''", noExp.ok && noExp.draft.explanation === "");
const oldRow = rowToDraft({
  type: "pilihan_ganda",
  question_text: "Soal lama?",
  options: ["A", "B", "C", "D"],
  correct_index: 1,
  answer: null,
});
t("baris DB lama tanpa explanation -> '' (tampil —)", oldRow?.explanation === "");
const longExp = validateDraft({
  type: "pilihan_ganda",
  question_text: "Soal?",
  options: ["A", "B", "C", "D"],
  correct_index: 0,
  explanation: "x".repeat(2000),
});
t("explanation >1000 karakter dipotong, bukan ditolak", longExp.ok && (longExp.draft.explanation ?? "").length === 1000);
const mathExp = validateDraft({
  type: "pilihan_ganda",
  question_text: "Soal?",
  options: ["A", "B", "C", "D"],
  correct_index: 0,
  explanation: "Karena 1/2 + 1/4 = 3/4.",
});
t("simbol di explanation dinormalisasi (1/2 -> \\frac)", mathExp.ok && (mathExp.draft.explanation ?? "").includes("\\frac{1}{2}"));

// --- prompt AI mewajibkan explanation ---
const prompt = buildAiPrompt({
  subject: "Matematika",
  material: "Pecahan sederhana",
  rombel: "Kelas VI",
  counts: { pilihan_ganda: 1, pilihan_ganda_kompleks: 0, pgk_kategori: 0 },
  difficulty: "sedang",
});
t("prompt mewajibkan field explanation", prompt.includes('"explanation"') && /PEMBAHASAN \(WAJIB/.test(prompt));
t("prompt memberi contoh explanation di JSON", prompt.includes("Samakan penyebut"));

// --- (2) visibilitas paket admin ke semua sekolah ---
const guruSekolahA: SessionUser = { id: 11, name: "Guru A", username: "guru-a", role: "guru", locked: false, classes: ["Kelas VI"], schoolId: 1 };
const guruSekolahB: SessionUser = { id: 22, name: "Guru B", username: "guru-b", role: "guru", locked: false, classes: ["Kelas VI"], schoolId: 2 };
const adminPkg = { owner_id: null, school_id: null };
const guruAPkg = { owner_id: 11, school_id: 1 };
t("paket admin terlihat guru sekolah A", canSeePackage(guruSekolahA, adminPkg));
t("paket admin terlihat guru sekolah B (lain sekolah)", canSeePackage(guruSekolahB, adminPkg));
t("paket admin TIDAK bisa diubah guru", !canEditPackage(guruSekolahA, adminPkg) && !canEditPackage(guruSekolahB, adminPkg));
t("paket guru A TIDAK terlihat guru B", !canSeePackage(guruSekolahB, guruAPkg));
t("paket guru A terlihat guru A sendiri", canSeePackage(guruSekolahA, guruAPkg));

console.log(`\n${pass} lolos, ${fail} gagal`);
process.exit(fail ? 1 : 0);
