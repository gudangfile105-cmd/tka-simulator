"use client";

import { useEffect, useState } from "react";
import { api, readJsonSafe } from "@/lib/client";
import { MathText } from "@/lib/math-text-view";
import { QuestionImage } from "@/components/QuestionImage";
import { attachMaterialImages } from "@/lib/material-images";
import { MAX_MATERIAL_FILE_BYTES } from "@/lib/material-limits";
import {
  DIFFICULTIES,
  IMAGE_POSITIONS,
  QUESTION_TYPES,
  categoryLabels,
  rowToDraft,
  typeLabel,
  validateDraft,
  type Difficulty,
  type DraftQuestion,
  type ImagePosition,
  type QuestionType,
} from "@/lib/question-types";
import {
  BIN_COMPETENCIES,
  CATEGORY_PAIRS,
  MATH_ELEMENT_DEFAULT,
  MATH_ELEMENTS,
  MATH_LEVEL_DEFAULT,
  MATH_LEVELS,
  PRACTICE_SET_NOTE,
  TKA_DURATION_MINUTES,
  TKA_PRESET_COUNTS,
  TKA_SUBJECTS,
  type CategoryPair,
} from "@/lib/tka-framework";

interface PackageItem {
  id: number;
  title: string;
  subject: string;
  description: string;
  owner_id: number | null;
  label: string;
  editable: boolean;
  question_count: number;
}

interface Question {
  id: number;
  question_text: string;
  options: string[];
  correct_index: number;
  weight: number;
  image_url: string | null;
  image_caption?: string | null;
  /** Tata letak gambar: "above" = di atas soal, "below" = di bawah soal. */
  image_position?: string | null;
  type: string;
  answer: Record<string, unknown> | null;
  /** Pembahasan dari admin/AI ("" = soal lama, tampil "—"). */
  explanation?: string | null;
}

const EMPTY_OPTIONS = ["", "", "", ""];

const COUNT_FIELDS: { key: QuestionType; label: string }[] = [
  { key: "pilihan_ganda", label: "Pilihan Ganda" },
  { key: "pilihan_ganda_kompleks", label: "Pilihan Ganda Kompleks (MCMA)" },
  { key: "pgk_kategori", label: "PGK Kategori" },
];

export default function BankSoalPage() {
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [selected, setSelected] = useState<PackageItem | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [pTitle, setPTitle] = useState("");
  const [pSubject, setPSubject] = useState("");
  const [pDesc, setPDesc] = useState("");

  // Form soal manual (semua jenis)
  const [qType, setQType] = useState<QuestionType>("pilihan_ganda");
  const [qText, setQText] = useState("");
  const [qOptions, setQOptions] = useState<string[]>([...EMPTY_OPTIONS]);
  const [qCorrect, setQCorrect] = useState(0);
  const [qCorrectMulti, setQCorrectMulti] = useState<number[]>([]);
  // PGK Kategori: pasangan kategori + satu nilai per pernyataan.
  const [qCategoryPair, setQCategoryPair] = useState<CategoryPair>("benar_salah");
  const [qCorrectValues, setQCorrectValues] = useState<boolean[]>([true, true, true]);
  const [qImageCaption, setQImageCaption] = useState("");
  const [qWeight, setQWeight] = useState(1);
  const [qImage, setQImage] = useState("");
  const [qImagePosition, setQImagePosition] = useState<ImagePosition>("below");
  const [qExplanation, setQExplanation] = useState("");
  // Generate Pembahasan (AI) untuk soal manual yang sedang diisi.
  const [qExpBusy, setQExpBusy] = useState(false);
  const [editQId, setEditQId] = useState<number | null>(null);
  const [editQNum, setEditQNum] = useState<number | null>(null);
  // Peran akun yang login — akun guru/sekolah (2026-12-10) hanya melihat
  // paket admin (baca saja): tanpa panel AI, tanpa buat/ubah/hapus soal.
  const [role, setRole] = useState("");
  const isGuru = role === "guru";

  async function loadPackages() {
    try {
      const d = await api<{ packages: PackageItem[] }>("/api/packages", {}, "memuat daftar paket");
      setPackages(d.packages);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat paket.");
    }
  }

  async function loadQuestions(pkg: PackageItem) {
    try {
      const d = await api<{ questions: Question[] }>(
        `/api/packages/${pkg.id}/questions`,
        {},
        "memuat soal"
      );
      setQuestions(d.questions);
      setSelected(pkg);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat soal.");
    }
  }

  useEffect(() => {
    loadPackages();
    api<{ user: { role: string } }>("/api/me")
      .then((d) => setRole(d.user.role ?? ""))
      .catch(() => undefined);
  }, []);

  async function createPackage(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      await api("/api/packages", {
        method: "POST",
        body: JSON.stringify({ title: pTitle, subject: pSubject, description: pDesc }),
      });
      setPTitle("");
      setPSubject("");
      setPDesc("");
      setMsg("Paket soal dibuat.");
      await loadPackages();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal membuat paket.");
    }
  }

  async function deletePackage(pkg: PackageItem) {
    if (!confirm(`Hapus paket "${pkg.title}" beserta semua soalnya?`)) return;
    try {
      await api(`/api/packages/${pkg.id}`, { method: "DELETE" });
      if (selected?.id === pkg.id) {
        setSelected(null);
        setQuestions([]);
      }
      setMsg("Paket dihapus.");
      await loadPackages();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menghapus paket.");
    }
  }

  function resetQForm() {
    setQType("pilihan_ganda");
    setQText("");
    setQOptions([...EMPTY_OPTIONS]);
    setQCorrect(0);
    setQCorrectMulti([]);
    setQCategoryPair("benar_salah");
    setQCorrectValues([true, true, true]);
    setQImageCaption("");
    setQWeight(1);
    setQImage("");
    setQImagePosition("below");
    setQExplanation("");
    setEditQId(null);
    setEditQNum(null);
  }

  function startEditQ(q: Question, num: number) {
    const d = rowToDraft(q);
    if (!d) {
      setErr("Soal lama ini bertipe menjodohkan — bukan bentuk soal resmi TKA 2026. Hapus soal ini, atau buat ulang sebagai PG / PGK MCMA / PGK Kategori.");
      return;
    }
    setEditQId(q.id);
    setEditQNum(num);
    setQType(d.type);
    setQText(d.question_text);
    const opts = [...d.options];
    while (opts.length < 4) opts.push("");
    setQOptions(opts.slice(0, 6));
    setQCorrect(d.correct_index ?? 0);
    setQCorrectMulti(d.correct_indexes ?? []);
    setQCategoryPair(d.category_pair ?? "benar_salah");
    setQCorrectValues(
      d.correct_values ?? d.options.map(() => true)
    );
    setQImageCaption(q.image_caption ?? "");
    setQWeight(Number(q.weight));
    setQImage(q.image_url ?? "");
    setQImagePosition(
      q.image_position === "above" ? "above" : "below"
    );
    setQExplanation(d.explanation ?? q.explanation ?? "");
    setErr("");
    setMsg("");
    // Formulir Ubah kini tampil langsung di bawah kartu soal yang sedang
    // diubah (bukan di bawah daftar), jadi tidak perlu menggulir.
  }

  function buildDraft(): DraftQuestion {
    const base = { question_text: qText, weight: qWeight, image_url: qImage || undefined, image_caption: qImageCaption || undefined, image_position: qImagePosition, explanation: qExplanation.trim() || undefined };
    switch (qType) {
      case "pilihan_ganda":
        return {
          ...base,
          type: qType,
          options: qOptions.map((o) => o.trim()),
          correct_index: qCorrect,
        };
      case "pilihan_ganda_kompleks":
        return {
          ...base,
          type: qType,
          options: qOptions.map((o) => o.trim()).filter((o) => o),
          correct_index: null,
          correct_indexes: qCorrectMulti,
        };
      case "pgk_kategori": {
        const statements = qOptions.map((o) => o.trim()).filter((o) => o);
        return {
          ...base,
          type: qType,
          options: statements,
          correct_index: null,
          category_pair: qCategoryPair,
          correct_values: statements.map((_, i) => qCorrectValues[i] ?? true),
        };
      }
    }
  }

  async function saveQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setErr("");
    setMsg("");
    const v = validateDraft(buildDraft());
    if (!v.ok) {
      setErr(v.error);
      return;
    }
    const payload = { ...v.draft, image_url: qImage, image_caption: qImageCaption, image_position: qImagePosition };
    try {
      if (editQId) {
        const r = await api<{ warning?: string }>(`/api/questions/${editQId}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        // Bila server mengembalikan warning (kolom posisi/pembahasan
        // tidak bisa dibuat otomatis), tampilkan — jangan sampai admin
        // mengira "Di atas soal" tersimpan padahal tidak.
        setMsg(r.warning ? `Soal diperbarui. Peringatan: ${r.warning}` : "Soal diperbarui.");
      } else {
        const r = await api<{ warning?: string }>(`/api/packages/${selected.id}/questions`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setMsg(r.warning ? `Soal ditambahkan. Peringatan: ${r.warning}` : "Soal ditambahkan.");
      }
      resetQForm();
      await loadQuestions(selected);
      await loadPackages();
      // Formulir Ubah tampil di dalam kartu soal, jadi setelah simpan
      // layar tetap di soal itu dan kunci yang baru langsung terlihat.
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan soal.");
    }
  }

  /**
   * Generate Pembahasan (AI) untuk soal manual yang sedang diisi.
   * Soal + kunci jawaban dikirim ke /api/ai-generate/explanation; hasil
   * mengisi kolom Pembahasan (bisa diubah lagi sebelum disimpan).
   * Bila pembahasan sudah ada, minta konfirmasi dulu supaya tidak
   * tertimpa diam-diam. Tidak butuh bahan upload.
   */
  async function generateExplanationForManual() {
    setErr("");
    setMsg("");
    const v = validateDraft(buildDraft());
    if (!v.ok) {
      setErr(`Isi soal dan kunci jawaban dulu: ${v.error}`);
      return;
    }
    if (qExplanation.trim()) {
      if (
        !confirm(
          "Pembahasan sudah ada. Ganti dengan hasil generate AI?"
        )
      ) {
        return;
      }
    }
    setQExpBusy(true);
    try {
      const d = await api<{ explanation: string }>(
        "/api/ai-generate/explanation",
        {
          method: "POST",
          body: JSON.stringify({
            ...v.draft,
            subject: selected?.subject ?? "",
          }),
        },
        "membuat pembahasan"
      );
      setQExplanation(d.explanation);
      setMsg("Pembahasan berhasil dibuat AI — periksa dan ubah bila perlu, lalu simpan soal.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal membuat pembahasan.");
    } finally {
      setQExpBusy(false);
    }
  }

  async function deleteQuestion(id: number) {
    if (!confirm("Hapus soal ini?")) return;
    try {
      await api(`/api/questions/${id}`, { method: "DELETE" });
      if (selected) await loadQuestions(selected);
      await loadPackages();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menghapus soal.");
    }
  }

  function keySummary(q: Question): string {
    const d = rowToDraft(q);
    if (!d) return "Soal lama (menjodohkan) — bukan bentuk TKA, tidak dinilai.";
    switch (d.type) {
      case "pilihan_ganda":
        return `Kunci: ${String.fromCharCode(65 + (d.correct_index ?? 0))}`;
      case "pilihan_ganda_kompleks":
        return `Kunci: ${(d.correct_indexes ?? [])
          .map((i) => String.fromCharCode(65 + i))
          .join(", ")}`;
      case "pgk_kategori": {
        const [first, second] = categoryLabels(d.category_pair);
        return `Kunci (${first}/${second}): ${(d.correct_values ?? [])
          .map((v, i) => `${i + 1}. ${v ? first : second}`)
          .join("; ")}`;
      }
    }
  }

  // Satu formulir dipakai dua tempat: saat Ubah tampil langsung di
  // dalam kartu soal yang sedang diubah; saat Tambah tampil di bawah
  // daftar soal. Jadi tidak ada lagi scroll ke bawah saat mengedit.
  const questionForm = (
    <form onSubmit={saveQuestion} className="mt">
      <h3>
        {editQId
          ? `Ubah Soal${editQNum ? ` #${editQNum}` : ""}`
          : "Tambah Soal Manual"}
      </h3>
      {!editQId && (
        <p className="hint">
          Isi soal satu per satu di sini — jalur manual ini yang paling
          bisa diandalkan bila hasil ekstrak PDF berantakan atau nomornya
          tidak sesuai. Pilih jenis soal, isi pilihan + kunci, tempel URL
          gambar bila ada, lalu simpan ke paket ini.
        </p>
      )}
      {editQId && (
        <p className="hint">
          Mengubah soal nomor {editQNum ?? ""} —{" "}
          {(() => {
            const eq = questions.find((x) => x.id === editQId);
            return eq ? keySummary(eq) : "";
          })()}
          . Pilih kunci jawaban yang baru di bawah, lalu klik Simpan
          Perubahan.
        </p>
      )}
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}
      <div className="form-row">
        <label>Jenis Soal</label>
        <select
          className="input"
          value={qType}
          onChange={(e) => setQType(e.target.value as QuestionType)}
        >
          {QUESTION_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div className="form-row">
        <label>Pertanyaan</label>
        <textarea
          className="textarea"
          rows={3}
          value={qText}
          onChange={(e) => setQText(e.target.value)}
          placeholder="cth. Bacalah teks berikut untuk menjawab soal nomor 1–3!&#10;&#10;Wisata Jolotundo Nganjuk atau Jolotundo Edupark merupakan salah satu tempat wisata di Nganjuk yang sedang hits. ...&#10;&#10;Kata &quot;Edupark&quot; pada nama Jolotundo Edupark merujuk pada kosakata khusus yang menggabungkan konsep ...."
          required
        />
        <p className="hint" style={{ margin: "4px 0" }}>
          Tips alinea: pisahkan tiap alinea dengan SATU baris kosong (tekan
          Enter 2x). Kalimat pengantar seperti “Bacalah teks berikut …” tulis
          sebagai alinea sendiri. Alinea panjang tampil rata kiri-kanan.
        </p>
        {qText.trim() && (
          <div className="hint" style={{ margin: "4px 0" }}>
            Pratinjau (pecahan tampil dengan garis per asli):{" "}
            <MathText text={qText} />
          </div>
        )}
      </div>
      {(qType === "pilihan_ganda" || qType === "pilihan_ganda_kompleks") && (
        <>
          {qOptions.map((o, idx) => (
            <div key={idx} className="form-row">
              <label>
                Pilihan {String.fromCharCode(65 + idx)}
                {qType === "pilihan_ganda" && idx === qCorrect
                  ? " (kunci jawaban)"
                  : ""}
                {qType === "pilihan_ganda_kompleks" &&
                qCorrectMulti.includes(idx)
                  ? " (kunci jawaban)"
                  : ""}
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {qType === "pilihan_ganda" ? (
                  <input
                    type="radio"
                    name="correct"
                    checked={qCorrect === idx}
                    onChange={() => setQCorrect(idx)}
                    title="Jadikan kunci jawaban"
                  />
                ) : (
                  <input
                    type="checkbox"
                    checked={qCorrectMulti.includes(idx)}
                    onChange={() =>
                      setQCorrectMulti((prev) =>
                        prev.includes(idx)
                          ? prev.filter((x) => x !== idx)
                          : [...prev, idx].sort((a, b) => a - b)
                      )
                    }
                    title="Tandai sebagai salah satu kunci jawaban"
                  />
                )}
                <input
                  className="input"
                  value={o}
                  onChange={(e) => {
                    const next = [...qOptions];
                    next[idx] = e.target.value;
                    setQOptions(next);
                  }}
                  required={qType === "pilihan_ganda"}
                />
              </div>
            </div>
          ))}
          {qType === "pilihan_ganda_kompleks" && (
            <p className="hint">
              Centang minimal 2 kunci jawaban. Pilihan boleh lebih dari 4 —
              kosongkan yang tidak dipakai.
            </p>
          )}
        </>
      )}

      {qType === "pgk_kategori" && (
        <>
          <p className="hint">
            PGK Kategori (bentuk resmi TKA): tulis 2-5 pernyataan, lalu nilai
            tiap pernyataan dengan pasangan kategori yang dipilih. Setiap
            pernyataan dinilai sendiri saat ujian.
          </p>
          <div className="form-row">
            <label>Pasangan Kategori</label>
            <select
              className="input"
              value={qCategoryPair}
              onChange={(e) => setQCategoryPair(e.target.value as CategoryPair)}
            >
              {(Object.keys(CATEGORY_PAIRS) as CategoryPair[]).map((p) => (
                <option key={p} value={p}>
                  {CATEGORY_PAIRS[p][0]} / {CATEGORY_PAIRS[p][1]}
                </option>
              ))}
            </select>
          </div>
          {qOptions.slice(0, 5).map((o, idx) => {
            const [first, second] = categoryLabels(qCategoryPair);
            const val = qCorrectValues[idx] ?? true;
            return (
              <div key={idx} className="form-row">
                <label>Pernyataan {idx + 1}</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    className="input"
                    value={o}
                    onChange={(e) => {
                      const next = [...qOptions];
                      next[idx] = e.target.value;
                      setQOptions(next);
                    }}
                    placeholder={idx < 2 ? "Wajib diisi" : "Opsional — kosongkan bila tidak dipakai"}
                  />
                  <div className="btn-row" style={{ flexShrink: 0 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${val ? "btn-primary" : ""}`}
                      onClick={() => {
                        const next = [...qCorrectValues];
                        next[idx] = true;
                        setQCorrectValues(next);
                      }}
                    >
                      {first}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${!val ? "btn-primary" : ""}`}
                      onClick={() => {
                        const next = [...qCorrectValues];
                        next[idx] = false;
                        setQCorrectValues(next);
                      }}
                    >
                      {second}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          <p className="hint">Isi minimal 2 pernyataan; yang kosong diabaikan.</p>
        </>
      )}

      <div className="form-row">
        <label>Pembahasan (1-2 kalimat, level SD)</label>
        <textarea
          className="textarea"
          rows={2}
          value={qExplanation}
          onChange={(e) => setQExplanation(e.target.value)}
          placeholder="cth. Samakan penyebut menjadi 4, lalu jumlahkan pembilangnya."
        />
        <div className="hint" style={{ margin: "4px 0" }}>
          Jelaskan mengapa kunci jawaban itu benar. Pembahasan tampil di
          akun sekolah bersama kunci jawaban.
          {qExplanation.trim() && (
            <>
              {" "}Pratinjau: <MathText text={qExplanation} />
            </>
          )}
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            disabled={qExpBusy}
            onClick={generateExplanationForManual}
          >
            {qExpBusy ? "AI sedang menulis pembahasan…" : "✨ Generate Pembahasan"}
          </button>
        </div>
        <p className="hint" style={{ margin: "4px 0" }}>
          Tombol ini meminta AI membuatkan pembahasan dari soal dan kunci
          jawaban di atas — tanpa perlu upload bahan. Hasilnya bisa diubah
          lagi sebelum soal disimpan. Bila pembahasan sudah ada, tombol ini
          akan meminta konfirmasi dulu sebelum menggantinya.
        </p>
      </div>

      <div className="form-inline">
        <div className="form-row">
          <label>Bobot Soal</label>
          <input
            type="number"
            min={0.5}
            step={0.5}
            className="input"
            value={qWeight}
            onChange={(e) => setQWeight(Number(e.target.value) || 1)}
          />
        </div>
        <div className="form-row">
          <label>Gambar Soal (URL, opsional)</label>
          <input
            className="input"
            value={qImage}
            onChange={(e) => setQImage(e.target.value)}
            placeholder="https://… (cth. URL publik Supabase Storage)"
          />
        </div>
        <div className="form-row">
          <label>Tata Letak Gambar</label>
          <select
            className="input"
            value={qImagePosition}
            onChange={(e) => setQImagePosition(e.target.value as ImagePosition)}
          >
            {IMAGE_POSITIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <p className="hint" style={{ margin: "4px 0" }}>
            Gambar tampil di atas teks soal atau di bawah teks soal — di
            daftar soal, di ujian siswa, dan di penilaian.
          </p>
        </div>
        <div className="form-row">
          <label>Unggah Gambar (opsional, maks. 500 KB)</label>
          <input
            className="input"
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 500_000) { setErr("Ukuran gambar maks. 500 KB."); return; }
              const reader = new FileReader();
              reader.onload = () => { const s = String(reader.result ?? ""); if (s.length > 600_000) { setErr("Gambar terlalu besar setelah dikodekan."); return; } setQImage(s); };
              reader.readAsDataURL(f);
            }}
          />
        </div>
        <div className="form-row">
          <label>Keterangan Gambar (opsional)</label>
          <input className="input" value={qImageCaption} onChange={(e) => setQImageCaption(e.target.value)} placeholder="cth. Gambar 1: Segitiga ABC" />
        </div>
        {qImage && (
          <div className="form-row">
            <QuestionImage src={qImage} caption={qImageCaption} maxHeight={220} alt="Pratinjau gambar soal" />
          </div>
        )}
      </div>
      <div className="btn-row">
        <button className="btn btn-primary" type="submit">
          {editQId ? "Simpan Perubahan" : "Tambah Soal Manual"}
        </button>
        {editQId && (
          <button type="button" className="btn" onClick={resetQForm}>
            Batal
          </button>
        )}
      </div>
    </form>
  );

  // Akun guru/sekolah hanya melihat paket ADMIN (owner_id null) —
  // paket guru lain (dan paket lama milik guru itu sendiri) tidak
  // tampil di halaman ini. Paket admin otomatis terlihat semua sekolah.
  const visiblePackages = isGuru
    ? packages.filter((p) => p.owner_id === null)
    : packages;

  return (
    <div>
      <h2>{isGuru ? "3. Bank Soal, Kunci & Pembahasan" : "3. Bank Soal & Multimedia"}</h2>
      <p className="page-sub">
        {isGuru
          ? "Paket soal dibuat admin dan otomatis tampil di semua akun sekolah. Buka paket untuk melihat daftar soal, kunci jawaban, dan pembahasannya. Akun sekolah tidak dapat mengubah, menambah, atau menghapus soal."
          : "Paket soal dibuat admin (Paket bersama) dan otomatis tampil di semua akun sekolah, lengkap dengan kunci jawaban dan pembahasan."}
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      {/* Panel "Buat Soal dengan AI" HANYA untuk admin — akun guru/sekolah
          tidak lagi generate soal (2026-12-10), jadi panel ini tidak
          dirender sama sekali untuk guru. */}
      {!isGuru && (
        <AiGeneratorPanel
          packages={packages}
          onSaved={async (pkgId) => {
            await loadPackages();
            const d = await api<{ packages: PackageItem[] }>("/api/packages");
            const pkg = d.packages.find((p) => p.id === pkgId);
            if (pkg) await loadQuestions(pkg);
          }}
          setErr={setErr}
          setMsg={setMsg}
        />
      )}

      {!isGuru && (
      <div className="card">
        <h3>Buat Paket Soal</h3>
        <form onSubmit={createPackage}>
          <div className="form-inline">
            <div className="form-row">
              <label>Judul Paket</label>
              <input
                className="input"
                value={pTitle}
                onChange={(e) => setPTitle(e.target.value)}
                placeholder="cth. Matematika — Paket 1"
                required
              />
            </div>
            <div className="form-row">
              <label>Mata Pelajaran</label>
              <input
                className="input"
                value={pSubject}
                onChange={(e) => setPSubject(e.target.value)}
                placeholder="cth. Matematika"
              />
            </div>
            <div className="form-row">
              <label>Keterangan</label>
              <input
                className="input"
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
              />
            </div>
            <button className="btn btn-primary" type="submit">
              Buat Paket
            </button>
          </div>
        </form>
      </div>
      )}

      <div className="card">
        <h3>Daftar Paket</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Paket</th>
                <th>Mata Pelajaran</th>
                <th>Pemilik</th>
                <th>Soal</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {visiblePackages.map((p) => (
                <tr key={p.id}>
                  <td className="wrap">{p.title}</td>
                  <td>{p.subject || "—"}</td>
                  <td>
                    <span
                      className={`badge ${
                        p.label.startsWith("Paket saya")
                          ? "badge-blue"
                          : p.label.startsWith("Paket bersama")
                            ? "badge-green"
                            : "badge-gray"
                      }`}
                    >
                      {p.label}
                    </span>
                  </td>
                  <td>{p.question_count}</td>
                  <td>
                    <div className="btn-row">
                      <button className="btn btn-sm" onClick={() => loadQuestions(p)}>
                        Lihat Soal
                      </button>
                      {p.editable && !isGuru && (
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() => deletePackage(p)}
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {visiblePackages.length === 0 && (
          <p className="muted mt">
            {isGuru
              ? "Belum ada paket soal dari admin. Paket akan tampil otomatis di sini setelah admin membuat paket soal."
              : "Belum ada paket soal yang terlihat untuk Anda."}
          </p>
        )}
      </div>

      {selected && (
        <div className="card">
          <h3>
            Soal — {selected.title}{" "}
            <span className="badge badge-gray">{selected.label}</span>
          </h3>
          <div className="btn-row">
          </div>
          {questions.map((q, i) => {
            const d = rowToDraft(q);
            const beingEdited = editQId === q.id;
            if (!d) {
              // Soal lama menjodohkan — bukan bentuk TKA: tampilkan
              // pemberitahuan saja, jangan ditampilkan sebagai soal.
              return (
                <div
                  key={q.id}
                  style={{
                    border: "1px dashed var(--border)",
                    borderRadius: 8,
                    padding: 12,
                    marginBottom: 10,
                  }}
                >
                  <strong>
                    {i + 1}. {q.question_text}
                  </strong>{" "}
                  <span className="badge badge-gray">Menjodohkan (lama)</span>
                  <p className="hint" style={{ margin: "4px 0" }}>
                    Soal lama ini bertipe menjodohkan — bukan bentuk soal
                    resmi TKA 2026, jadi tidak ditampilkan di ujian dan
                    tidak dinilai. Hapus soal ini atau buat ulang sebagai PG
                    / PGK MCMA / PGK Kategori.
                  </p>
                  {selected.editable && !isGuru && (
                    <div className="btn-row">
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => deleteQuestion(q.id)}
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </div>
              );
            }
            return (
              <div
                key={q.id}
                style={{
                  border: beingEdited
                    ? "3px solid #ff8a00"
                    : "1px solid var(--border)",
                  borderRadius: 8,
                  padding: 12,
                  marginBottom: 10,
                  background: beingEdited ? "#fff7ed" : undefined,
                }}
              >
                {q.image_url && q.image_position === "above" && (
                  <QuestionImage src={q.image_url} caption={q.image_caption} maxHeight={220} />
                )}
                <strong>
                  {i + 1}. <MathText text={q.question_text} />
                </strong>{" "}
                <span className="badge badge-blue">{typeLabel(q.type)}</span>{" "}
                <span className="badge badge-blue">Bobot {Number(q.weight)}</span>
                {beingEdited && (
                  <span className="badge" style={{ background: "#ff8a00", color: "#fff" }}>
                    Sedang diubah
                  </span>
                )}
                {q.image_url && q.image_position !== "above" && (
                  <QuestionImage src={q.image_url} caption={q.image_caption} maxHeight={220} />
                )}
                {d.type === "pgk_kategori" && (
                  <div className="mt">
                    <strong>Pernyataan</strong>
                    <ol style={{ margin: "4px 0" }}>
                      {d.options.map((o, i) => {
                        const [first, second] = categoryLabels(d.category_pair);
                        const v = (d.correct_values ?? [])[i];
                        return (
                          <li key={i}>
                            <MathText text={o} /> —{" "}
                            <strong style={{ color: "var(--success)" }}>
                              {v ? first : second}
                            </strong>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
                {d.type !== "pgk_kategori" && d.options.length > 0 && (
                  <ol type="A" style={{ margin: "8px 0" }}>
                    {d.options.map((o, idx) => {
                      const isKey =
                        d.type === "pilihan_ganda_kompleks"
                          ? (d.correct_indexes ?? []).includes(idx)
                          : idx === (d.correct_index ?? -1);
                      return (
                        <li
                          key={idx}
                          style={{
                            fontWeight: isKey ? 700 : 400,
                            color: isKey ? "var(--success)" : undefined,
                          }}
                        >
                          <MathText text={o} />
                          {isKey ? " ✓ (kunci)" : ""}
                        </li>
                      );
                    })}
                  </ol>
                )}
                <p className="hint" style={{ margin: "4px 0" }}>
                  {keySummary(q)}
                </p>
                <div style={{ margin: "6px 0", background: "var(--surface-muted, #f6f1e7)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px" }}>
                  <strong>Pembahasan:</strong>{" "}
                  {q.explanation?.trim() ? (
                    <MathText text={q.explanation} />
                  ) : (
                    <span className="muted">—</span>
                  )}
                </div>
                {selected.editable && !isGuru && (
                  <div className="btn-row">
                    <button className="btn btn-sm" onClick={() => startEditQ(q, i + 1)}>
                      Ubah
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => deleteQuestion(q.id)}
                    >
                      Hapus
                    </button>
                  </div>
                )}
                {beingEdited && questionForm}
              </div>
            );
          })}
          {questions.length === 0 && (
            <p className="muted">Belum ada soal di paket ini.</p>
          )}

          {selected.editable && !editQId && !isGuru && questionForm}
          {isGuru && (
            <p className="hint">
              Paket dari admin — akun sekolah hanya dapat melihat daftar soal,
              kunci jawaban, dan pembahasan di atas.
            </p>
          )}
          {!selected.editable && !isGuru && (
            <p className="hint">
              Paket ini bukan milik Anda (atau paket bersama) — hanya admin yang
              dapat mengubahnya.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Panel "Buat Soal dengan AI" (Gemini) — draf ditinjau dulu, baru disimpan.
// ---------------------------------------------------------------------------

function AiGeneratorPanel({
  packages,
  onSaved,
  setErr,
  setMsg,
}: {
  packages: PackageItem[];
  onSaved: (packageId: number) => Promise<void>;
  setErr: (s: string) => void;
  setMsg: (s: string) => void;
}) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [rombelOptions, setRombelOptions] = useState<string[]>([]);
  // TKA 2026 SD: hanya Bahasa Indonesia dan Matematika.
  const [subject, setSubject] = useState<string>("Bahasa Indonesia");
  const [rombel, setRombel] = useState("");
  const [material, setMaterial] = useState("");
  const [materialImages, setMaterialImages] = useState<{ name: string; dataUrl: string; page?: number }[]>([]);
  // Teks per halaman PDF — dipakai sebagai konteks saat mengaitkan gambar
  // ke soal (gambar di halaman berapa, teks apa di sekitarnya).
  const [materialPageTexts, setMaterialPageTexts] = useState<{ page: number; text: string }[]>([]);
  const [materialFileName, setMaterialFileName] = useState("");
  const [materialTruncated, setMaterialTruncated] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  // Bahan tersimpan (alur baru): upload -> SIMPAN ke database -> baru
  // "Ekstrak Soal". materialId dipakai generate supaya AI membaca bahan
  // yang sudah tersimpan, bukan teks yang dikirim ulang dari browser.
  const [materialId, setMaterialId] = useState<number | null>(null);
  const [materialSaved, setMaterialSaved] = useState(false);
  const [savedMaterials, setSavedMaterials] = useState<
    { id: number; fileName: string; kind: string; text: string; truncated: boolean; charCount: number; images: { name: string; dataUrl: string; page?: number }[]; createdAt: string }[]
  >([]);
  const [savedMaterialsNote, setSavedMaterialsNote] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("sedang");
  const [counts, setCounts] = useState<Record<QuestionType, number>>({
    pilihan_ganda: 5,
    pilihan_ganda_kompleks: 0,
    pgk_kategori: 0,
  });
  // Pilihan kerangka TKA — BIN: kompetensi; Matematika: unsur + level.
  const [binCompetency, setBinCompetency] = useState("");
  const [binSubCompetency, setBinSubCompetency] = useState("");
  const [mathElement, setMathElement] = useState("");
  const [mathLevel, setMathLevel] = useState("");
  const isBinSubject = subject === "Bahasa Indonesia";
  const selectedBinComp = BIN_COMPETENCIES.find((c) => c.value === binCompetency);
  const selectedMathElement = MATH_ELEMENTS.find((e) => e.value === mathElement);
  const total = COUNT_FIELDS.reduce((s, f) => s + (counts[f.key] || 0), 0);
  const [drafts, setDrafts] = useState<DraftQuestion[] | null>(null);
  const [rejected, setRejected] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  // Jumlah yang diminta / masih kurang (per jenis) dari generate terakhir
  // — dipakai tombol "Lanjutkan Sisa".
  const [requestedCounts, setRequestedCounts] = useState<Record<QuestionType, number> | null>(null);
  const [missingCounts, setMissingCounts] = useState<Record<QuestionType, number> | null>(null);
  const [quotaExhausted, setQuotaExhausted] = useState(false);
  const missingTotal = missingCounts
    ? COUNT_FIELDS.reduce((s, f) => s + (missingCounts[f.key] || 0), 0)
    : 0;
  const missingLabel = missingCounts
    ? COUNT_FIELDS.filter((f) => (missingCounts[f.key] || 0) > 0)
        .map((f) => `${f.label.replace(" (MCMA)", "")} ${missingCounts[f.key]}`)
        .join(" • ")
    : "";
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<string>("new");
  const [newTitle, setNewTitle] = useState("");

  useEffect(() => {
    void loadSavedMaterials();
    api<{ configured: boolean }>("/api/ai-generate")
      .then((d) => setConfigured(d.configured))
      .catch(() => setConfigured(false));
    api<{ user: { role: string; classes?: string[] } }>("/api/me")
      .then(async (d) => {
        if (d.user.role === "guru") {
          setRombelOptions(d.user.classes ?? []);
        } else {
          const st = await api<{ classes: string[] }>("/api/students");
          setRombelOptions(st.classes ?? []);
        }
      })
      .catch(() => undefined);
  }, []);

  const effectiveRombel = rombel || rombelOptions[0] || "";
  const editablePackages = packages.filter((p) => p.editable);

  async function loadSavedMaterials() {
    try {
      const d = await api<{
        materials: { id: number; fileName: string; kind: string; text: string; truncated: boolean; charCount: number; images: { name: string; dataUrl: string; page?: number }[]; createdAt: string }[];
        tableMissing?: boolean;
      }>("/api/ai-generate/materials", {}, "memuat daftar bahan");
      setSavedMaterials(d.materials ?? []);
      setSavedMaterialsNote(
        d.tableMissing
          ? "Tabel bahan belum ada — jalankan migrasi-bahan-tka.sql sekali di Supabase supaya bahan tersimpan."
          : ""
      );
    } catch {
      setSavedMaterials([]);
    }
  }

  async function useSavedMaterial(m: {
    id: number; fileName: string; text: string; truncated: boolean; images: { name: string; dataUrl: string }[];
  }) {
    setMaterial(m.text);
    setMaterialImages(m.images ?? []);
    setMaterialFileName(m.fileName);
    setMaterialTruncated(Boolean(m.truncated));
    setMaterialId(m.id);
    setMaterialSaved(true);
    setMsg(`Bahan tersimpan "${m.fileName}" dipakai — klik "Ekstrak Soal" untuk membuat soal dari bahan ini.`);
  }

  async function uploadMaterial(file: File) {
    setErr("");
    setMsg("");
    setUploadBusy(true);
    try {
      // Validasi di sisi client dulu supaya pesan langsung jelas.
      const lower = file.name.toLowerCase();
      if (!lower.endsWith(".pdf") && !lower.endsWith(".docx")) {
        throw new Error("Format file tidak didukung. Unggah bahan dalam format PDF atau Word (.docx).");
      }
      if (file.size > MAX_MATERIAL_FILE_BYTES) {
        throw new Error("Ukuran file maksimal 4 MB (batas server).");
      }
      const form = new FormData();
      form.append("file", file);
      const r = await fetch("/api/ai-generate/upload-material", { method: "POST", body: form });
      // PENTING: baca sebagai TEKS dulu, baru parse JSON bila memang JSON.
      // Respons HTML (route belum ada di deployment live, halaman error
      // Vercel, sesi habis) sebelumnya melempar "Unexpected token '<'..."
      // yang tidak memberi tahu apa-apa.
      const { data: d, isJson, errorMessage } = await readJsonSafe<{
        fileName: string; text: string; images?: { name: string; dataUrl: string; page?: number }[];
        imageNote?: string | null; pageTexts?: { page: number; text: string }[];
        truncated?: boolean; charCount?: number; materialId?: number | null;
        saved?: boolean; saveNote?: string | null; error?: string;
      }>(r, "mengunggah bahan");
      if (!r.ok) {
        if (isJson && d?.error) throw new Error(d.error);
        throw new Error(errorMessage ?? "Gagal mengunggah bahan.");
      }
      if (!isJson || !d) {
        throw new Error(errorMessage ?? "Gagal mengunggah bahan: server mengembalikan data yang tidak dikenali.");
      }
      setMaterial(d.text);
      setMaterialImages(d.images ?? []);
      setMaterialPageTexts(d.pageTexts ?? []);
      setMaterialFileName(d.fileName);
      setMaterialTruncated(Boolean(d.truncated));
      setMaterialId(d.materialId ?? null);
      setMaterialSaved(Boolean(d.saved));
      setMsg(
        (d.saved
          ? `✓ Bahan tersimpan: "${d.fileName}", ${d.charCount} karakter teks` +
            (d.images?.length ? `, ${d.images.length} gambar terdeteksi (sudah dikecilkan untuk HP).` : ", tanpa gambar.") +
            (d.truncated ? " Teks dipotong ke batas prompt." : "") +
            " Klik \"Ekstrak Soal\" untuk membuat soal dari bahan ini."
          : `Bahan "${d.fileName}" terbaca: ${d.charCount} karakter teks` +
            (d.images?.length ? `, ${d.images.length} gambar terdeteksi (sudah dikecilkan untuk HP).` : ", tanpa gambar.") +
            (d.truncated ? " Teks dipotong ke batas prompt." : "")) +
          (d.imageNote ? ` ${d.imageNote}` : "") +
          (d.saveNote ? ` ${d.saveNote}` : "")
      );
      void loadSavedMaterials();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal membaca file bahan.");
    } finally {
      setUploadBusy(false);
    }
  }

  /** Preset "Paket TKA 30 soal": total 30 soal (75 menit) dengan komposisi
   * acuan dari latihan resmi Pusmendik — BUKAN proporsi resmi BSKAP. */
  function applyTkaPreset() {
    const preset =
      TKA_PRESET_COUNTS[subject as keyof typeof TKA_PRESET_COUNTS];
    if (!preset) return;
    setCounts({ ...preset });
    setNewTitle(`TKA 2026 — ${subject} (30 soal)`);
    setMsg(
      `Preset TKA diterapkan: ${preset.pilihan_ganda} PG + ${preset.pilihan_ganda_kompleks} PGK MCMA + ${preset.pgk_kategori} PGK Kategori = 30 soal, durasi 75 menit. Komposisi ini acuan dari latihan resmi Pusmendik, bukan proporsi resmi BSKAP. Atur durasi 75 menit di menu Jadwal saat membuat jadwal.`
    );
  }

  /**
   * Generate soal dengan AI.
   * - generate(false): generate baru dengan jumlah di atas.
   * - generate(true) — "Lanjutkan Sisa": hanya membuat jumlah yang MASIH
   *   KURANG per jenis (missingCounts), dan draf baru ditambahkan ke draf
   *   yang sudah ada — soal yang sudah dibuat tidak dibuat ulang.
   * Server menjalankan potongan BERURUTAN (bukan paralel) supaya kuota
   * gratis Gemini tidak langsung habis; bila tetap kurang, UI menampilkan
   * jumlah pastinya dan tombol ini, bukan mengklaim jumlah penuh.
   */
  async function generate(resume = false) {
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      const useCounts = resume && missingCounts ? missingCounts : counts;
      const existing = resume && drafts ? drafts.map((d) => d.question_text) : [];
      const d = await api<{
        drafts: DraftQuestion[];
        rejected: number;
        rejectedErrors: string[];
        warnings?: string[];
        requested?: Record<QuestionType, number>;
        got?: Record<QuestionType, number>;
        missing?: Record<QuestionType, number>;
        quotaExhausted?: boolean;
        incomplete?: boolean;
      }>("/api/ai-generate", {
        method: "POST",
        body: JSON.stringify({
          subject: subject.trim(),
          material: material.trim(),
          // Bila bahan sudah tersimpan, server membaca bahan dari database.
          materialId: materialId ?? undefined,
          rombel: effectiveRombel,
          counts: useCounts,
          difficulty,
          imageCount: materialImages.length,
          // Daftar gambar bahan (nomor, halaman, konteks teks) supaya AI
          // mengaitkan tiap gambar ke soal yang bersangkutan (image_index).
          images: materialImages.map((m, i) => ({
            index: i,
            page: m.page,
            context: m.page
              ? (materialPageTexts.find((p) => p.page === m.page)?.text ?? "").slice(0, 200)
              : undefined,
          })),
          existingTexts: existing,
          // Kerangka TKA 2026: BIN = kompetensi; Matematika = unsur + level.
          tka: isBinSubject
            ? {
                competency: binCompetency || undefined,
                subCompetency: binSubCompetency || undefined,
              }
            : {
                element: mathElement || undefined,
                cognitiveLevel: mathLevel || undefined,
              },
        }),
      }, "membuat soal dengan AI");
      // Gambar dari bahan dikaitkan ke draf yang bersangkutan: draf yang
      // AI beri image_index mendapat gambar itu (halaman yang sama);
      // draf yang menyebut "gambar" tapi tanpa image_index mendapat
      // gambar pertama yang belum dipakai. Guru tetap bisa mengganti /
      // menghapusnya di editor draf.
      const withImages = attachMaterialImages(d.drafts, materialImages);
      const merged = resume && drafts ? [...drafts, ...withImages] : withImages;
      // Dedup: soal yang sama (teks sama) tidak masuk dua kali.
      const seenTexts = new Set<string>();
      const deduped = merged.filter((dr) => {
        const k = dr.question_text.trim().toLowerCase();
        if (seenTexts.has(k)) return false;
        seenTexts.add(k);
        return true;
      });
      setDrafts(deduped);
      setRejected(d.rejected);
      setWarnings(d.warnings ?? []);
      setQuotaExhausted(Boolean(d.quotaExhausted));
      if (d.requested) {
        setRequestedCounts(resume && requestedCounts ? requestedCounts : d.requested);
      }
      setMissingCounts(d.missing ?? null);
      if (d.drafts.length === 0 && !resume) {
        setErr("AI tidak menghasilkan soal yang valid kali ini. Coba lagi atau perjelas materinya.");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal membuat soal dengan AI.");
    } finally {
      setBusy(false);
    }
  }

  function updateDraft(idx: number, next: DraftQuestion) {
    setDrafts((prev) => (prev ? prev.map((d, i) => (i === idx ? next : d)) : prev));
  }

  async function saveDrafts() {
    if (!drafts || drafts.length === 0) return;
    setErr("");
    setMsg("");
    // Validasi di client dengan aturan yang sama seperti server.
    for (let i = 0; i < drafts.length; i++) {
      const v = validateDraft(drafts[i]);
      if (!v.ok) {
        setErr(`Draf soal ke-${i + 1} belum valid: ${v.error}`);
        return;
      }
    }
    setBusy(true);
    try {
      const body: Record<string, unknown> = { drafts, subject: subject.trim() };
      if (target === "new") {
        body.newPackageTitle = newTitle.trim();
      } else {
        body.packageId = Number(target);
      }
      const d = await api<{ packageId: number; saved: number; warning?: string }>("/api/ai-generate/save", {
        method: "POST",
        body: JSON.stringify(body),
      }, "menyimpan soal hasil AI");
      setMsg(d.warning ? `${d.saved} soal hasil AI tersimpan ke paket. Peringatan: ${d.warning}` : `${d.saved} soal hasil AI tersimpan ke paket.`);
      setDrafts(null);
      setRejected(0);
      await onSaved(d.packageId);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan soal hasil AI.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h3>✨ Buat Soal dengan AI — TKA 2026 (Perkaban BSKAP 047/H/AN/2025)</h3>
      <p className="hint">
        Generate mengikuti kerangka resmi TKA 2026 jenjang SD: hanya
        Bahasa Indonesia (membaca) dan Matematika, Kelas VI, dengan 3
        bentuk soal resmi — Pilihan Ganda, PGK MCMA, dan PGK Kategori.
      </p>
      {configured === false && (
        <p className="error">
          Kunci API Gemini belum diatur, jadi tombol buat soal belum aktif.
          Admin dapat mengisinya di menu Data Sekolah &amp; Pengguna (bagian
          Kunci API Gemini) — kunci gratis dari Google AI Studio — atau lewat
          variabel <code>GEMINI_API_KEY</code> di Vercel.
        </p>
      )}
      <div className="form-inline">
        <div className="form-row">
          <label>Mata Pelajaran (TKA SD)</label>
          <select
            className="input"
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setBinCompetency("");
              setBinSubCompetency("");
              setMathElement("");
              setMathLevel("");
            }}
          >
            {TKA_SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label>Kelas</label>
          {rombelOptions.length > 0 ? (
            <select
              className="input"
              value={effectiveRombel}
              onChange={(e) => setRombel(e.target.value)}
            >
              {rombelOptions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="input"
              value={rombel}
              onChange={(e) => setRombel(e.target.value)}
              placeholder="cth. Kelas IV"
            />
          )}
        </div>
      </div>
      <div className="form-row">
        <label>Materi / Topik</label>
        <textarea
          className="textarea"
          rows={2}
          value={material}
          onChange={(e) => {
            setMaterial(e.target.value);
            // Materi diubah manual -> bahan tersimpan tidak lagi cocok.
            if (materialId !== null) {
              setMaterialId(null);
              setMaterialSaved(false);
            }
          }}
          placeholder="cth. Pecahan sederhana: mengenal 1/2, 1/3, 1/4 dan pecahan senilai."
        />
      </div>
      {isBinSubject ? (
        <div className="form-inline">
          <div className="form-row">
            <label>Kompetensi Membaca (Perkaban 047)</label>
            <select
              className="input"
              value={binCompetency}
              onChange={(e) => {
                setBinCompetency(e.target.value);
                setBinSubCompetency("");
              }}
            >
              <option value="">Semua kompetensi</option>
              {BIN_COMPETENCIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            {selectedBinComp && (
              <p className="hint">{selectedBinComp.description}</p>
            )}
          </div>
          {selectedBinComp && (
            <div className="form-row">
              <label>Sub-Kompetensi</label>
              <select
                className="input"
                value={binSubCompetency}
                onChange={(e) => setBinSubCompetency(e.target.value)}
              >
                <option value="">Semua sub-kompetensi</option>
                {selectedBinComp.sub.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      ) : (
        <div className="form-inline">
          <div className="form-row">
            <label>Unsur Materi Matematika (Perkaban 047)</label>
            <select
              className="input"
              value={mathElement}
              onChange={(e) => setMathElement(e.target.value)}
            >
              <option value="">Semua unsur</option>
              {MATH_ELEMENTS.map((el) => (
                <option key={el.value} value={el.value}>
                  {el.label}
                </option>
              ))}
            </select>
            {selectedMathElement && (
              <p className="hint">{selectedMathElement.topics}</p>
            )}
            <p className="hint">
              Yang TIDAK diujikan di SD: aljabar, peluang, lingkaran,
              tabung/kerucut, diagram lingkaran/garis, mean/median/modus.
            </p>
          </div>
          <div className="form-row">
            <label>Level Kognitif</label>
            <select
              className="input"
              value={mathLevel}
              onChange={(e) => setMathLevel(e.target.value)}
            >
              <option value="">Semua level</option>
              {MATH_LEVELS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
            <p className="hint">
              Acuan desain (bukan resmi BSKAP): {MATH_LEVEL_DEFAULT}
              <br />
              {MATH_ELEMENT_DEFAULT}
            </p>
          </div>
        </div>
      )}
      <div className="form-row">
        <label>Unggah Bahan Soal (PDF / Word .docx, maks. 4 MB)</label>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="input"
            disabled={uploadBusy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadMaterial(f);
              e.target.value = "";
            }}
          />
          {uploadBusy && <span className="hint">Membaca file bahan…</span>}
        </div>
        <p className="hint">
          Sistem membaca teks dari file dan mendeteksi gambar di dalamnya. Teks
          bahan masuk ke kolom Materi di atas; gambar bisa dilampirkan ke draf
          soal sebelum disimpan. Atau ketik materi sendiri tanpa mengunggah file.
        </p>
        {materialFileName && (
          <p className="hint">
            {materialSaved ? "✓ Bahan tersimpan: " : "Bahan: "}
            <strong>{materialFileName}</strong> — {material.length} karakter
            {materialTruncated ? " (dipotong ke batas prompt)" : ""}
            {materialImages.length > 0 ? ` — ${materialImages.length} gambar terdeteksi` : " — tanpa gambar"}.
          </p>
        )}
        {savedMaterialsNote && <p className="hint">{savedMaterialsNote}</p>}
        {savedMaterials.length > 0 && (
          <div className="mt">
            <p className="hint" style={{ marginBottom: 4 }}>Bahan yang sudah tersimpan — klik untuk dipakai lagi:</p>
            {savedMaterials.map((m) => (
              <div key={m.id} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13 }}>
                  {m.fileName} — {m.charCount} karakter{m.images.length > 0 ? `, ${m.images.length} gambar` : ""}
                </span>
                <button type="button" className="btn btn-sm" disabled={uploadBusy || busy} onClick={() => void useSavedMaterial(m)}>
                  Pakai bahan ini
                </button>
              </div>
            ))}
          </div>
        )}
        {materialImages.length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
            {materialImages.map((img, i) => (
              <figure key={i} style={{ margin: 0, textAlign: "center" }}>
                <img src={img.dataUrl} alt={img.name} style={{ maxWidth: 120, maxHeight: 90, borderRadius: 6, border: "1px solid var(--border)" }} />
                <figcaption className="hint" style={{ fontSize: 11 }}>{img.name}</figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
      <div className="form-row">
        <label>Tingkat Kesulitan</label>
        <select
          className="input"
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value as Difficulty)}
        >
          {DIFFICULTIES.map((d) => (
            <option key={d} value={d}>
              {d === "mudah" ? "Mudah" : d === "sedang" ? "Sedang" : "Sulit"}
            </option>
          ))}
        </select>
      </div>
      <div className="form-row">
        <label>Jumlah Soal per Jenis (total maks. 40)</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {COUNT_FIELDS.map((f) => (
            <label
              key={f.key}
              style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}
            >
              {f.label}
              <input
                type="number"
                min={0}
                max={20}
                className="input"
                style={{ width: 64 }}
                value={counts[f.key]}
                onChange={(e) =>
                  setCounts({
                    ...counts,
                    [f.key]: Math.max(0, Math.min(20, Math.floor(Number(e.target.value) || 0))),
                  })
                }
              />
            </label>
          ))}
        </div>
        <p className="hint">
          {PRACTICE_SET_NOTE} Durasi ujian TKA: {TKA_DURATION_MINUTES} menit
          per mapel.
        </p>
      </div>
      <div className="btn-row">
        <button
          className="btn"
          type="button"
          disabled={busy || configured !== true}
          onClick={applyTkaPreset}
          title="Atur jumlah soal menjadi 30 soal (acuan latihan resmi Pusmendik) dan durasi 75 menit"
        >
          📋 Paket TKA 30 Soal (75 menit)
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={
            busy || configured !== true || !subject.trim() || !material.trim() ||
            !effectiveRombel || total === 0 || total > 40
          }
          onClick={() => generate(false)}
          title="Bahan harus tersimpan dulu (upload PDF/Word) atau materi diketik manual, baru soal diekstrak dari bahan itu"
        >
          {busy && !drafts ? "AI sedang mengekstrak soal…" : drafts ? "Ekstrak Ulang" : "Ekstrak Soal"}
        </button>
        {!material.trim() && (
          <p className="hint" style={{ marginTop: 6 }}>
            Unggah bahan PDF/Word dulu — bahan akan tersimpan — atau ketik materi di atas, lalu klik Ekstrak Soal.
          </p>
        )}
        <span className="hint">Total: {total} soal</span>
      </div>

      {drafts && drafts.length > 0 && (
        <div className="mt">
          <h3>Draf Soal — Tinjau &amp; Ubah Sebelum Disimpan</h3>
          {requestedCounts && (
            <p className="hint">
              Berhasil dibuat: <strong>{drafts.length}</strong> dari{" "}
              <strong>
                {COUNT_FIELDS.reduce((s, f) => s + (requestedCounts[f.key] || 0), 0)}
              </strong>{" "}
              soal yang diminta
              {missingTotal > 0
                ? ` — masih kurang ${missingTotal} soal (${missingLabel}).`
                : " — lengkap, jumlah sudah sesuai."}
            </p>
          )}
          {missingTotal > 0 && (
            <div className="btn-row" style={{ marginBottom: 8 }}>
              <button
                className="btn btn-primary"
                type="button"
                disabled={busy || configured !== true}
                onClick={() => generate(true)}
                title="Hanya membuat soal yang masih kurang, tanpa mengulang soal yang sudah ada"
              >
                ⏩ Lanjutkan Sisa ({missingLabel})
              </button>
              {quotaExhausted && (
                <span className="hint">
                  Kuota gratis Gemini habis — tunggu beberapa saat sampai kuota
                  pulih, baru klik Lanjutkan Sisa. Kuota tidak bisa dipulihkan
                  dari kode; bila sering habis, pakai kunci API lain.
                </span>
              )}
            </div>
          )}
          {rejected > 0 && (
            <p className="hint">
              {rejected} draf dari AI ditolak karena tidak valid dan tidak ditampilkan.
            </p>
          )}
          {warnings.length > 0 && (
            <p className="hint">
              Sebagian soal belum berhasil dibuat — coba lagi untuk jenis itu:
              {warnings.map((w, i) => (
                <span key={i}>
                  <br />
                  {w}
                </span>
              ))}
            </p>
          )}
          {drafts.map((d, di) => (
            <DraftEditor
              key={di}
              index={di}
              draft={d}
              materialImages={materialImages}
              onChange={(next) => updateDraft(di, next)}
              onRemove={() =>
                setDrafts((prev) => (prev ? prev.filter((_, x) => x !== di) : prev))
              }
            />
          ))}
          <div className="btn-row mt">
          </div>
          <div className="form-inline mt">
            <div className="form-row">
              <label>Simpan Ke</label>
              <select
                className="input"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="new">Paket baru…</option>
                {editablePackages.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            {target === "new" && (
              <div className="form-row">
                <label>Judul Paket Baru</label>
                <input
                  className="input"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="cth. Matematika — Pecahan (AI)"
                />
              </div>
            )}
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy || drafts.length === 0 || (target === "new" && !newTitle.trim())}
              onClick={saveDrafts}
            >
              Simpan {drafts.length} Soal
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function DraftEditor({
  index,
  draft,
  materialImages,
  onChange,
  onRemove,
}: {
  index: number;
  draft: DraftQuestion;
  materialImages?: { name: string; dataUrl: string; page?: number }[];
  onChange: (d: DraftQuestion) => void;
  onRemove: () => void;
}) {
  const letters = ["A", "B", "C", "D", "E", "F"];
  return (
    <div
      style={{
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: 12,
        marginBottom: 10,
      }}
    >
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="badge badge-blue">{typeLabel(draft.type)}</span>
        <span className="muted">Draf {index + 1}</span>
        <label style={{ fontSize: 13 }}>
          Bobot{" "}
          <input
            type="number"
            min={0.5}
            step={0.5}
            className="input"
            style={{ width: 64 }}
            value={draft.weight}
            onChange={(e) => onChange({ ...draft, weight: Number(e.target.value) || 1 })}
          />
        </label>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          style={{ marginLeft: "auto" }}
          onClick={onRemove}
        >
          Buang
        </button>
      </div>
      {draft.image_url && draft.image_position === "above" && (
        <QuestionImage src={draft.image_url} caption={draft.image_caption} maxHeight={200} />
      )}
      <textarea
        className="textarea mt"
        rows={2}
        value={draft.question_text}
        onChange={(e) => onChange({ ...draft, question_text: e.target.value })}
      />
      <div className="hint" style={{ margin: "4px 0" }}>
        Pratinjau (pecahan tampil dengan garis per asli):{" "}
        <MathText text={draft.question_text} />
      </div>
      <div className="form-row mt">
        <label>Pembahasan (1-2 kalimat, level SD)</label>
        <textarea
          className="textarea"
          rows={2}
          value={draft.explanation ?? ""}
          onChange={(e) => onChange({ ...draft, explanation: e.target.value })}
          placeholder="cth. Samakan penyebut menjadi 4, lalu jumlahkan pembilangnya."
        />
        <div className="hint" style={{ margin: "4px 0" }}>
          Jelaskan mengapa kunci jawaban itu benar — tampil di akun sekolah
          bersama kunci jawaban.
          {(draft.explanation ?? "").trim() && (
            <>
              {" "}Pratinjau: <MathText text={draft.explanation ?? ""} />
            </>
          )}
        </div>
      </div>
      {(draft.type === "pilihan_ganda" || draft.type === "pilihan_ganda_kompleks") && (
        <div className="mt">
          {draft.options.map((opt, oi) => {
            const isKey =
              draft.type === "pilihan_ganda_kompleks"
                ? (draft.correct_indexes ?? []).includes(oi)
                : draft.correct_index === oi;
            return (
              <div
                key={oi}
                style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}
              >
                <button
                  type="button"
                  className={`btn btn-sm ${isKey ? "btn-primary" : ""}`}
                  title="Tandai sebagai kunci jawaban"
                  onClick={() => {
                    if (draft.type === "pilihan_ganda_kompleks") {
                      const cur = draft.correct_indexes ?? [];
                      onChange({
                        ...draft,
                        correct_indexes: isKey
                          ? cur.filter((x) => x !== oi)
                          : [...cur, oi].sort((a, b) => a - b),
                      });
                    } else {
                      onChange({ ...draft, correct_index: oi });
                    }
                  }}
                >
                  {letters[oi]}
                  {isKey ? " ✓" : ""}
                </button>
                <input
                  className="input"
                  value={opt}
                  onChange={(e) => {
                    const next = [...draft.options];
                    next[oi] = e.target.value;
                    onChange({ ...draft, options: next });
                  }}
                />
              </div>
            );
          })}
          <p className="hint">Klik huruf untuk mengubah kunci jawaban.</p>
        </div>
      )}
      {draft.type === "pgk_kategori" && (
        <div className="mt">
          <div className="form-row">
            <label>Pasangan Kategori</label>
            <select
              className="input"
              value={draft.category_pair ?? "benar_salah"}
              onChange={(e) =>
                onChange({ ...draft, category_pair: e.target.value as CategoryPair })
              }
            >
              {(Object.keys(CATEGORY_PAIRS) as CategoryPair[]).map((p) => (
                <option key={p} value={p}>
                  {CATEGORY_PAIRS[p][0]} / {CATEGORY_PAIRS[p][1]}
                </option>
              ))}
            </select>
          </div>
          {draft.options.map((stmt, si) => {
            const [first, second] = categoryLabels(draft.category_pair);
            const val = (draft.correct_values ?? [])[si] ?? true;
            return (
              <div key={si} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
                <span style={{ width: 24 }}>{si + 1}.</span>
                <input
                  className="input"
                  value={stmt}
                  onChange={(e) => {
                    const next = [...draft.options];
                    next[si] = e.target.value;
                    onChange({ ...draft, options: next });
                  }}
                />
                <div className="btn-row" style={{ flexShrink: 0 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${val ? "btn-primary" : ""}`}
                    onClick={() => {
                      const next = [...(draft.correct_values ?? [])];
                      next[si] = true;
                      onChange({ ...draft, correct_values: next });
                    }}
                  >
                    {first}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${!val ? "btn-primary" : ""}`}
                    onClick={() => {
                      const next = [...(draft.correct_values ?? [])];
                      next[si] = false;
                      onChange({ ...draft, correct_values: next });
                    }}
                  >
                    {second}
                  </button>
                </div>
              </div>
            );
          })}
          <p className="hint">
            Tiap pernyataan dinilai sendiri (kredit sebagian). Klik label
            untuk mengubah kunci pernyataan itu.
          </p>
        </div>
      )}
      <div className="form-row mt">
        <label>Gambar Soal (opsional)</label>
        {materialImages && materialImages.length > 0 && (
          <select
            className="input"
            value={draft.image_url && materialImages.some((m) => m.dataUrl === draft.image_url) ? draft.image_url : ""}
            onChange={(e) => onChange({ ...draft, image_url: e.target.value || undefined })}
            style={{ marginBottom: 6 }}
          >
            <option value="">Pilih gambar dari bahan…</option>
            {materialImages.map((m, mi) => (
              <option key={mi} value={m.dataUrl}>{m.name}</option>
            ))}
          </select>
        )}
        <input className="input" value={draft.image_url ?? ""} onChange={(e) => onChange({ ...draft, image_url: e.target.value || undefined })} placeholder="atau tempel URL gambar https://…" />
        {draft.image_url && draft.image_position !== "above" && (
          <QuestionImage src={draft.image_url} caption={draft.image_caption} maxHeight={200} />
        )}
        <div className="form-row" style={{ marginTop: 6 }}>
          <label>Tata Letak Gambar</label>
          <select
            className="input"
            value={draft.image_position === "above" ? "above" : "below"}
            onChange={(e) => onChange({ ...draft, image_position: e.target.value as ImagePosition })}
          >
            {IMAGE_POSITIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row" style={{ marginTop: 6 }}>
          <label>Keterangan Gambar (opsional)</label>
          <input className="input" value={draft.image_caption ?? ""} onChange={(e) => onChange({ ...draft, image_caption: e.target.value || undefined })} placeholder="cth. Gambar 1: Segitiga ABC" />
        </div>
      </div>
    </div>
  );
}
