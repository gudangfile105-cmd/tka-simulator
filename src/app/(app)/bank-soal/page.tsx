"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import {
  DIFFICULTIES,
  QUESTION_TYPES,
  rowToDraft,
  typeLabel,
  validateDraft,
  type Difficulty,
  type DraftQuestion,
  type QuestionType,
} from "@/lib/question-types";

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
  type: string;
  answer: Record<string, unknown> | null;
}

const EMPTY_OPTIONS = ["", "", "", ""];

const COUNT_FIELDS: { key: QuestionType; label: string }[] = [
  { key: "pilihan_ganda", label: "Pilihan Ganda" },
  { key: "pilihan_ganda_kompleks", label: "Pilihan Ganda Kompleks" },
  { key: "benar_salah", label: "Benar / Salah" },
  { key: "menjodohkan", label: "Menjodohkan" },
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
  const [qCorrectValue, setQCorrectValue] = useState(true);
  const [qRight, setQRight] = useState<string[]>(["", "", ""]);
  const [qPairs, setQPairs] = useState<number[]>([0, 1, 2]);
  const [qImageCaption, setQImageCaption] = useState("");
  const [qWeight, setQWeight] = useState(1);
  const [qImage, setQImage] = useState("");
  const [editQId, setEditQId] = useState<number | null>(null);
  const [editQNum, setEditQNum] = useState<number | null>(null);

  async function loadPackages() {
    try {
      const d = await api<{ packages: PackageItem[] }>("/api/packages");
      setPackages(d.packages);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat paket.");
    }
  }

  async function loadQuestions(pkg: PackageItem) {
    try {
      const d = await api<{ questions: Question[] }>(
        `/api/packages/${pkg.id}/questions`
      );
      setQuestions(d.questions);
      setSelected(pkg);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat soal.");
    }
  }

  useEffect(() => {
    loadPackages();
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
    setQCorrectValue(true);
    setQRight(["", "", ""]);
    setQPairs([0, 1, 2]);
    setQImageCaption("");
    setQWeight(1);
    setQImage("");
    setEditQId(null);
    setEditQNum(null);
  }

  function startEditQ(q: Question, num: number) {
    const d = rowToDraft(q);
    setEditQId(q.id);
    setEditQNum(num);
    setQType(d.type);
    setQText(d.question_text);
    const opts = [...d.options];
    while (opts.length < 4) opts.push("");
    setQOptions(opts.slice(0, 6));
    setQCorrect(d.correct_index ?? 0);
    setQCorrectMulti(d.correct_indexes ?? []);
    setQCorrectValue(d.correct_value ?? true);
    setQRight(d.right_items ? [...d.right_items] : ["", "", ""]);
    setQPairs(d.pairs ? [...d.pairs] : (d.right_items ?? []).map((_, i) => i));
    setQImageCaption(q.image_caption ?? "");
    setQWeight(Number(q.weight));
    setQImage(q.image_url ?? "");
    setErr("");
    setMsg("");
    // Formulir Ubah kini tampil langsung di bawah kartu soal yang sedang
    // diubah (bukan di bawah daftar), jadi tidak perlu menggulir.
  }

  function buildDraft(): DraftQuestion {
    const base = { question_text: qText, weight: qWeight, image_url: qImage || undefined, image_caption: qImageCaption || undefined };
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
      case "benar_salah":
        return {
          ...base,
          type: qType,
          options: ["Benar", "Salah"],
          correct_index: qCorrectValue ? 0 : 1,
          correct_value: qCorrectValue,
        };
      case "menjodohkan":
        return {
          ...base,
          type: qType,
          options: qOptions.map((o) => o.trim()).filter((o) => o),
          correct_index: null,
          right_items: qRight.map((o) => o.trim()),
          pairs: qPairs,
          image_url: qImage || undefined,
          image_caption: qImageCaption || undefined,
        };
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
    const payload = { ...v.draft, image_url: qImage, image_caption: qImageCaption };
    try {
      if (editQId) {
        await api(`/api/questions/${editQId}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        setMsg("Soal diperbarui.");
      } else {
        await api(`/api/packages/${selected.id}/questions`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setMsg("Soal ditambahkan.");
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
    switch (d.type) {
      case "pilihan_ganda":
        return `Kunci: ${String.fromCharCode(65 + (d.correct_index ?? 0))}`;
      case "pilihan_ganda_kompleks":
        return `Kunci: ${(d.correct_indexes ?? [])
          .map((i) => String.fromCharCode(65 + i))
          .join(", ")}`;
      case "benar_salah":
        return `Kunci: ${d.correct_value ? "Benar" : "Salah"}`;
      case "menjodohkan": {
        const right = d.right_items ?? [];
        const pairs = d.pairs ?? [];
        return `Kunci: ${d.options.map((l, i) => `${l} - ${right[pairs[i]] ?? "-"}`).join("; ")}`;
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
          : "Tambah Soal"}
      </h3>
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
          required
        />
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

      {qType === "benar_salah" && (
        <div className="form-row">
          <label>Pernyataan ini bernilai</label>
          <div className="btn-row">
            <button
              type="button"
              className={`btn ${qCorrectValue ? "btn-primary" : ""}`}
              onClick={() => setQCorrectValue(true)}
            >
              Benar
            </button>
            <button
              type="button"
              className={`btn ${!qCorrectValue ? "btn-primary" : ""}`}
              onClick={() => setQCorrectValue(false)}
            >
              Salah
            </button>
          </div>
        </div>
      )}

      {qType === "menjodohkan" && (
        <>
          <p className="hint">Kolom kiri: pernyataan (3-5). Kolom kanan: jawaban pasangannya. Pilih pasangan yang benar untuk tiap pernyataan.</p>
          {qOptions.slice(0, 5).map((o, idx) => (
            <div key={idx} className="form-row">
              <label>Pernyataan {idx + 1} (kiri)</label>
              <input className="input" value={o} onChange={(e) => { const next = [...qOptions]; next[idx] = e.target.value; setQOptions(next); }} />
            </div>
          ))}
          {qRight.map((o, idx) => (
            <div key={idx} className="form-row">
              <label>Jawaban {String.fromCharCode(65 + idx)} (kanan)</label>
              <input className="input" value={o} onChange={(e) => { const next = [...qRight]; next[idx] = e.target.value; setQRight(next); }} />
            </div>
          ))}
          <div className="form-row">
            <label>Jumlah pasangan</label>
            <div className="btn-row">
              {[3, 4, 5].map((n) => (
                <button type="button" key={n} className={`btn ${qRight.length === n ? "btn-primary" : ""}`} onClick={() => { const r = [...qRight]; while (r.length < n) r.push(""); setQRight(r.slice(0, n)); const pr = [...qPairs]; while (pr.length < n) pr.push(pr.length); setQPairs(pr.slice(0, n)); const o = [...qOptions]; while (o.length < n) o.push(""); setQOptions(o); }}>
                  {n} pasangan
                </button>
              ))}
            </div>
          </div>
          {qOptions.slice(0, qRight.length).map((_, idx) => (
            <div key={idx} className="form-row">
              <label>Pasangan untuk pernyataan {idx + 1}</label>
              <select className="input" value={qPairs[idx] ?? 0} onChange={(e) => { const next = [...qPairs]; next[idx] = Number(e.target.value); setQPairs(next); }}>
                {qRight.map((r, ri) => (<option key={ri} value={ri}>{String.fromCharCode(65 + ri)}. {r || "(kosong)"}</option>))}
              </select>
            </div>
          ))}
        </>
      )}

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
            placeholder="https://…"
          />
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
            <img src={qImage} alt="Pratinjau gambar soal" style={{ maxWidth: "100%", maxHeight: 220, borderRadius: 8 }} />
          </div>
        )}
      </div>
      <div className="btn-row">
        <button className="btn btn-primary" type="submit">
          {editQId ? "Simpan Perubahan" : "Tambah Soal"}
        </button>
        {editQId && (
          <button type="button" className="btn" onClick={resetQForm}>
            Batal
          </button>
        )}
      </div>
    </form>
  );

  return (
    <div>
      <h2>3. Bank Soal &amp; Multimedia</h2>
      <p className="page-sub">
        Paket soal dimiliki per akun guru. Paket guru lain tidak terlihat di sini.
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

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
              {packages.map((p) => (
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
                      {p.editable && (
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
        {packages.length === 0 && (
          <p className="muted mt">Belum ada paket soal yang terlihat untuk Anda.</p>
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
                <strong>
                  {i + 1}. {q.question_text}
                </strong>{" "}
                <span className="badge badge-blue">{typeLabel(q.type)}</span>{" "}
                <span className="badge badge-blue">Bobot {Number(q.weight)}</span>
                {beingEdited && (
                  <span className="badge" style={{ background: "#ff8a00", color: "#fff" }}>
                    Sedang diubah
                  </span>
                )}
                {q.image_url && (
                  <div className="mt" style={{ textAlign: "center" }}>
                    <img
                      src={q.image_url}
                      alt="Gambar soal"
                      style={{ maxWidth: "100%", maxHeight: 220, borderRadius: 8 }}
                    />
                    {q.image_caption && <div className="hint">{q.image_caption}</div>}
                  </div>
                )}
                {d.type === "menjodohkan" && (
                  <div className="mt" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <div><strong>Pernyataan</strong><ol style={{ margin: "4px 0" }}>{d.options.map((o, i) => (<li key={i}>{o}</li>))}</ol></div>
                    <div><strong>Pasangan</strong><ol type="A" style={{ margin: "4px 0" }}>{(d.right_items ?? []).map((o, i) => (<li key={i}>{o}</li>))}</ol></div>
                  </div>
                )}
                {d.options.length > 0 && (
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
                          {o}
                          {isKey ? " ✓ (kunci)" : ""}
                        </li>
                      );
                    })}
                  </ol>
                )}
                <p className="hint" style={{ margin: "4px 0" }}>
                  {keySummary(q)}
                </p>
                {selected.editable && (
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

          {selected.editable && !editQId && questionForm}
          {!selected.editable && (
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
  const [subject, setSubject] = useState("");
  const [rombel, setRombel] = useState("");
  const [material, setMaterial] = useState("");
  const [materialImages, setMaterialImages] = useState<{ name: string; dataUrl: string }[]>([]);
  const [materialFileName, setMaterialFileName] = useState("");
  const [materialTruncated, setMaterialTruncated] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>("sedang");
  const [counts, setCounts] = useState<Record<QuestionType, number>>({
    pilihan_ganda: 5,
    pilihan_ganda_kompleks: 0,
    benar_salah: 0,
    menjodohkan: 0,
  });
  const total = COUNT_FIELDS.reduce((s, f) => s + (counts[f.key] || 0), 0);
  const [drafts, setDrafts] = useState<DraftQuestion[] | null>(null);
  const [rejected, setRejected] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<string>("new");
  const [newTitle, setNewTitle] = useState("");

  useEffect(() => {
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

  async function uploadMaterial(file: File) {
    setErr("");
    setMsg("");
    setUploadBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch("/api/ai-generate/upload-material", { method: "POST", body: form });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Gagal membaca file bahan.");
      setMaterial(d.text);
      setMaterialImages(d.images ?? []);
      setMaterialFileName(d.fileName);
      setMaterialTruncated(Boolean(d.truncated));
      setMsg(
        `Bahan "${d.fileName}" terbaca: ${d.charCount} karakter teks` +
          (d.images?.length ? `, ${d.images.length} gambar terdeteksi.` : ", tanpa gambar.") +
          (d.truncated ? " Teks dipotong ke batas prompt." : "")
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal membaca file bahan.");
    } finally {
      setUploadBusy(false);
    }
  }

  async function generate() {
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      const d = await api<{
        drafts: DraftQuestion[];
        rejected: number;
        rejectedErrors: string[];
        warnings?: string[];
      }>("/api/ai-generate", {
        method: "POST",
        body: JSON.stringify({
          subject: subject.trim(),
          material: material.trim(),
          rombel: effectiveRombel,
          counts,
          difficulty,
          imageCount: materialImages.length,
        }),
      });
      // Gambar dari bahan: bila ada draf yang menyebut "gambar" di teks
      // soalnya, lampirkan otomatis gambar pertama dari bahan — guru
      // tetap bisa mengganti / menghapusnya di editor draf.
      const withImages = d.drafts.map((dr) => {
        if (
          materialImages.length > 0 &&
          !dr.image_url &&
          /gambar/i.test(dr.question_text ?? "")
        ) {
          return { ...dr, image_url: materialImages[0].dataUrl };
        }
        return dr;
      });
      setDrafts(withImages);
      setRejected(d.rejected);
      setWarnings(d.warnings ?? []);
      if (d.drafts.length === 0) {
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
      const d = await api<{ packageId: number; saved: number }>("/api/ai-generate/save", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMsg(`${d.saved} soal hasil AI tersimpan ke paket.`);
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
      <h3>✨ Buat Soal dengan AI</h3>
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
          <label>Mata Pelajaran</label>
          <input
            className="input"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="cth. Matematika"
          />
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
          onChange={(e) => setMaterial(e.target.value)}
          placeholder="cth. Pecahan sederhana: mengenal 1/2, 1/3, 1/4 dan pecahan senilai."
        />
      </div>
      <div className="form-row">
        <label>Unggah Bahan Soal (PDF / Word .docx, maks. 10 MB)</label>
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
            Bahan: <strong>{materialFileName}</strong> — {material.length} karakter
            {materialTruncated ? " (dipotong ke batas prompt)" : ""}
            {materialImages.length > 0 ? ` — ${materialImages.length} gambar terdeteksi` : " — tanpa gambar"}.
          </p>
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
      </div>
      <div className="btn-row">
        <button
          className="btn btn-primary"
          type="button"
          disabled={
            busy || configured !== true || !subject.trim() || !material.trim() ||
            !effectiveRombel || total === 0 || total > 40
          }
          onClick={generate}
        >
          {busy && !drafts ? "AI sedang menyusun soal…" : drafts ? "Buat Ulang" : "Buat Soal"}
        </button>
        <span className="hint">Total: {total} soal</span>
      </div>

      {drafts && drafts.length > 0 && (
        <div className="mt">
          <h3>Draf Soal — Tinjau &amp; Ubah Sebelum Disimpan</h3>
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
  materialImages?: { name: string; dataUrl: string }[];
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
      <textarea
        className="textarea mt"
        rows={2}
        value={draft.question_text}
        onChange={(e) => onChange({ ...draft, question_text: e.target.value })}
      />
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
      {draft.type === "benar_salah" && (
        <div className="btn-row mt">
          <button
            type="button"
            className={`btn ${draft.correct_value ? "btn-primary" : ""}`}
            onClick={() => onChange({ ...draft, correct_value: true, correct_index: 0 })}
          >
            Kunci: Benar
          </button>
          <button
            type="button"
            className={`btn ${draft.correct_value === false ? "btn-primary" : ""}`}
            onClick={() => onChange({ ...draft, correct_value: false, correct_index: 1 })}
          >
            Kunci: Salah
          </button>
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
        {draft.image_url && (
          <div style={{ textAlign: "center", marginTop: 6 }}>
            <img src={draft.image_url} alt="Gambar soal" style={{ maxWidth: "100%", maxHeight: 200, borderRadius: 8 }} />
          </div>
        )}
        <div className="form-row" style={{ marginTop: 6 }}>
          <label>Keterangan Gambar (opsional)</label>
          <input className="input" value={draft.image_caption ?? ""} onChange={(e) => onChange({ ...draft, image_caption: e.target.value || undefined })} placeholder="cth. Gambar 1: Segitiga ABC" />
        </div>
      </div>
      {draft.type === "menjodohkan" && (
        <div className="mt">
          <p className="hint">Kiri: pernyataan. Kanan: jawaban pasangan. Pilih pasangan yang benar untuk tiap pernyataan.</p>
          {draft.options.map((opt, oi) => (
            <div key={oi} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <span style={{ width: 24 }}>{oi + 1}.</span>
              <input className="input" value={opt} onChange={(e) => { const next = [...draft.options]; next[oi] = e.target.value; onChange({ ...draft, options: next }); }} />
              <select className="input" style={{ width: 180 }} value={(draft.pairs ?? [])[oi] ?? 0} onChange={(e) => { const next = [...(draft.pairs ?? [])]; next[oi] = Number(e.target.value); onChange({ ...draft, pairs: next }); }}>
                {(draft.right_items ?? []).map((r, ri) => (<option key={ri} value={ri}>{String.fromCharCode(65 + ri)}. {r}</option>))}
              </select>
            </div>
          ))}
          {(draft.right_items ?? []).map((r, ri) => (
            <div key={ri} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <span style={{ width: 24 }}>{String.fromCharCode(65 + ri)}.</span>
              <input className="input" value={r} onChange={(e) => { const next = [...(draft.right_items ?? [])]; next[ri] = e.target.value; onChange({ ...draft, right_items: next }); }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
