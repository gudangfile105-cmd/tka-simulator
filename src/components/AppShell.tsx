"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/client";
import type { SessionUser } from "@/lib/auth";
import { displayRombel } from "@/lib/student-identity";
import { DEFAULT_SUB_TITLE } from "@/lib/app-title";

const MENUS: { href: string; label: string; labelGuru?: string; roles: string[] }[] = [
  { href: "/dashboard", label: "Beranda & Ringkasan", roles: ["admin", "guru", "siswa"] },
  { href: "/sekolah", label: "Data Sekolah & Pengguna", roles: ["admin"] },
  { href: "/siswa", label: "Data Siswa & Kartu Ujian", roles: ["admin", "guru"] },
  // Akun guru/sekolah (2026-12-10): menunya "Bank Soal, Kunci &
  // Pembahasan" — hanya melihat paket admin (baca saja), tanpa generate.
  // Admin tetap "Bank Soal & Multimedia" dengan semua fiturnya.
  { href: "/bank-soal", label: "Bank Soal & Multimedia", labelGuru: "Bank Soal, Kunci & Pembahasan", roles: ["admin", "guru"] },
  { href: "/jadwal", label: "Jadwal, Sesi & Token", roles: ["admin", "guru"] },
  { href: "/monitoring", label: "Live Monitoring & Anti-Curang", roles: ["admin", "guru"] },
  { href: "/penilaian", label: "Penilaian, Analisis & Leger", roles: ["admin", "guru"] },
  { href: "/sinkronisasi", label: "Sinkronisasi Offline (.JSON)", roles: ["admin"] },
  { href: "/ujian", label: "Ujian Saya", roles: ["siswa"] },
];

const ROLE_LABEL: Record<string, string> = {
  admin: "Admin",
  guru: "Guru",
  siswa: "Siswa",
};

// Sesi user disimpan di sessionStorage (per tab, hilang saat tab
// ditutup) supaya shell bisa tampil langsung tanpa menunggu /api/me
// di setiap muat ulang penuh. Isinya hanya nama/peran/kelas —
// keamanan tetap di cookie sesi httpOnly, dan /api/me selalu
// divalidasi ulang di latar belakang.
const USER_CACHE_KEY = "cbt_user";

function readCachedUser(): SessionUser | null {
  try {
    const raw = sessionStorage.getItem(USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

function cacheUser(u: SessionUser | null) {
  try {
    if (u) sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(u));
    else sessionStorage.removeItem(USER_CACHE_KEY);
  } catch {
    // Penyimpanan penuh/diblokir — abaikan, aplikasi tetap jalan.
  }
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  // Judul aplikasi — diambil dari server (diatur admin di Profil Sekolah),
  // bukan hardcode. Diambil ulang tiap pindah halaman dan setiap kali
  // admin menyimpan profil (event "app-title-changed"), jadi perubahan
  // langsung tampil di semua pengguna tanpa reload penuh / redeploy.
  const [appTitle, setAppTitle] = useState("TKA SIMULATOR");
  const [subTitle, setSubTitle] = useState(DEFAULT_SUB_TITLE);
  const [logoUrl, setLogoUrl] = useState("");
  const [logoError, setLogoError] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    const loadTitle = () =>
      api<{ app_title: string; logo_url?: string; sub_title?: string }>("/api/public-settings")
        .then((d) => {
          if (!alive) return;
          if (d.app_title?.trim()) setAppTitle(d.app_title.trim());
          setSubTitle(d.sub_title?.trim() ?? "");
          setLogoUrl(d.logo_url?.trim() ?? "");
          setLogoError(false);
        })
        .catch(() => undefined);
    loadTitle();
    window.addEventListener("app-title-changed", loadTitle);
    return () => {
      alive = false;
      window.removeEventListener("app-title-changed", loadTitle);
    };
  }, [pathname]);

  useEffect(() => {
    // Tampilkan shell langsung dari cache (kalau ada) supaya halaman
    // tidak tertahan di layar "Memuat…" pada setiap muat ulang penuh,
    // lalu validasi ulang sesi di latar belakang. Sesi tetap dicek ke
    // server setiap kali — cache ini hanya mempercepat tampilan awal.
    const cached = readCachedUser();
    if (cached) {
      setUser(cached);
      setLoading(false);
    }
    api<{ user: SessionUser }>("/api/me")
      .then((d) => {
        setUser(d.user);
        cacheUser(d.user);
        setLoading(false);
      })
      .catch(() => {
        cacheUser(null);
        router.push("/login");
      });
  }, [router]);

  async function logout() {
    cacheUser(null);
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/login");
    router.refresh();
  }

  if (loading) return <div className="loading">Memuat…</div>;
  if (!user) return null;

  const menus = MENUS.filter((m) => m.roles.includes(user.role));

  return (
    <div className="layout">
      <aside className="sidebar">
        <h1>{appTitle}</h1>
        {logoUrl && !logoError && (
          // Urutan tampil: judul -> logo 1:1 -> sub judul di bawah logo.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="app-logo"
            src={logoUrl}
            alt="Logo"
            onError={() => setLogoError(true)}
          />
        )}
        {subTitle && <div className="sub">{subTitle}</div>}
        <nav>
          {menus.map((m) => (
            <Link
              key={m.href}
              href={m.href}
              className={`nav-link${pathname === m.href ? " active" : ""}`}
            >
              {/* Akun guru memakai label khusus untuk Bank Soal. */}
              {user.role === "guru" ? (m.labelGuru ?? m.label) : m.label}
            </Link>
          ))}
        </nav>
        <div className="user-box">
          <div>
            <strong>{user.name}</strong>
          </div>
          <div>
            {ROLE_LABEL[user.role]}
            {user.role === "guru" && user.classes?.length
              ? ` • ${user.classes.map(displayRombel).join(", ")}`
              : ""}
            {user.role === "siswa" && user.rombel ? ` • ${displayRombel(user.rombel)}` : ""}
          </div>
          <div className="muted">@{user.username}</div>
          <button className="btn btn-sm mt" onClick={logout}>
            Keluar
          </button>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
