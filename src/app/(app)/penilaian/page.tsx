"use client";

import { useEffect, useState } from "react";
import { api, formatDateTime, formatScore } from "@/lib/client";
import { MathText } from "@/lib/math-text-view";
import { QuestionImage } from "@/components/QuestionImage";
import { rankLegerRows } from "@/lib/leger";

interface ResultRow {
  id: number;
  student_name: string;
  nis: string;
  rombel: string;
  school_id: number | null;
  school_name: string | null;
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
  explanation?: string;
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
  const [schools, setSchools] = useState<{ id: number; name: string }[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [pkgId, setPkgId] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [legerFormat, setLegerFormat] = useState<"xlsx" | "pdf">("xlsx");
  const [analysis, setAnalysis] = useState<{
    totalAttempts: number;
    items: AnalysisItem[];
  } | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  async function load(pkg?: string, school?: string) {
    try {
      const q = new URLSearchParams();
      if (pkg) q.set("packageId", pkg);
      if (school) q.set("schoolId", school);
      const qs = q.toString() ? `?${q.toString()}` : "";
      const d = await api<{
        results: ResultRow[];
        packages: { id: number; title: string }[];
        analysis: { totalAttempts: number; items: AnalysisItem[] } | null;
      }>(`/api/results${qs}`);
      setResults(d.results);
      setPackages(d.packages);
      setAnalysis(d.analysis);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat penilaian.");
    }
  }

  useEffect(() => {
    load();
    api<{ schools: { id: number; name: string }[] }>("/api/schools")
      .then((d) => setSchools(d.schools ?? []))
      .catch(() => undefined);
    api<{ user: { role: string } }>("/api/me")
      .then((d) => setIsAdmin(d.user.role === "admin"))
      .catch(() => undefined);
  }, []);

  function pickPackage(id: string) {
    setPkgId(id);
    setAnalysis(null);
    load(id || undefined, schoolId || undefined);
  }

  function pickSchool(id: string) {
    setSchoolId(id);
    load(pkgId || undefined, id || undefined);
  }

  /** Peringkat di layar memakai aturan yang sama dengan leger Excel:
   *  Nilai tertinggi dulu, seri diputus durasi mengerjakan tercepat. */
  const ranked = rankLegerRows(
    results.map((r) => ({
      id: r.id,
      student_name: r.student_name,
      nis: r.nis,
      school_name: "",
      schedule_title: r.schedule_title,
      package_title: r.package_title,
      score: r.score,
      started_at: r.started_at,
      finished_at: r.finished_at,
    }))
  );
  const rankById = new Map(ranked.map((r) => [r.id, r.rank] as const));

  function downloadLeger() {
    if (!pkgId) {
      setErr("Pilih nama paket soal dulu — leger dibuat per paket soal, supaya Matematika dan Bahasa Indonesia tidak tercampur.");
      return;
    }
    if (isAdmin && !schoolId) {
      setErr("Pilih nama sekolah dulu — leger dibuat per sekolah, supaya hasil antar-sekolah tidak tercampur.");
      return;
    }
    setErr("");
    const q = new URLSearchParams({ packageId: pkgId, format: legerFormat });
    if (schoolId) q.set("schoolId", schoolId);
    window.open(`/api/results/leger?${q.toString()}`, "_blank");
  }

  return (
    <div>
      <h2>Penilaian, Analisis &amp; Leger</h2>
      <p className="page-sub">
        Nilai dihitung otomatis dari bobot soal saat siswa mengirim jawaban.
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="card">
        <h3>Hasil Ujian</h3>
        <p className="hint">
          Leger diunduh per paket soal dan per sekolah — Matematika dan Bahasa
          Indonesia tidak dicampur. Pilih paket soal dan format unduhannya
          (Excel atau PDF, kertas F4), baru unduh legernya.
        </p>
        <div className="form-row">
          <label>Filter Nama Paket Soal</label>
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
        {isAdmin && (
          <div className="form-row">
            <label>Filter Nama Sekolah</label>
            <select
              className="select"
              value={schoolId}
              onChange={(e) => pickSchool(e.target.value)}
            >
              <option value="">— Pilih sekolah —</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="none">Tanpa sekolah (data lama)</option>
            </select>
          </div>
        )}
        {!isAdmin && (
          <p className="hint">Leger sekolah Anda sendiri.</p>
        )}
        <div className="form-row">
          <label>Format Unduhan</label>
          <select
            className="select"
            value={legerFormat}
            onChange={(e) => setLegerFormat(e.target.value as "xlsx" | "pdf")}
          >
            <option value="xlsx">Excel (.xlsx)</option>
            <option value="pdf">PDF</option>
          </select>
        </div>
        <button
          className="btn btn-primary mb"
          onClick={downloadLeger}
          disabled={!pkgId || (isAdmin && !schoolId)}
        >
          Unduh Leger
        </button>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama</th>
                <th>NIS</th>
                <th>Nama Sekolah</th>
                <th>Rombel</th>
                <th>Ujian</th>
                <th>Nilai</th>
                <th>Peringkat</th>
                <th>Selesai</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.id}>
                  <td>{r.student_name}</td>
                  <td>{r.nis}</td>
                  <td>{r.school_name ?? "—"}</td>
                  <td>{r.rombel}</td>
                  <td>{r.schedule_title}</td>
                  <td>
                    <strong>{formatScore(r.score)}</strong>
                  </td>
                  <td>{rankById.get(r.id) ?? "—"}</td>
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
              <table className="analysis-table">
                <colgroup>
                  <col className="col-soal" />
                  <col className="col-kunci" />
                  <col className="col-pembahasan" />
                  <col className="col-angka" />
                  <col className="col-angka" />
                  <col className="col-angka" />
                </colgroup>
                <thead>
                  <tr>
                    <th>Soal</th>
                    <th>Kunci</th>
                    <th>Pembahasan</th>
                    <th className="col-angka">Dijawab</th>
                    <th className="col-angka">Benar</th>
                    <th className="col-angka">% Benar</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.items.map((it, i) => (
                    <tr key={it.id}>
                      <td className="wrap">
                        {it.image_url && it.image_position === "above" && (
                          <QuestionImage src={it.image_url} caption={it.image_caption} maxHeight={140} />
                        )}
                        {i + 1}. <MathText text={it.question_text} />
                        {it.image_url && it.image_position !== "above" && (
                          <QuestionImage src={it.image_url} caption={it.image_caption} maxHeight={140} />
                        )}
                      </td>
                      <td className="wrap"><MathText text={keyText(it)} /></td>
                      <td className="wrap">
                        {it.explanation?.trim() ? (
                          <MathText text={it.explanation} />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="col-angka">{it.answered}</td>
                      <td className="col-angka">{it.correct}</td>
                      <td className="col-angka">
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
