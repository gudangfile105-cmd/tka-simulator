"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/client";
import type { SessionUser } from "@/lib/auth";
import { displayRombel } from "@/lib/student-identity";

const MENUS: { href: string; label: string; roles: string[] }[] = [
  { href: "/dashboard", label: "Beranda & Ringkasan", roles: ["admin", "guru", "siswa"] },
  { href: "/sekolah", label: "1. Data Sekolah & Pengguna", roles: ["admin"] },
  { href: "/siswa", label: "2. Data Siswa & Kartu Ujian", roles: ["admin", "guru"] },
  { href: "/bank-soal", label: "3. Bank Soal & Multimedia", roles: ["admin", "guru"] },
  { href: "/jadwal", label: "4. Jadwal, Sesi & Token", roles: ["admin", "guru"] },
  { href: "/monitoring", label: "5. Live Monitoring & Anti-Curang", roles: ["admin", "guru"] },
  { href: "/penilaian", label: "6. Penilaian, Analisis & Leger", roles: ["admin", "guru"] },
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
  const pathname = usePathname();
  const router = useRouter();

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
        <h1>TKA SIMULATOR</h1>
        <div className="sub">TKA SIMULATOR</div>
        <nav>
          {menus.map((m) => (
            <Link
              key={m.href}
              href={m.href}
              className={`nav-link${pathname === m.href ? " active" : ""}`}
            >
              {/* Akun guru melihat menu tanpa nomor urut ("2. Data Siswa…" → "Data Siswa…"). */}
              {user.role === "guru" ? m.label.replace(/^\d+\.\s*/, "") : m.label}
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
