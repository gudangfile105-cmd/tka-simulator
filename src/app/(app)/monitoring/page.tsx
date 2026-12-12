"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, formatDateTime, formatScore } from "@/lib/client";

interface Attempt {
  id: number;
  student_id: number;
  student_name: string;
  nis: string;
  rombel: string;
  school_id: number | null;
  school_name: string | null;
  schedule_title: string;
  package_title: string;
  status: string;
  answered: number;
  question_count: number;
  violation_count: number;
  score: number | null;
  started_at: string;
}

interface Violation {
  id: number;
  student_name: string;
  rombel: string;
  school_id: number | null;
  school_name: string | null;
  type: string;
  detail: string | null;
  created_at: string;
}

export default function MonitoringPage() {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [violations, setViolations] = useState<Violation[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [schools, setSchools] = useState<{ id: number; name: string }[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [schoolFilter, setSchoolFilter] = useState("");
  const schoolFilterRef = useRef("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const f = schoolFilterRef.current;
      const q = f ? `?schoolId=${encodeURIComponent(f)}` : "";
      const d = await api<{ attempts: Attempt[]; violations: Violation[] }>(
        `/api/monitoring${q}`
      );
      setAttempts(d.attempts);
      setViolations(d.violations);
      setLastRefresh(new Date());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat monitoring.");
    }
  }, []);

  useEffect(() => {
    api<{ user: { role: string } }>("/api/me")
      .then((d) => setIsAdmin(d.user.role === "admin"))
      .catch(() => undefined);
    api<{ schools: { id: number; name: string }[] }>("/api/schools")
      .then((d) => setSchools(d.schools ?? []))
      .catch(() => undefined);
    load();
    timer.current = setInterval(load, 10000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [load]);

  async function lockStudent(studentId: number, name: string) {
    if (!confirm(`Kunci akun "${name}"? Siswa tidak bisa masuk sampai dibuka.`)) return;
    try {
      await api("/api/monitoring", {
        method: "POST",
        body: JSON.stringify({ action: "lock", studentId }),
      });
      setMsg(`Akun ${name} dikunci.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal mengunci akun.");
    }
  }

  async function unlockAll() {
    if (!confirm("Buka semua akun siswa yang dikunci?")) return;
    try {
      await api("/api/monitoring", {
        method: "POST",
        body: JSON.stringify({ action: "unlock-all" }),
      });
      setMsg("Semua kunci dibuka.");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal membuka kunci.");
    }
  }

  async function forceFinish(attemptId: number, name: string) {
    if (!confirm(`Paksa selesaikan ujian "${name}" dengan jawaban saat ini?`)) return;
    try {
      const d = await api<{ score: number }>("/api/monitoring", {
        method: "POST",
        body: JSON.stringify({ action: "force-finish", attemptId }),
      });
      setMsg(`Ujian ${name} diselesaikan paksa. Nilai: ${Math.round(d.score)}.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyelesaikan ujian.");
    }
  }

  return (
    <div>
      <h2>Live Monitoring &amp; Anti-Kecurangan</h2>
      <p className="page-sub">
        Status pengerjaan diperbarui otomatis tiap 10 detik.
        {lastRefresh && (
          <> Terakhir diperbarui {lastRefresh.toLocaleTimeString("id-ID")}.</>
        )}
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      {isAdmin && (
        <div className="form-row no-print">
          <label>Filter Lembaga / Sekolah</label>
          <select
            className="select"
            value={schoolFilter}
            onChange={(e) => {
              setSchoolFilter(e.target.value);
              schoolFilterRef.current = e.target.value;
              load();
            }}
          >
            <option value="">— Semua sekolah —</option>
            {schools.map((sch) => (
              <option key={sch.id} value={sch.id}>
                {sch.name}
              </option>
            ))}
            <option value="none">Tanpa sekolah (data lama)</option>
          </select>
        </div>
      )}

      <div className="btn-row mb no-print">
        <button className="btn" onClick={load}>
          Segarkan Status
        </button>
        <button className="btn" onClick={unlockAll}>
          Buka Semua Kunci
        </button>
      </div>

      <div className="card">
        <h3>Pengawasan Langsung</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama Peserta</th>
                <th>Nama Sekolah</th>
                <th>Rombel</th>
                <th>Status Pengerjaan</th>
                <th>Progres Soal</th>
                <th>Pelanggaran</th>
                <th>Nilai</th>
                <th>Tindakan Pengawas</th>
              </tr>
            </thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td>
                    {a.student_name}
                    <div className="muted">{a.nis}</div>
                  </td>
                  <td>{a.school_name ?? "—"}</td>
                  <td>{a.rombel}</td>
                  <td>
                    <span
                      className={`badge ${
                        a.status === "finished" ? "badge-green" : "badge-amber"
                      }`}
                    >
                      {a.status === "finished" ? "Selesai" : "Mengerjakan"}
                    </span>
                    <div className="muted">{a.schedule_title}</div>
                  </td>
                  <td>
                    {a.answered} / {a.question_count}
                  </td>
                  <td>
                    {a.violation_count > 0 ? (
                      <span className="badge badge-red">
                        {a.violation_count} pelanggaran
                      </span>
                    ) : (
                      "0"
                    )}
                  </td>
                  <td>{formatScore(a.score)}</td>
                  <td>
                    <div className="btn-row">
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => lockStudent(a.student_id, a.student_name)}
                      >
                        Kunci Akun
                      </button>
                      {a.status === "in_progress" && (
                        <button
                          className="btn btn-sm"
                          onClick={() => forceFinish(a.id, a.student_name)}
                        >
                          Selesaikan Paksa
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {attempts.length === 0 && (
          <p className="muted mt">Belum ada peserta yang memulai ujian.</p>
        )}
      </div>

      <div className="card">
        <h3>Log Anti-Kecurangan</h3>
        {violations.length === 0 ? (
          <p className="muted">Belum ada pelanggaran tercatat.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Peserta</th>
                  <th>Nama Sekolah</th>
                  <th>Rombel</th>
                  <th>Jenis</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {violations.map((v) => (
                  <tr key={v.id}>
                    <td>{formatDateTime(v.created_at)}</td>
                    <td>{v.student_name}</td>
                    <td>{v.school_name ?? "—"}</td>
                    <td>{v.rombel}</td>
                    <td>
                      {v.type === "tab_switch"
                        ? "Pindah tab / jendela"
                        : v.type}
                    </td>
                    <td>{v.detail ?? "—"}</td>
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
