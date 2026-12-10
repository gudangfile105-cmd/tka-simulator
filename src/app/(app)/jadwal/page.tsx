"use client";

import { useEffect, useState } from "react";
import { api, formatDateTime } from "@/lib/client";

interface Schedule {
  id: number;
  package_id: number;
  package_title: string;
  title: string;
  rombel: string;
  token: string;
  duration_minutes: number;
  starts_at: string | null;
  ends_at: string | null;
  status: string;
}

interface Pkg {
  id: number;
  title: string;
}

export default function JadwalPage() {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [classes, setClasses] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [fPackage, setFPackage] = useState("");
  const [fTitle, setFTitle] = useState("");
  const [fRombel, setFRombel] = useState("");
  // TKA 2026: 75 menit per mapel (Kepmendikdasmen 56/2026 Bab VIII).
  const [fDuration, setFDuration] = useState(75);
  const [fStarts, setFStarts] = useState("");
  const [fEnds, setFEnds] = useState("");
  const [fToken, setFToken] = useState("");

  async function load() {
    try {
      // Kedua panggilan independen — kirim serentak, bukan berurutan.
      const [d, s] = await Promise.all([
        api<{ schedules: Schedule[]; packages: Pkg[] }>("/api/schedules"),
        api<{ classes: string[] }>("/api/students"),
      ]);
      setSchedules(d.schedules);
      setPackages(d.packages);
      setClasses(s.classes);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat jadwal.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function createSchedule(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      // datetime-local tidak membawa zona waktu: ubah ke ISO di browser
      // (zona waktu perangkat guru) sebelum dikirim, supaya server tidak
      // salah mengartikannya sebagai UTC.
      const toISO = (v: string) => (v ? new Date(v).toISOString() : undefined);
      const d = await api<{ token: string }>("/api/schedules", {
        method: "POST",
        body: JSON.stringify({
          packageId: Number(fPackage),
          title: fTitle,
          rombel: fRombel,
          durationMinutes: fDuration,
          startsAt: toISO(fStarts),
          endsAt: toISO(fEnds),
          token: fToken || undefined,
        }),
      });
      setMsg(`Jadwal dibuat. Token: ${d.token}`);
      setFPackage("");
      setFTitle("");
      setFRombel("");
      setFToken("");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal membuat jadwal.");
    }
  }

  async function regenerate(id: number) {
    try {
      const d = await api<{ token: string }>(
        `/api/schedules/${id}/regenerate-token`,
        { method: "POST" }
      );
      setMsg(`Token baru: ${d.token}`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal membuat token baru.");
    }
  }

  async function toggleStatus(s: Schedule) {
    try {
      await api(`/api/schedules/${s.id}`, {
        method: "PUT",
        body: JSON.stringify({
          title: s.title,
          rombel: s.rombel,
          durationMinutes: s.duration_minutes,
          status: s.status === "active" ? "inactive" : "active",
          startsAt: s.starts_at ?? undefined,
          endsAt: s.ends_at ?? undefined,
        }),
      });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal mengubah status.");
    }
  }

  async function deleteSchedule(id: number, title: string) {
    if (!confirm(`Hapus jadwal "${title}"?`)) return;
    try {
      await api(`/api/schedules/${id}`, { method: "DELETE" });
      setMsg("Jadwal dihapus.");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menghapus jadwal.");
    }
  }

  function copyToken(token: string) {
    navigator.clipboard?.writeText(token).catch(() => undefined);
    setMsg(`Token ${token} disalin.`);
  }

  return (
    <div>
      <h2>4. Jadwal, Sesi &amp; Token</h2>
      <p className="page-sub">
        Buat jadwal ujian untuk kelas Anda. Siswa masuk dengan token jadwal
        kelasnya.
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="card">
        <h3>Buat Jadwal</h3>
        <form onSubmit={createSchedule}>
          <div className="form-inline">
            <div className="form-row">
              <label>Paket Soal</label>
              <select
                className="select"
                value={fPackage}
                onChange={(e) => setFPackage(e.target.value)}
                required
              >
                <option value="">— Pilih paket —</option>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label>Judul Ujian</label>
              <input
                className="input"
                value={fTitle}
                onChange={(e) => setFTitle(e.target.value)}
                placeholder="cth. Ujian Matematika — Kelas X-A"
                required
              />
            </div>
            <div className="form-row">
              <label>Rombel / Kelas</label>
              <select
                className="select"
                value={fRombel}
                onChange={(e) => setFRombel(e.target.value)}
                required
              >
                <option value="">— Pilih —</option>
                {classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label>Durasi (menit)</label>
              <input
                type="number"
                min={5}
                className="input"
                value={fDuration}
                onChange={(e) => setFDuration(Number(e.target.value) || 60)}
              />
            </div>
            <div className="form-row">
              <label>Token (kosongkan = dibuat otomatis)</label>
              <input
                className="input"
                value={fToken}
                onChange={(e) => setFToken(e.target.value.toUpperCase())}
                placeholder="cth. MTK-2026"
              />
            </div>
            <div className="form-row">
              <label>Mulai (opsional)</label>
              <input
                type="datetime-local"
                className="input"
                value={fStarts}
                onChange={(e) => setFStarts(e.target.value)}
              />
            </div>
            <div className="form-row">
              <label>Berakhir (opsional)</label>
              <input
                type="datetime-local"
                className="input"
                value={fEnds}
                onChange={(e) => setFEnds(e.target.value)}
              />
            </div>
          </div>
          <button className="btn btn-primary mt" type="submit">
            Buat Jadwal
          </button>
        </form>
      </div>

      <div className="card">
        <h3>Daftar Jadwal</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ujian</th>
                <th>Rombel</th>
                <th>Paket</th>
                <th>Token</th>
                <th>Durasi</th>
                <th>Status</th>
                <th>Mulai</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {schedules.map((s) => (
                <tr key={s.id}>
                  <td className="wrap">{s.title}</td>
                  <td>{s.rombel}</td>
                  <td>{s.package_title}</td>
                  <td>
                    <strong>{s.token}</strong>{" "}
                    <button
                      className="btn btn-sm"
                      onClick={() => copyToken(s.token)}
                    >
                      Salin
                    </button>
                  </td>
                  <td>{s.duration_minutes} mnt</td>
                  <td>
                    <span
                      className={`badge ${
                        s.status === "active" ? "badge-green" : "badge-gray"
                      }`}
                    >
                      {s.status === "active" ? "Aktif" : "Nonaktif"}
                    </span>
                  </td>
                  <td>{formatDateTime(s.starts_at)}</td>
                  <td>
                    <div className="btn-row">
                      <button className="btn btn-sm" onClick={() => regenerate(s.id)}>
                        Token Baru
                      </button>
                      <button className="btn btn-sm" onClick={() => toggleStatus(s)}>
                        {s.status === "active" ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => deleteSchedule(s.id, s.title)}
                      >
                        Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {schedules.length === 0 && (
          <p className="muted mt">Belum ada jadwal.</p>
        )}
      </div>
    </div>
  );
}
