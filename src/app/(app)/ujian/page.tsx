"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { displayRombel } from "@/lib/student-identity";

interface ExamQuestion {
  id: number;
  type: string;
  question_text: string;
  options: string[];
  weight: number;
  image_url: string | null;
  image_caption?: string | null;
  right_items?: string[];
}

// Urutan kanan diacak secara deterministik per soal (seed = id soal),
// supaya pasangan tidak bisa ditebak dari urutan aslinya.
function shuffledRight(q: ExamQuestion): { display: number[] } {
  const n = (q.right_items ?? []).length;
  const idx = Array.from({ length: n }, (_, i) => i);
  let seed = q.id * 2654435761;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return { display: idx };
}

type ExamAnswer = number | number[] | string;

interface ExamState {
  attemptId: number;
  scheduleTitle: string;
  packageTitle: string;
  endsAt: string;
  questions: ExamQuestion[];
  answers: Record<string, ExamAnswer>;
  doubt: number[];
}

interface MySchedule {
  id: number;
  title: string;
  package_title: string;
  rombel: string;
  token: string;
  duration_minutes: number;
  status: string;
  attempt_status?: string | null;
  attempt_score?: number | null;
}

function fmtRemaining(ms: number): string {
  if (ms <= 0) return "00:00:00";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

export default function UjianPage() {
  const [me, setMe] = useState<{ name: string; rombel?: string | null } | null>(null);
  const [schedules, setSchedules] = useState<MySchedule[]>([]);
  const [token, setToken] = useState("");
  const [exam, setExam] = useState<ExamState | null>(null);
  const [current, setCurrent] = useState(0);
  const [remaining, setRemaining] = useState("");
  const [result, setResult] = useState<{
    score: number;
    correct: number;
    total: number;
    manual?: number;
  } | null>(null);
  const [alreadyFinished, setAlreadyFinished] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastViolation = useRef(0);
  const finishing = useRef(false);
  // Simpanan terakhir yang belum sempat terkirim (debounce 600 md).
  const pendingSave = useRef<{
    attemptId: number;
    answers: Record<string, ExamAnswer>;
    doubt: number[];
  } | null>(null);

  // Kirim simpanan yang tertunda sekarang juga (dipakai sebelum selesai ujian,
  // supaya jawaban terakhir tidak hilang bila tombol Kirim ditekan <600 md
  // setelah menjawab, atau saat jaringan sempat putus).
  const flushSave = useCallback(async () => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const p = pendingSave.current;
    pendingSave.current = null;
    if (!p) return;
    await api("/api/exam/answer", {
      method: "POST",
      body: JSON.stringify(p),
    });
  }, []);

  useEffect(() => {
    api<{ user: { name: string; role: string; rombel?: string | null } }>("/api/me")
      .then((d) => setMe(d.user))
      .catch(() => undefined);
    api<{ schedules: MySchedule[] }>("/api/schedules")
      .then((d) => setSchedules(d.schedules))
      .catch(() => undefined);
  }, []);

  const saveAnswers = useCallback(
    (attemptId: number, answers: Record<string, ExamAnswer>, doubt: number[]) => {
      pendingSave.current = { attemptId, answers, doubt };
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        void flushSave().catch(() => undefined);
      }, 600);
    },
    [flushSave]
  );

  const finishExam = useCallback(async () => {
    if (!exam || finishing.current) return;
    finishing.current = true;
    setBusy(true);
    try {
      // Pastikan jawaban terakhir sudah tersimpan di server SEBELUM dinilai —
      // kalau tidak, nilai dihitung dari jawaban lama.
      await flushSave();
      const d = await api<{
        score?: number;
        correct?: number;
        total?: number;
        manual?: number;
        alreadyFinished?: boolean;
      }>("/api/exam/finish", {
        method: "POST",
        body: JSON.stringify({ attemptId: exam.attemptId }),
      });
      if (d.alreadyFinished) {
        // Sudah dinilai sebelumnya (mis. guru menutup paksa dari
        // monitoring saat siswa masih di halaman ujian) — tampilkan
        // layar "sudah selesai" dengan nilai yang tersimpan.
        setAlreadyFinished(d.score ?? null);
        setExam(null);
        return;
      }
      setResult({ score: d.score ?? 0, correct: d.correct ?? 0, total: d.total ?? 0, manual: d.manual });
      setExam(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal mengirim jawaban.");
      finishing.current = false;
    } finally {
      setBusy(false);
    }
  }, [exam, flushSave]);

  // Timer hitung mundur + kirim otomatis saat waktu habis.
  useEffect(() => {
    if (!exam) return;
    const tick = () => {
      const ms = new Date(exam.endsAt).getTime() - Date.now();
      setRemaining(fmtRemaining(ms));
      if (ms <= 0) void finishExam();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [exam, finishExam]);

  // Deteksi pindah tab — tercatat sebagai pelanggaran untuk pengawas.
  useEffect(() => {
    if (!exam) return;
    const onVis = () => {
      if (document.hidden) {
        const now = Date.now();
        if (now - lastViolation.current < 10000) return;
        lastViolation.current = now;
        api("/api/exam/violation", {
          method: "POST",
          body: JSON.stringify({
            attemptId: exam.attemptId,
            type: "tab_switch",
            detail: "Siswa pindah tab/jendela saat ujian",
          }),
        }).catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [exam]);

  async function startWithToken(t: string) {
    setErr("");
    setResult(null);
    setAlreadyFinished(null);
    setBusy(true);
    try {
      const d = await api<{
        finished?: boolean;
        score?: number;
        attemptId?: number;
        scheduleTitle?: string;
        packageTitle?: string;
        endsAt?: string;
        questions?: ExamQuestion[];
        answers?: Record<string, ExamAnswer>;
        doubt?: number[];
      }>("/api/exam/start", { method: "POST", body: JSON.stringify({ token: t }) });
      if (d.finished) {
        setAlreadyFinished(d.score ?? null);
        return;
      }
      setExam({
        attemptId: d.attemptId!,
        scheduleTitle: d.scheduleTitle!,
        packageTitle: d.packageTitle!,
        endsAt: d.endsAt!,
        questions: d.questions ?? [],
        answers: d.answers ?? {},
        doubt: d.doubt ?? [],
      });
      setCurrent(0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memulai ujian.");
    } finally {
      setBusy(false);
    }
  }

  function isAnswered(v: ExamAnswer | undefined): boolean {
    if (v === undefined || v === null || v === "") return false;
    if (Array.isArray(v)) return v.some((x) => typeof x === "number" && x >= 0);
    return true;
  }

  function choose(qid: number, optIdx: number) {
    if (!exam) return;
    const answers = { ...exam.answers, [String(qid)]: optIdx };
    setExam({ ...exam, answers });
    saveAnswers(exam.attemptId, answers, exam.doubt);
  }

  function toggleMulti(qid: number, optIdx: number) {
    if (!exam) return;
    const cur = exam.answers[String(qid)];
    const arr = Array.isArray(cur) ? cur : [];
    const next = arr.includes(optIdx)
      ? arr.filter((x) => x !== optIdx)
      : [...arr, optIdx];
    const answers = { ...exam.answers, [String(qid)]: next };
    setExam({ ...exam, answers });
    saveAnswers(exam.attemptId, answers, exam.doubt);
  }

  function setMatching(qid: number, leftIdx: number, rightIdx: number) {
    if (!exam) return;
    const cur = exam.answers[String(qid)];
    const arr = Array.isArray(cur) ? [...cur] : [];
    while (arr.length <= leftIdx) arr.push(-1);
    arr[leftIdx] = rightIdx;
    const answers = { ...exam.answers, [String(qid)]: arr };
    setExam({ ...exam, answers });
    saveAnswers(exam.attemptId, answers, exam.doubt);
  }

  function toggleDoubt(qid: number) {
    if (!exam) return;
    const doubt = exam.doubt.includes(qid)
      ? exam.doubt.filter((x) => x !== qid)
      : [...exam.doubt, qid];
    setExam({ ...exam, doubt });
    saveAnswers(exam.attemptId, exam.answers, doubt);
  }

  if (!me) return <div className="loading">Memuat…</div>;
  if ((me as { role?: string }).role && (me as unknown as { role: string }).role !== "siswa") {
    return (
      <div>
        <h2>Ujian Saya</h2>
        <p className="muted">Halaman ini hanya untuk akun siswa.</p>
      </div>
    );
  }

  if (result) {
    return (
      <div>
        <h2>Ujian Selesai</h2>
        <div className="card">
          <p>
            Nilai Anda: <strong style={{ fontSize: 28 }}>{Math.round(result.score)}</strong>
          </p>
          <p>
            Jawaban benar: {result.correct} dari {result.total} soal yang
            dinilai otomatis.
          </p>

          <button
            className="btn btn-primary"
            onClick={() => {
              setResult(null);
              finishing.current = false;
            }}
          >
            Kembali
          </button>
        </div>
      </div>
    );
  }

  if (alreadyFinished !== null) {
    return (
      <div>
        <h2>Ujian Sudah Selesai</h2>
        <div className="card">
          <p>
            Anda sudah menyelesaikan ujian ini. Nilai Anda:{" "}
            <strong>{Math.round(alreadyFinished)}</strong>
          </p>
          <button className="btn btn-primary" onClick={() => setAlreadyFinished(null)}>
            Kembali
          </button>
        </div>
      </div>
    );
  }

  if (exam) {
    const q = exam.questions[current];
    const answeredCount = exam.questions.filter((qq) =>
      isAnswered(exam.answers[String(qq.id)])
    ).length;
    return (
      <div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <div>
            <h2 style={{ marginBottom: 0 }}>{exam.scheduleTitle}</h2>
            <p className="page-sub" style={{ marginBottom: 0 }}>
              {exam.packageTitle} • Terjawab {answeredCount} dari {exam.questions.length}
            </p>
          </div>
          <div className={`exam-timer${remaining.startsWith("00:0") ? " low" : ""}`}>
            ⏱ {remaining}
          </div>
        </div>

        <div className="card">
          <div className="qnav">
            {exam.questions.map((qq, i) => (
              <button
                key={qq.id}
                className={[
                  isAnswered(exam.answers[String(qq.id)]) ? "answered" : "",
                  exam.doubt.includes(qq.id) ? "doubt" : "",
                  i === current ? "current" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => setCurrent(i)}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>

        {q && (
          <div className="card">
            <h3>
              Soal {current + 1} dari {exam.questions.length}{" "}
              <span className="badge badge-blue">Bobot {Number(q.weight)}</span>
            </h3>
            <p style={{ fontSize: 16 }}>{q.question_text}</p>
            {q.image_url && (
              <div style={{ textAlign: "center", marginBottom: 12 }}>
                <img src={q.image_url} alt="Gambar soal" style={{ maxWidth: "100%", maxHeight: 300, borderRadius: 8 }} />
                {q.image_caption && <div className="hint" style={{ textAlign: "center" }}>{q.image_caption}</div>}
              </div>
            )}
            {q.type === "pilihan_ganda_kompleks" && (
              <p className="hint">
                Pilih semua jawaban yang benar (boleh lebih dari satu).
              </p>
            )}
            {q.type === "menjodohkan" ? (
              <div>
                <p className="hint">Pasangkan tiap pernyataan di kolom kiri dengan jawaban yang tepat di kolom kanan.</p>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                  <div>
                    <strong>Pernyataan</strong>
                    <ol style={{ margin: "6px 0" }}>{q.options.map((o, i) => (<li key={i}>{o}</li>))}</ol>
                  </div>
                  <div>
                    <strong>Pasangan</strong>
                    <ol type="A" style={{ margin: "6px 0" }}>{shuffledRight(q).display.map((ri) => (<li key={ri}>{(q.right_items ?? [])[ri]}</li>))}</ol>
                  </div>
                </div>
                {q.options.map((o, li) => {
                  const cur = exam.answers[String(q.id)];
                  const val = Array.isArray(cur) ? cur[li] : undefined;
                  return (
                    <div key={li} className="form-row">
                      <label>{li + 1}. {o}</label>
                      <select className="input" value={typeof val === "number" && val >= 0 ? String(val) : ""} onChange={(e) => setMatching(q.id, li, e.target.value === "" ? -1 : Number(e.target.value))}>
                        <option value="">Pilih pasangan…</option>
                        {shuffledRight(q).display.map((ri) => (<option key={ri} value={ri}>{String.fromCharCode(65 + shuffledRight(q).display.indexOf(ri))}. {(q.right_items ?? [])[ri]}</option>))}
                      </select>
                    </div>
                  );
                })}
              </div>
            ) : q.type === "pilihan_ganda_kompleks" ? (
              q.options.map((opt, idx) => {
                const cur = exam.answers[String(q.id)];
                const checked = Array.isArray(cur) && cur.includes(idx);
                return (
                  <label key={idx} className={`option${checked ? " selected" : ""}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleMulti(q.id, idx)} />
                    <span><strong>{String.fromCharCode(65 + idx)}.</strong> {opt}</span>
                  </label>
                );
              })
            ) : (
              q.options.map((opt, idx) => (
                <label key={idx} className={`option${exam.answers[String(q.id)] === idx ? " selected" : ""}`}>
                  <input type="radio" name={`q-${q.id}`} checked={exam.answers[String(q.id)] === idx} onChange={() => choose(q.id, idx)} />
                  <span><strong>{String.fromCharCode(65 + idx)}.</strong> {opt}</span>
                </label>
              ))
            )}
            <div className="btn-row mt">
              <button
                className="btn"
                disabled={current === 0}
                onClick={() => setCurrent(current - 1)}
              >
                ← Sebelumnya
              </button>
              <button
                className="btn"
                onClick={() => toggleDoubt(q.id)}
              >
                {exam.doubt.includes(q.id) ? "★ Batal Tandai Ragu" : "☆ Tandai Ragu-ragu"}
              </button>
              {current < exam.questions.length - 1 ? (
                <button
                  className="btn btn-primary"
                  onClick={() => setCurrent(current + 1)}
                >
                  Berikutnya →
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        `Kirim jawaban? Terjawab ${answeredCount} dari ${exam.questions.length} soal.`
                      )
                    ) {
                      void finishExam();
                    }
                  }}
                >
                  Kirim Jawaban
                </button>
              )}
            </div>
            <p className="hint mt">
              Jawaban tersimpan otomatis. Jangan pindah tab — perpindahan tercatat
              sebagai pelanggaran dan terlihat pengawas.
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <h2>Ujian Saya</h2>
      <p className="page-sub">
        Halo, {me.name}
        {me.rombel ? ` — ${displayRombel(me.rombel)}` : ""}. Masukkan token ujian dari
        guru Anda.
      </p>
      {err && <div className="error">{err}</div>}

      <div className="card">
        <h3>Masuk Ujian dengan Token</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void startWithToken(token);
          }}
        >
          <div className="form-inline">
            <div className="form-row">
              <label>Token Ujian</label>
              <input
                className="input"
                value={token}
                onChange={(e) => setToken(e.target.value.toUpperCase())}
                placeholder="cth. MTK-2026"
                required
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? "Memeriksa…" : "Mulai Ujian"}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <h3>Jadwal Ujian Kelas Saya</h3>
        {schedules.length === 0 ? (
          <p className="muted">Belum ada jadwal ujian aktif untuk kelas Anda.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Ujian</th>
                  <th>Paket</th>
                  <th>Durasi</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {schedules.map((s) => (
                  <tr key={s.id}>
                    <td className="wrap">{s.title}</td>
                    <td>{s.package_title}</td>
                    <td>{s.duration_minutes} menit</td>
                    <td>
                      {s.attempt_status === "finished" ? (
                        <span className="badge badge-green">
                          Selesai
                          {typeof s.attempt_score === "number"
                            ? ` — Nilai ${Math.round(s.attempt_score)}`
                            : ""}
                        </span>
                      ) : (
                        <button
                          className="btn btn-sm btn-primary"
                          onClick={() => void startWithToken(s.token)}
                        >
                          {s.attempt_status === "in_progress" ? "Lanjutkan" : "Mulai"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
