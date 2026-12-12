"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { DEFAULT_SUB_TITLE } from "@/lib/app-title";

type Tab = "siswa" | "petugas";

export default function LoginPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("siswa");

  // --- Admin / Guru (username + kata sandi) ---
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  // --- Siswa (nama + kelas, otomatis terdaftar) ---
  const [nama, setNama] = useState("");
  const [rombel, setRombel] = useState("VI");
  const [classes, setClasses] = useState<string[]>([]);
  const [schools, setSchools] = useState<{ id: number; name: string }[]>([]);
  const [schoolId, setSchoolId] = useState("");

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Judul aplikasi — diambil dari server (diatur admin di Profil Sekolah),
  // tanpa login. Gagal dimuat = pakai judul bawaan, halaman tetap jalan.
  const [appTitle, setAppTitle] = useState("TKA SIMULATOR");
  const [subTitle, setSubTitle] = useState(DEFAULT_SUB_TITLE);
  const [logoUrl, setLogoUrl] = useState("");
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    // Daftar kelas yang dikenal sistem (untuk dropdown siswa).
    api<{ classes: string[]; schools?: { id: number; name: string }[] }>("/api/auth/classes")
      .then((d) => { setClasses(d.classes); if (d.schools) setSchools(d.schools); })
      .catch(() => setClasses([]));
    api<{ app_title: string; logo_url?: string; sub_title?: string }>("/api/public-settings")
      .then((d) => {
        if (d.app_title?.trim()) {
          setAppTitle(d.app_title.trim());
          document.title = d.app_title.trim();
        }
        setSubTitle(d.sub_title?.trim() ?? "");
        setLogoUrl(d.logo_url?.trim() ?? "");
        setLogoError(false);
      })
      .catch(() => undefined);
  }, []);

  async function submitPetugas(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal masuk.");
    } finally {
      setBusy(false);
    }
  }

  async function submitSiswa(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("/api/auth/student-login", {
        method: "POST",
        body: JSON.stringify({ name: nama, rombel: rombel || "VI", school_id: schoolId ? Number(schoolId) : undefined }),
      });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal masuk.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <h1>{appTitle}</h1>
        {logoUrl && !logoError && (
          // Urutan tampil: judul -> logo 1:1 -> sub judul di bawah logo.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="login-logo"
            src={logoUrl}
            alt="Logo"
            onError={() => setLogoError(true)}
          />
        )}
        {subTitle && <p className="sub">{subTitle}</p>}

        <div className="btn-row mb" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "siswa"}
            className={`btn ${tab === "siswa" ? "btn-primary" : ""}`}
            onClick={() => setTab("siswa")}
          >
            Siswa
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "petugas"}
            className={`btn ${tab === "petugas" ? "btn-primary" : ""}`}
            onClick={() => setTab("petugas")}
          >
            Admin / Guru
          </button>
        </div>

        {error && <div className="error">{error}</div>}

        {tab === "siswa" ? (
          <form onSubmit={submitSiswa}>
            <div className="form-row">
              <label htmlFor="nama">Nama Lengkap</label>
              <input
                id="nama"
                className="input"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                autoComplete="name"
                placeholder="Ketik nama lengkapmu"
                required
              />
            </div>
            <div className="form-row">
              <label htmlFor="sekolah">Sekolah</label>
              <select id="sekolah" className="input" value={schoolId} onChange={(e) => setSchoolId(e.target.value)} required>
                <option value="">Pilih sekolahmu</option>
                {schools.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
              </select>
            </div>
            <div className="form-row">
              <label htmlFor="rombel">Kelas</label>
              <input
                id="rombel"
                className="input"
                value={rombel}
                onChange={(e) => setRombel(e.target.value)}
                list="daftar-kelas"
                autoComplete="off"
                placeholder="Pilih atau ketik kelasmu"
                required
              />
              <datalist id="daftar-kelas">
                {classes.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy ? "Memeriksa…" : "Masuk Ujian"}
            </button>
            <p className="hint mt" style={{ textAlign: "center" }}>
              sdntalang@2026/2027
            </p>
          </form>
        ) : (
          <form onSubmit={submitPetugas}>
            <div className="form-row">
              <label htmlFor="username">Username</label>
              <input
                id="username"
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="Username"
                required
              />
            </div>
            <div className="form-row">
              <label htmlFor="password">Kata Sandi</label>
              <input
                id="password"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Kata sandi"
                required
              />
            </div>
            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy ? "Memeriksa…" : "Masuk"}
            </button>
            <p className="hint mt">
              Khusus admin dan guru. Siswa masuk lewat tab Siswa.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
