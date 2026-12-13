"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { DEFAULT_SUB_TITLE } from "@/lib/app-title";
import "./login.css";

// Desain login 3D edukatif (dipilih Este 2026-12-13, hanya halaman
// login — tema halaman admin/guru/siswa tidak berubah). Tiga card
// Admin / Guru / Sekolah / Siswa hanya pilihan tampilan: form Siswa
// (Nama Lengkap + Sekolah + Kelas) dan form petugas (Username +
// Kata Sandi) persis seperti sebelumnya, peran tetap ditentukan akun
// di server. Checkbox/tautan pengingat yang tidak berfungsi di
// mockup sengaja tidak dipasang.
type Role = "admin" | "guru" | "siswa";

function CapIcon({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 10 62 24 32 38 2 24Z" fill="#1d4ed8" />
      <path d="M16 31v13c0 6 32 6 32 0V31L32 39Z" fill="#f59e0b" />
      <path d="M58 27v16" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" />
      <circle cx="58" cy="47" r="4" fill="#f59e0b" />
    </svg>
  );
}

function RoleIcon({ role }: { role: Role }) {
  if (role === "siswa") return <CapIcon size={24} />;
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6" />
      {role === "guru" && <path d="M18.5 3.5 21 6l-6.5 6.5H12V10Z" fill="currentColor" stroke="none" />}
    </svg>
  );
}

// Pola ikon alat sekolah timbul samar di panel biru (SVG ringan).
function LeftPattern() {
  const items: { x: number; y: number; r: number; kind: number }[] = [
    { x: 40, y: 120, r: -14, kind: 0 }, { x: 300, y: 60, r: 12, kind: 1 },
    { x: 520, y: 140, r: -8, kind: 2 }, { x: 90, y: 330, r: 10, kind: 3 },
    { x: 560, y: 360, r: 16, kind: 0 }, { x: 200, y: 520, r: -16, kind: 2 },
    { x: 480, y: 560, r: 8, kind: 3 }, { x: 60, y: 680, r: 12, kind: 1 },
    { x: 540, y: 720, r: -12, kind: 0 }, { x: 300, y: 820, r: 14, kind: 2 },
    { x: 120, y: 900, r: -10, kind: 3 }, { x: 500, y: 920, r: 10, kind: 1 },
  ];
  return (
    <svg className="login3d-pattern" viewBox="0 0 640 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {items.map((it, i) => (
        <g key={i} transform={`translate(${it.x} ${it.y}) rotate(${it.r})`} fill="none" stroke="#e0f2fe" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
          {it.kind === 0 && (<><path d="M0 0c14-8 30-8 44 0v44c-14-8-30-8-44 0Z" /><path d="M44 0c14-8 30-8 44 0v44c-14-8-30-8-44 0Z" /></>)}
          {it.kind === 1 && (<><rect x="0" y="0" width="52" height="68" rx="8" /><rect x="10" y="10" width="32" height="14" rx="3" /><path d="M12 40h6M24 40h6M36 40h6M12 54h6M24 54h6M36 54h6" /></>)}
          {it.kind === 2 && <path d="M34 0 42 24 68 24 47 40 55 66 34 50 13 66 21 40 0 24 26 24Z" />}
          {it.kind === 3 && (<><path d="M8 64 52 8l12 12-44 56-16 4Z" /><path d="M44 16l12 12" /></>)}
        </g>
      ))}
    </svg>
  );
}

// Ilustrasi guru + siswa + komputer gaya 3D-ish (gradien + bayangan).
function Illustration() {
  return (
    <svg className="login3d-illustration" viewBox="0 0 440 240" role="img" aria-label="Ilustrasi guru dan siswa belajar dengan komputer">
      <defs>
        <linearGradient id="lg-screen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#cffafe" />
        </linearGradient>
        <linearGradient id="lg-desk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5eead4" /><stop offset="1" stopColor="#14b8a6" />
        </linearGradient>
        <linearGradient id="lg-guru" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bfdbfe" /><stop offset="1" stopColor="#60a5fa" />
        </linearGradient>
        <linearGradient id="lg-siswa" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fde68a" /><stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <ellipse cx="220" cy="228" rx="196" ry="12" fill="rgba(8,47,73,0.35)" />
      {/* komputer */}
      <rect x="262" y="34" width="158" height="112" rx="16" fill="url(#lg-screen)" />
      <rect x="262" y="34" width="158" height="112" rx="16" fill="none" stroke="#0e7490" strokeWidth="5" />
      <rect x="280" y="54" width="42" height="42" rx="9" fill="#38bdf8" />
      <path d="M290 75l8 8 14-16" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M336 60h66M336 80h66M336 100h48" stroke="#fbbf24" strokeWidth="9" strokeLinecap="round" />
      <path d="M322 146h38l8 26h-54Z" fill="#0e7490" />
      <path d="M238 196c0-14 12-24 26-24h140c14 0 26 10 26 24v16H238Z" fill="url(#lg-desk)" />
      {/* guru */}
      <circle cx="86" cy="86" r="34" fill="#ffdfc4" />
      <path d="M52 82c0-24 16-38 34-38s34 14 34 38c-10-14-22-20-34-20s-24 6-34 20Z" fill="#2563eb" />
      <circle cx="74" cy="90" r="10" fill="none" stroke="#1e3a8a" strokeWidth="4" />
      <circle cx="99" cy="90" r="10" fill="none" stroke="#1e3a8a" strokeWidth="4" />
      <path d="M78 108c5 5 11 5 16 0" fill="none" stroke="#9a3412" strokeWidth="4" strokeLinecap="round" />
      <path d="M38 212c0-40 20-66 48-66s48 26 48 66Z" fill="url(#lg-guru)" />
      <rect x="104" y="150" width="52" height="64" rx="8" fill="#2dd4bf" transform="rotate(6 130 182)" />
      <rect x="118" y="142" width="24" height="12" rx="6" fill="#0f766e" transform="rotate(6 130 182)" />
      {/* siswa */}
      <circle cx="196" cy="96" r="32" fill="#ffe4c7" />
      <path d="M164 96c0-26 14-42 32-42s32 16 32 42l-4 34h-12l-2-30c-8 4-20 4-28 0l-2 30h-12Z" fill="#3b82f6" />
      <circle cx="185" cy="98" r="3.5" fill="#1e3a8a" />
      <circle cx="207" cy="98" r="3.5" fill="#1e3a8a" />
      <path d="M188 112c5 5 11 5 16 0" fill="none" stroke="#9a3412" strokeWidth="4" strokeLinecap="round" />
      <path d="M150 212c0-38 20-62 46-62s46 24 46 62Z" fill="url(#lg-siswa)" />
      <path d="M172 212v-40c0-8 48-8 48 0v40Z" fill="#60a5fa" />
      <rect x="184" y="186" width="24" height="18" rx="6" fill="#2563eb" />
      <path d="M244 130l14-4 12 58-14 4Z" fill="#fbbf24" />
      <path d="M244 130l14-4 3 14-14 4Z" fill="#f472b6" />
    </svg>
  );
}

function BookDecor({ className }: { className: string }) {
  return (
    <svg className={`login3d-book ${className}`} viewBox="0 0 120 96" aria-hidden="true">
      <path d="M60 18C44 6 22 4 6 10v72c16-6 38-4 54 8Z" fill="#fff7ed" />
      <path d="M60 18c16-12 38-14 54-8v72c-16-6-38-4-54 8Z" fill="#ffedd5" />
      <path d="M60 18v72" stroke="#d97706" strokeWidth="4" />
      <path d="M16 26c12-4 26-3 36 3M16 42c12-4 26-3 36 3M68 29c10-6 24-7 36-3M68 45c10-6 24-7 36-3" stroke="#fdba74" strokeWidth="4" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export default function LoginPage() {
  const router = useRouter();
  // Pilihan awal sama seperti sebelumnya: Siswa aktif lebih dulu.
  const [role, setRole] = useState<Role>("siswa");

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
  const [schoolName, setSchoolName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    // Daftar kelas yang dikenal sistem (untuk dropdown siswa).
    api<{ classes: string[]; schools?: { id: number; name: string }[] }>("/api/auth/classes")
      .then((d) => { setClasses(d.classes); if (d.schools) setSchools(d.schools); })
      .catch(() => setClasses([]));
    api<{ app_title: string; school_name?: string; logo_url?: string; sub_title?: string }>("/api/public-settings")
      .then((d) => {
        if (d.app_title?.trim()) {
          setAppTitle(d.app_title.trim());
          document.title = d.app_title.trim();
        }
        setSubTitle(d.sub_title?.trim() ?? "");
        setSchoolName(d.school_name?.trim() ?? "");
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

  const leftSchool = schoolName || "KKKS Kecamatan Rejoso";
  const hasLogo = Boolean(logoUrl) && !logoError;

  return (
    <div className="login3d">
      {/* ---------- Panel kiri (biru) ---------- */}
      <section className="login3d-left" aria-hidden="false">
        <LeftPattern />
        <div className="login3d-brand">
          <span className="login3d-brand-icon"><CapIcon size={34} /></span>
          <span>
            <span className="login3d-brand-small">TKA</span>
            <span className="login3d-brand-name">{appTitle}</span>
          </span>
        </div>
        <div className="login3d-crest">
          {hasLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" onError={() => setLogoError(true)} />
          ) : (
            <CapIcon size={104} />
          )}
        </div>
        <p className="login3d-left-school">{leftSchool}</p>
        <p className="login3d-left-sub">Simulasi Tes Kemampuan Akademik • Kelas VI SD</p>
        <Illustration />
        <div className="login3d-left-labels">
          <span><RoleIcon role="admin" /> Admin</span>
          <span><RoleIcon role="guru" /> Guru/Sekolah</span>
          <span><RoleIcon role="siswa" /> Siswa</span>
        </div>
        <p className="login3d-quote">&ldquo;Latihan cerdas, siap sukses TKA.&rdquo;</p>
      </section>

      {/* ---------- Panel kanan (oranye/krem) ---------- */}
      <main className="login3d-right">
        <BookDecor className="login3d-book-a" />
        <BookDecor className="login3d-book-b" />
        <BookDecor className="login3d-book-c" />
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
        {(!logoUrl || logoError) && (
          <span className="login-logo login3d-logo-fallback" aria-hidden="true">
            <CapIcon size={62} />
          </span>
        )}
        {subTitle && <p className="sub">{subTitle}</p>}
        <p className="login3d-portal">{leftSchool} — Portal Simulasi TKA</p>

        <div className="login3d-card">
          <h2>Masuk sebagai</h2>
          <div className="login3d-roles" role="group" aria-label="Masuk sebagai">
            {(
              [
                ["admin", "Admin"],
                ["guru", "Guru / Sekolah"],
                ["siswa", "Siswa"],
              ] as [Role, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="login3d-role"
                aria-pressed={role === value}
                onClick={() => { setRole(value); setError(""); }}
              >
                <RoleIcon role={value} /> {label}
              </button>
            ))}
          </div>

          {error && <div className="login3d-error" role="alert">{error}</div>}

          {role === "siswa" ? (
            <form onSubmit={submitSiswa}>
              <div className="login3d-field">
                <label htmlFor="nama">Nama Lengkap</label>
                <input
                  id="nama"
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  autoComplete="name"
                  placeholder="Ketik nama lengkapmu"
                  required
                />
              </div>
              <div className="login3d-field">
                <label htmlFor="sekolah">Sekolah</label>
                <select id="sekolah" value={schoolId} onChange={(e) => setSchoolId(e.target.value)} required>
                  <option value="">Pilih sekolahmu</option>
                  {schools.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
                </select>
              </div>
              <div className="login3d-field">
                <label htmlFor="rombel">Kelas</label>
                <input
                  id="rombel"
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
              <button className="login3d-submit" type="submit" disabled={busy}>
                {busy ? "Memeriksa…" : "Masuk ke Simulator →"}
              </button>
            </form>
          ) : (
            <form onSubmit={submitPetugas}>
              <div className="login3d-field">
                <label htmlFor="username">Username</label>
                <input
                  id="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  placeholder="Username"
                  required
                />
              </div>
              <div className="login3d-field">
                <label htmlFor="password">Kata Sandi</label>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Kata sandi"
                  required
                />
              </div>
              <button className="login3d-submit" type="submit" disabled={busy}>
                {busy ? "Memeriksa…" : "Masuk ke Simulator →"}
              </button>
            </form>
          )}
        </div>
        <p className="login3d-copyright">© 2027 KKKS Kec. Rejoso | TKA Simulator</p>
      </main>
    </div>
  );
}
