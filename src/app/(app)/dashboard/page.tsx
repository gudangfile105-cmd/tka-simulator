"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, formatDateTime, formatScore } from "@/lib/client";

interface RecentAttempt {
  id: number;
  student_name: string;
  rombel: string;
  schedule_title: string;
  status: string;
  score: number | null;
  started_at: string;
}

interface DashData {
  studentCount: number;
  packageCount: number;
  scheduleCount: number;
  finishedCount: number;
  avgScore: number | null;
  recentAttempts: RecentAttempt[];
  classes: string[];
  role: string;
  schoolName: string;
  appTitle?: string;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    // Satu panggilan saja: /api/dashboard sudah mengembalikan nama
    // sekolah + peran user, jadi tidak perlu panggilan /api/settings lagi.
    api<DashData>("/api/dashboard")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat."));
  }, []);

  if (error) return <div className="error">{error}</div>;
  if (!data) return <div className="loading">Memuat…</div>;

  return (
    <div>
      <h2>Beranda &amp; Ringkasan</h2>
      <p className="page-sub">{data.schoolName || data.appTitle || "TKA SIMULATOR"}</p>

      <div className="stats">
        <div className="stat">
          <div className="num">{data.studentCount}</div>
          <div className="lbl">Peserta Terdaftar</div>
        </div>
        <div className="stat">
          <div className="num">{data.packageCount}</div>
          <div className="lbl">Paket Ujian</div>
        </div>
        <div className="stat">
          <div className="num">{data.scheduleCount}</div>
          <div className="lbl">Jadwal / Sesi</div>
        </div>
        <div className="stat">
          <div className="num">{data.finishedCount}</div>
          <div className="lbl">Hasil Masuk</div>
        </div>
        <div className="stat">
          <div className="num">
            {data.avgScore === null ? "—" : Math.round(data.avgScore)}
          </div>
          <div className="lbl">Rata-rata Nilai</div>
        </div>
      </div>

      <div className="card">
        <h3>Ujian Terakhir</h3>
        {data.recentAttempts.length === 0 ? (
          <p className="muted">Belum ada ujian yang dikerjakan.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Peserta</th>
                  <th>Rombel</th>
                  <th>Ujian</th>
                  <th>Status</th>
                  <th>Nilai</th>
                  <th>Mulai</th>
                </tr>
              </thead>
              <tbody>
                {data.recentAttempts.map((a) => (
                  <tr key={a.id}>
                    <td>{a.student_name}</td>
                    <td>{a.rombel}</td>
                    <td>{a.schedule_title}</td>
                    <td>
                      <span
                        className={`badge ${
                          a.status === "finished" ? "badge-green" : "badge-amber"
                        }`}
                      >
                        {a.status === "finished" ? "Selesai" : "Mengerjakan"}
                      </span>
                    </td>
                    <td>{formatScore(a.score)}</td>
                    <td>{formatDateTime(a.started_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pintasan hanya untuk admin & guru. Akun siswa tidak melihat
          menu-menu ini di sidebar, jadi jangan tampilkan juga di sini. */}
      {data.role !== "siswa" && (
        <div className="card">
          <h3>Pintasan</h3>
          <div className="btn-row">
            <Link className="btn" href="/bank-soal">Bank Soal</Link>
            <Link className="btn" href="/jadwal">Jadwal &amp; Token</Link>
            <Link className="btn" href="/monitoring">Live Monitoring</Link>
            <Link className="btn" href="/penilaian">Penilaian &amp; Leger</Link>
          </div>
        </div>
      )}
    </div>
  );
}
