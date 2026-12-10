"use client";

import { useEffect, useState } from "react";
import { api, formatDateTime, formatScore } from "@/lib/client";
import { MathText } from "@/lib/math-text-view";
import { QuestionImage } from "@/components/QuestionImage";

interface ResultRow {
  id: number;
  student_name: string;
  nis: string;
  rombel: string;
  schedule_title: string;
  package_title: string;
  package_id: number;
  score: number | null;
  started_at: string;
  finished_at: string | null;
}

interface AnalysisItem {
  id: number;
  type: string;
  question_text: string;
  options: string[];
  correct_index: number;
  answer: Record<string, unknown> | null;
  weight: number;
  image_url?: string | null;
  image_caption?: string | null;
  image_position?: string;
  answered: number;
  correct: number;
  percent: number | null;
}

function keyText(it: AnalysisItem): string {
  switch (it.type) {
    case "pilihan_ganda_kompleks": {
      const cis = Array.isArray(it.answer?.correct_indexes)
        ? (it.answer.correct_indexes as unknown[]).map((x) => Number(x))
        : [it.correct_index];
      return cis
        .map((i) => `${String.fromCharCode(65 + i)}. ${it.options[i] ?? ""}`)
        .join(" + ");
    }
    case "pgk_kategori": {
      const pair = it.answer?.category_pair as string | undefined;
      const labels =
        pair === "sesuai_tidak"
          ? ["Sesuai", "Tidak Sesuai"]
          : pair === "mendukung_tidak"
            ? ["Mendukung", "Tidak Mendukung"]
            : pair === "setuju_tidak"
              ? ["Setuju", "Tidak Setuju"]
              : ["Benar", "Salah"];
      const values = Array.isArray(it.answer?.correct_values)
        ? (it.answer.correct_values as unknown[]).map((x) => x === true)
        : [];
      return it.options
        .map((s, i) => `${i + 1}. ${s} — ${values[i] ? labels[0] : labels[1]}`)
        .join("; ");
    }
    case "benar_salah":
      return it.answer?.value === false ? "Salah" : "Benar";
    case "menjodohkan":
      return "Soal lama (menjodohkan) — bukan bentuk TKA, tidak dinilai.";
    default:
      return `${String.fromCharCode(65 + it.correct_index)}. ${it.options[it.correct_index] ?? ""}`;
  }
}

export default function PenilaianPage() {
  const [results, setResults] = useState<ResultRow[]>([]);
  const [packages, setPackages] = useState<{ id: number; title: string }[]>([]);
  const [pkgId, setPkgId] = useState("");
  const [analysis, setAnalysis] = useState<{
    totalAttempts: number;
    items: AnalysisItem[];
  } | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  async function load(pkg?: string) {
    try {
      const q = pkg ? `?packageId=${pkg}` : "";
      const d = await api<{
        results: ResultRow[];
        packages: { id: number; title: string }[];
        analysis: { totalAttempts: number; items: AnalysisItem[] } | null;
      }>(`/api/results${q}`);
      setResults(d.results);
      setPackages(d.packages);
      setAnalysis(d.analysis);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat penilaian.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  function pickPackage(id: string) {
    setPkgId(id);
    setAnalysis(null);
    if (id) load(id);
  }

  function downloadCsv() {
    window.open("/api/results/csv", "_blank");
  }

  return (
    <div>
      <h2>6. Penilaian, Analisis &amp; Leger</h2>
      <p className="page-sub">
        Nilai dihitung otomatis dari bobot soal saat siswa mengirim jawaban.
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="card">
        <h3>Hasil Ujian</h3>
        <button className="btn mb" onClick={downloadCsv}>
          Unduh Leger (CSV)
        </button>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama</th>
                <th>NIS</th>
                <th>Rombel</th>
                <th>Ujian</th>
                <th>Nilai</th>
                <th>Selesai</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.id}>
                  <td>{r.student_name}</td>
                  <td>{r.nis}</td>
                  <td>{r.rombel}</td>
                  <td>{r.schedule_title}</td>
                  <td>
                    <strong>{formatScore(r.score)}</strong>
                  </td>
                  <td>{formatDateTime(r.finished_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {results.length === 0 && (
          <p className="muted mt">Belum ada hasil ujian yang masuk.</p>
        )}
      </div>

      <div className="card">
        <h3>Analisis Butir Soal</h3>
        <div className="form-row">
          <label>Pilih Paket Soal</label>
          <select
            className="select"
            value={pkgId}
            onChange={(e) => pickPackage(e.target.value)}
          >
            <option value="">— Pilih paket —</option>
            {packages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
        {analysis && (
          <div>
            <p className="muted">
              Berdasarkan {analysis.totalAttempts} jawaban yang masuk.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Soal</th>
                    <th>Kunci</th>
                    <th>Dijawab</th>
                    <th>Benar</th>
                    <th>% Benar</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.items.map((it, i) => (
                    <tr key={it.id}>
                      <td className="wrap">
                        {it.image_url && it.image_position === "above" && (
                          <QuestionImage src={it.image_url} caption={it.image_caption} maxHeight={180} />
                        )}
                        {i + 1}. <MathText text={it.question_text} />
                        {it.image_url && it.image_position !== "above" && (
                          <QuestionImage src={it.image_url} caption={it.image_caption} maxHeight={180} />
                        )}
                      </td>
                      <td>{keyText(it)}</td>
                      <td>{it.answered}</td>
                      <td>{it.correct}</td>
                      <td>
                        {it.percent === null ? (
                          "—"
                        ) : (
                          <span
                            className={`badge ${
                              it.percent >= 70
                                ? "badge-green"
                                : it.percent >= 40
                                  ? "badge-amber"
                                  : "badge-red"
                            }`}
                          >
                            {it.percent}%
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
