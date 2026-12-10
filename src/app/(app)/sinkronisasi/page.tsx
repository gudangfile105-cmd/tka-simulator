"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/client";

export default function SinkronisasiPage() {
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function doExport() {
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      const data = await api<Record<string, unknown>>("/api/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ujian-sekolah-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg("File cadangan (.JSON) berhasil diunduh.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal mengekspor.");
    } finally {
      setBusy(false);
    }
  }

  async function doImport(file: File) {
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const d = await api<{ counts: Record<string, number> }>("/api/import", {
        method: "POST",
        body: JSON.stringify(data),
      });
      const summary = Object.entries(d.counts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(", ");
      setMsg(`Impor selesai. ${summary}`);
    } catch (e) {
      setErr(
        e instanceof Error
          ? `Gagal mengimpor: ${e.message}`
          : "Gagal mengimpor file."
      );
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div>
      <h2>Sinkronisasi Offline (.JSON)</h2>
      <p className="page-sub">
        Cadangkan seluruh data (sekolah, pengguna, siswa, paket soal, jadwal,
        hasil) ke satu file JSON, lalu pulihkan di perangkat lain tanpa internet
        dengan mengimpor file yang sama.
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="card">
        <h3>Ekspor Data</h3>
        <p className="muted">
          Mengunduh semua data termasuk kepemilikan paket soal (owner) dan
          penugasan kelas guru.
        </p>
        <button className="btn btn-primary" onClick={doExport} disabled={busy}>
          Unduh Cadangan (.JSON)
        </button>
      </div>

      <div className="card">
        <h3>Impor Data</h3>
        <p className="muted">
          Impor file cadangan .JSON. Data yang sudah ada akan diperbarui
          berdasarkan kunci uniknya (username, NIS, token); data lain
          dipertahankan.
        </p>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void doImport(f);
          }}
          disabled={busy}
        />
      </div>
    </div>
  );
}
