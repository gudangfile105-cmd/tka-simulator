"use client";

import { useEffect, useState } from "react";
import { api, formatDateTime } from "@/lib/client";
import { DEFAULT_SUB_TITLE } from "@/lib/app-title";

interface StaffUser {
  id: number;
  name: string;
  username: string;
  role: string;
  locked: boolean;
  school_id: number | null;
  school_name: string | null;
  classes: string[];
}

interface StudentLogin {
  user_id: number;
  student_id: number | null;
  name: string;
  username: string;
  nis: string | null;
  rombel: string | null;
  school_id: number | null;
  school_name: string | null;
  locked: boolean;
  created_at: string;
}

interface TeacherAssign {
  id: number;
  name: string;
  username: string;
  classes: string[];
}

export default function SekolahPage() {
  const [settings, setSettings] = useState({
    school_name: "",
    school_address: "",
    school_principal: "",
    school_year: "",
    app_title: "TKA SIMULATOR",
    logo_url: "",
    sub_title: DEFAULT_SUB_TITLE,
  });
  const [logoPreviewError, setLogoPreviewError] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [aiKey, setAiKey] = useState("");
  const [aiKeyConfigured, setAiKeyConfigured] = useState(false);
  const [aiModel, setAiModel] = useState("");
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [teachers, setTeachers] = useState<TeacherAssign[]>([]);
  const [allClasses, setAllClasses] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [schools, setSchools] = useState<{ id: number; name: string; address: string; student_count: number; teacher_name: string | null }[]>([]);
  const [newSchoolName, setNewSchoolName] = useState("");
  const [newSchoolAddress, setNewSchoolAddress] = useState("");
  const [assignSchool, setAssignSchool] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  // Edit sekolah (nama + alamat)
  const [editSchool, setEditSchool] = useState<{ id: number; name: string; address: string } | null>(null);
  // Tab Akun Petugas / Data Siswa yang Login
  const [petugasTab, setPetugasTab] = useState<"petugas" | "siswa-login">("petugas");
  const [studentLogins, setStudentLogins] = useState<StudentLogin[]>([]);
  const [loginSchoolFilter, setLoginSchoolFilter] = useState("");

  // Modal tambah/ubah petugas
  const [modal, setModal] = useState<null | { editId?: number }>(null);
  const [fName, setFName] = useState("");
  const [fUsername, setFUsername] = useState("");
  const [fPassword, setFPassword] = useState("");
  const [fRole, setFRole] = useState("guru");
  const [fSchoolId, setFSchoolId] = useState("");
  const [fClasses, setFClasses] = useState<string[]>([]);
  const [fNewClass, setFNewClass] = useState("");

  // Penugasan kelas guru
  const [assignEdits, setAssignEdits] = useState<Record<number, string[]>>({});
  const [newClassName, setNewClassName] = useState("");

  // Satukan / ganti nama kelas
  const [renameFrom, setRenameFrom] = useState("");
  const [renameTo, setRenameTo] = useState("");
  const [renameToNew, setRenameToNew] = useState("");
  const [impact, setImpact] = useState<{
    students: number;
    assignments: number;
    schedules: number;
  } | null>(null);

  async function load() {
    try {
      // Kelima panggilan independen — kirim serentak. Berurutan, tiap
      // panggilan membayar satu round-trip server (Vercel US → Neon
      // Singapura, ~200 md) + cold start function; 5× berurutan terasa
      // seperti aplikasi "berat" di setiap buka menu.
      const [me, s, u, t, st] = await Promise.all([
        api<{ user: { role: string } }>("/api/me"),
        api<{ settings: Record<string, string> }>("/api/settings"),
        api<{ users: StaffUser[] }>("/api/users"),
        api<{ teachers: TeacherAssign[]; allClasses: string[] }>(
          "/api/teacher-classes"
        ),
        api<{ classes: string[] }>("/api/students"),
      ]);
      setIsAdmin(me.user.role === "admin");
      setSettings({
        school_name: s.settings.school_name ?? "",
        school_address: s.settings.school_address ?? "",
        school_principal: s.settings.school_principal ?? "",
        school_year: s.settings.school_year ?? "",
        app_title: s.settings.app_title ?? "TKA SIMULATOR",
        logo_url: s.settings.logo_url ?? "",
        // Belum pernah diatur -> tampilkan sub judul bawaan di form;
        // sudah diatur lalu dikosongkan -> tetap kosong.
        sub_title: s.settings.sub_title ?? DEFAULT_SUB_TITLE,
      });
      setLogoPreviewError(false);
      setAiKeyConfigured(s.settings.gemini_api_key_configured === "true");
      setAiModel(s.settings.gemini_model ?? "");
      setAiKey("");
      setUsers(u.users);
      try {
        const sc = await api<{ schools: { id: number; name: string; address: string; student_count: number; teacher_name: string | null }[] }>("/api/schools");
        setSchools(sc.schools);
      } catch { /* sekolah lama tanpa tabel schools */ }
      setTeachers(t.teachers);
      setAllClasses(t.allClasses);
      setAllClasses((prev) => [...new Set([...prev, ...st.classes])].sort());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat data.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openAdd() {
    setFName("");
    setFUsername("");
    setFPassword("");
    setFRole("guru");
    setFSchoolId("");
    setFClasses([]);
    setFNewClass("");
    setModal({});
  }

  function openEdit(u: StaffUser) {
    setFName(u.name);
    setFUsername(u.username);
    setFPassword("");
    setFRole(u.role);
    setFSchoolId(u.school_id ? String(u.school_id) : "");
    setFClasses(u.classes);
    setFNewClass("");
    setModal({ editId: u.id });
  }

  function toggleClass(c: string) {
    setFClasses((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
    );
  }

  function addClassToForm() {
    const c = fNewClass.trim();
    if (!c) return;
    if (!allClasses.includes(c)) setAllClasses((prev) => [...prev, c].sort());
    if (!fClasses.includes(c)) setFClasses((prev) => [...prev, c]);
    setFNewClass("");
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      await api("/api/settings", { method: "PUT", body: JSON.stringify(settings) });
      setMsg("Profil sekolah disimpan.");
      // Beri tahu AppShell (sidebar semua halaman) supaya judul baru
      // langsung tampil tanpa reload penuh.
      window.dispatchEvent(new Event("app-title-changed"));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan.");
    } finally {
      setBusy(false);
    }
  }

  async function saveAiKey(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      // Kunci hanya dikirim bila diisi — menyimpan model saja tidak boleh
      // menghapus kunci yang sudah ada.
      const body: Record<string, string> = { gemini_model: aiModel };
      if (aiKey.trim()) body.gemini_api_key = aiKey;
      await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify(body),
      });
      setMsg(
        "Pengaturan AI disimpan." +
          (aiKey.trim()
            ? " Kunci API baru disimpan. Guru kini bisa memakai Buat Soal dengan AI."
            : aiKeyConfigured
              ? " Kunci API lama tetap dipakai."
              : "")
      );
      setAiKeyConfigured((prev) => prev || aiKey.trim().length > 0);
      setAiKey("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan pengaturan AI.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAiKey() {
    if (
      !window.confirm(
        "Hapus kunci API Gemini? Fitur Buat Soal dengan AI akan nonaktif sampai kunci baru diisi."
      )
    )
      return;
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify({ gemini_api_key: "" }),
      });
      setAiKeyConfigured(false);
      setAiKey("");
      setMsg("Kunci API Gemini dihapus. Fitur Buat Soal dengan AI tidak aktif.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menghapus kunci API.");
    } finally {
      setBusy(false);
    }
  }

  async function saveUser(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    if (fRole === "guru" && fClasses.length === 0) {
      setErr("Guru wajib memiliki minimal satu kelas yang diampu.");
      return;
    }
    setBusy(true);
    try {
      if (modal?.editId) {
        await api(`/api/users/${modal.editId}`, {
          method: "PUT",
          body: JSON.stringify({
            name: fName,
            role: fRole,
            password: fPassword || undefined,
            school_id: fRole === "guru" && fSchoolId ? Number(fSchoolId) : null,
            classes: fRole === "guru" ? fClasses : [],
          }),
        });
        setMsg("Petugas diperbarui.");
      } else {
        await api("/api/users", {
          method: "POST",
          body: JSON.stringify({
            name: fName,
            username: fUsername,
            password: fPassword,
            role: fRole,
            school_id: fRole === "guru" && fSchoolId ? Number(fSchoolId) : undefined,
            classes: fRole === "guru" ? fClasses : [],
          }),
        });
        setMsg("Petugas ditambahkan.");
      }
      setModal(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan petugas.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteUser(id: number, name: string) {
    if (!confirm(`Hapus petugas "${name}"?`)) return;
    setErr("");
    try {
      await api(`/api/users/${id}`, { method: "DELETE" });
      setMsg("Petugas dihapus.");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menghapus.");
    }
  }

  function toggleAssign(userId: number, c: string) {
    const cur = assignEdits[userId] ?? teachers.find((t) => t.id === userId)?.classes ?? [];
    const next = cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c];
    setAssignEdits((prev) => ({ ...prev, [userId]: next }));
  }

  async function saveAssign(userId: number) {
    const classes = assignEdits[userId] ?? [];
    if (classes.length === 0) {
      setErr("Guru wajib memiliki minimal satu kelas.");
      return;
    }
    setErr("");
    setMsg("");
    try {
      await api("/api/teacher-classes", {
        method: "POST",
        body: JSON.stringify({ userId, classes }),
      });
      setMsg("Penugasan kelas disimpan.");
      setAssignEdits((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan penugasan.");
    }
  }

  function addNewClassName() {
    const c = newClassName.trim();
    if (!c) return;
    if (!allClasses.includes(c)) setAllClasses((prev) => [...prev, c].sort());
    setNewClassName("");
    setMsg(`Nama kelas "${c}" ditambahkan ke daftar pilihan.`);
  }

  async function checkImpact() {
    if (!renameFrom) return;
    setErr("");
    setImpact(null);
    try {
      const d = await api<{
        students: number;
        assignments: number;
        schedules: number;
      }>(`/api/rename-rombel?from=${encodeURIComponent(renameFrom)}`);
      setImpact(d);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memeriksa dampak.");
    }
  }

  async function doRename() {
    const to = renameTo === "__baru__" ? renameToNew.trim() : renameTo;
    if (!renameFrom || !to) {
      setErr("Pilih nama lama dan nama tujuan.");
      return;
    }
    if (!confirm(`Satukan "${renameFrom}" ke "${to}"?`)) return;
    setErr("");
    setMsg("");
    try {
      const d = await api<{
        studentsUpdated: number;
        assignmentsUpdated: number;
        schedulesUpdated: number;
      }>("/api/rename-rombel", {
        method: "POST",
        body: JSON.stringify({ from: renameFrom, to }),
      });
      setMsg(
        `Disatukan: ${d.studentsUpdated} siswa, ${d.assignmentsUpdated} penugasan, ${d.schedulesUpdated} jadwal dipindah ke "${to}".`
      );
      setImpact(null);
      setRenameFrom("");
      setRenameTo("");
      setRenameToNew("");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyatukan nama kelas.");
    }
  }

  async function loadStudentLogins(schoolFilter: string) {
    try {
      const q = schoolFilter ? `?schoolId=${encodeURIComponent(schoolFilter)}` : "";
      const d = await api<{ studentLogins: StudentLogin[] }>(`/api/student-logins${q}`);
      setStudentLogins(d.studentLogins);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat data siswa yang login.");
    }
  }

  function openSiswaLoginTab() {
    setPetugasTab("siswa-login");
    loadStudentLogins(loginSchoolFilter);
  }

  async function saveEditSchool(e: React.FormEvent) {
    e.preventDefault();
    if (!editSchool) return;
    setErr("");
    setMsg("");
    try {
      await api(`/api/schools/${editSchool.id}`, {
        method: "PUT",
        body: JSON.stringify({ name: editSchool.name, address: editSchool.address }),
      });
      setMsg("Sekolah diperbarui.");
      setEditSchool(null);
      await load();
    } catch (er) {
      setErr(er instanceof Error ? er.message : "Gagal mengubah sekolah.");
    }
  }

  async function deleteSchool(sch: { id: number; name: string; student_count: number; teacher_name: string | null }) {
    if (
      !confirm(
        `Hapus sekolah "${sch.name}"?\n\nSekolah hanya bisa dihapus bila sudah tidak punya siswa, guru, paket, dan jadwal. Bila masih ada data terkait, penghapusan akan ditolak dan datanya tidak ikut terhapus.`
      )
    )
      return;
    setErr("");
    setMsg("");
    try {
      await api(`/api/schools/${sch.id}`, { method: "DELETE" });
      setMsg(`Sekolah "${sch.name}" dihapus.`);
      if (editSchool?.id === sch.id) setEditSchool(null);
      await load();
    } catch (er) {
      setErr(er instanceof Error ? er.message : "Gagal menghapus sekolah.");
    }
  }

  return (
    <div>
      <h2>Data Sekolah &amp; Pengguna — {settings.app_title || "TKA SIMULATOR"}</h2>
      {isAdmin && (
        <div className="card">
          <h3>Sekolah (TKA v2 — 1 guru = 1 sekolah, Kelas VI, ~38 sekolah)</h3>
          <div className="table-wrap">
            <table className="school-table">
              <thead><tr><th>Sekolah</th><th>Guru</th><th>Siswa</th><th>Tetapkan Guru</th><th>Aksi</th></tr></thead>
              <tbody>
                {schools.map((s) => (
                  <tr key={s.id}>
                    <td className="wrap">{s.name}</td>
                    <td className="wrap">{s.teacher_name ?? "—"}</td>
                    <td>{s.student_count}</td>
                    <td>
                      <div className="assign-teacher">
                        <select className="input" value={assignSchool[s.id] ?? ""} onChange={(e) => setAssignSchool({ ...assignSchool, [s.id]: e.target.value })}>
                          <option value="">Pilih guru…</option>
                          {teachers.map((g) => (<option key={g.id} value={g.id}>{g.name} ({g.username})</option>))}
                        </select>
                        <button className="btn btn-sm" disabled={!assignSchool[s.id]} onClick={async () => { try { await api(`/api/users/${assignSchool[s.id]}`, { method: "PUT", body: JSON.stringify({ school_id: s.id }) }); setMsg("Guru ditetapkan ke sekolah."); await load(); } catch (e) { setErr(e instanceof Error ? e.message : "Gagal menetapkan guru."); } }}>Tetapkan</button>
                      </div>
                    </td>
                    <td className="school-actions">
                      <div className="btn-row">
                        <button className="btn btn-sm" onClick={() => setEditSchool({ id: s.id, name: s.name, address: s.address ?? "" })}>Ubah</button>
                        <button className="btn btn-sm btn-danger" onClick={() => deleteSchool(s)}>Hapus</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {editSchool && (
            <form className="form-inline mt" onSubmit={saveEditSchool}>
              <div className="form-row"><label>Nama Sekolah</label><input className="input" value={editSchool.name} onChange={(e) => setEditSchool({ ...editSchool, name: e.target.value })} required /></div>
              <div className="form-row"><label>Alamat</label><input className="input" value={editSchool.address} onChange={(e) => setEditSchool({ ...editSchool, address: e.target.value })} /></div>
              <button className="btn btn-primary" type="submit">Simpan Sekolah</button>
              <button className="btn" type="button" onClick={() => setEditSchool(null)}>Batal</button>
            </form>
          )}
          <form className="form-inline mt" onSubmit={async (e) => { e.preventDefault(); try { await api("/api/schools", { method: "POST", body: JSON.stringify({ name: newSchoolName, address: newSchoolAddress }) }); setNewSchoolName(""); setNewSchoolAddress(""); setMsg("Sekolah dibuat."); await load(); } catch (er) { setErr(er instanceof Error ? er.message : "Gagal membuat sekolah."); } }}>
            <div className="form-row"><label>Nama Sekolah Baru</label><input className="input" value={newSchoolName} onChange={(e) => setNewSchoolName(e.target.value)} placeholder="cth. SD Negeri 2 Talang" required /></div>
            <div className="form-row"><label>Alamat (opsional)</label><input className="input" value={newSchoolAddress} onChange={(e) => setNewSchoolAddress(e.target.value)} /></div>
            <button className="btn btn-primary" type="submit">Buat Sekolah</button>
          </form>
          <p className="hint">Guru yang ditetapkan ke sebuah sekolah hanya melihat siswa, paket, jadwal, dan hasil sekolah itu. Admin melihat semua sekolah.</p>
        </div>
      )}
      <p className="page-sub">Profil sekolah, akun petugas, dan penugasan kelas guru.</p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="card">
        <h3>Profil Sekolah</h3>
        <form onSubmit={saveSettings}>
          <div className="form-row">
            <label>Judul Aplikasi</label>
            <input
              className="input"
              value={settings.app_title}
              onChange={(e) => setSettings({ ...settings, app_title: e.target.value })}
              maxLength={100}
              placeholder="TKA SIMULATOR"
            />
            <p className="hint">
              Tampil di halaman login dan di semua halaman pengguna. Setelah
              disimpan, judul baru langsung terlihat semua pengguna.
            </p>
          </div>
          <div className="form-row">
            <label>Link URL Logo (ukuran 1:1 / persegi)</label>
            <input
              className="input"
              value={settings.logo_url}
              onChange={(e) => { setSettings({ ...settings, logo_url: e.target.value }); setLogoPreviewError(false); }}
              maxLength={1000}
              placeholder="https://…/logo.png"
              inputMode="url"
            />
            <p className="hint">
              Tempel link gambar logo persegi (1:1), misalnya dari Supabase
              Storage. Urutan tampilnya: judul, logo, lalu sub judul di
              bawah logo, di panel samping dan halaman login. Kosongkan
              bila tidak memakai logo.
            </p>
          </div>
          <div className="form-row">
            <label>Sub Judul</label>
            <input
              className="input"
              value={settings.sub_title}
              onChange={(e) => setSettings({ ...settings, sub_title: e.target.value })}
              maxLength={100}
              placeholder="cth. KKKS Kecamatan Rejoso"
            />
            <p className="hint">
              Teks kecil di bawah logo, di panel samping dan halaman login.
              Setelah disimpan, sub judul baru langsung terlihat semua
              pengguna. Kosongkan bila tidak ingin menampilkan sub judul.
            </p>
            <div className="brand-preview">
              <div className="brand-preview-title">{settings.app_title.trim() || "TKA SIMULATOR"}</div>
              {settings.logo_url.trim() && !logoPreviewError && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="logo-preview"
                  src={settings.logo_url.trim()}
                  alt="Pratinjau logo"
                  onError={() => setLogoPreviewError(true)}
                />
              )}
              {settings.logo_url.trim() && logoPreviewError && (
                <p className="hint">Pratinjau logo gagal dimuat — periksa link logonya.</p>
              )}
              {settings.sub_title.trim() && (
                <div className="brand-preview-sub">{settings.sub_title.trim()}</div>
              )}
            </div>
            <p className="hint">Pratinjau tampilan: judul, logo, sub judul.</p>
          </div>
          <div className="form-inline">
            <div className="form-row">
              <label>Nama Sekolah</label>
              <input
                className="input"
                value={settings.school_name}
                onChange={(e) => setSettings({ ...settings, school_name: e.target.value })}
              />
            </div>
            <div className="form-row">
              <label>Tahun Ajaran</label>
              <input
                className="input"
                value={settings.school_year}
                onChange={(e) => setSettings({ ...settings, school_year: e.target.value })}
              />
            </div>
          </div>
          <div className="form-row">
            <label>Alamat</label>
            <input
              className="input"
              value={settings.school_address}
              onChange={(e) => setSettings({ ...settings, school_address: e.target.value })}
            />
          </div>
          <div className="form-row">
            <label>Kepala Sekolah</label>
            <input
              className="input"
              value={settings.school_principal}
              onChange={(e) => setSettings({ ...settings, school_principal: e.target.value })}
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            Simpan Profil
          </button>
        </form>
      </div>

      {isAdmin && (
        <div className="card">
          <h3>Kunci API Gemini (Buat Soal dengan AI)</h3>
          <p className="muted">
            Kunci ini dipakai server untuk membuat soal dengan AI (Google
            Gemini). Guru hanya bisa melihat apakah kunci sudah diatur — isi
            kuncinya tidak pernah ditampilkan kepada mereka. Di Vercel, kunci
            juga bisa diisi lewat variabel environment{" "}
            <code>GEMINI_API_KEY</code> (lebih diutamakan bila ada).
          </p>
          <p>
            Status:{" "}
            <span
              className={`badge ${aiKeyConfigured ? "badge-green" : "badge-amber"}`}
            >
              {aiKeyConfigured ? "Sudah diatur" : "Belum diatur"}
            </span>
          </p>
          <form onSubmit={saveAiKey}>
            <div className="form-row">
              <label>Model Gemini</label>
              <input
                type="text"
                className="input"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                placeholder="gemini-3.8-flash (bawaan)"
                autoComplete="off"
              />
            </div>
            <p className="hint">
              Model yang dipakai untuk membuat soal. Bila Google mempensiunkan
              sebuah model, ganti namanya di sini — tidak perlu deploy ulang.
              Kosongkan untuk kembali ke model bawaan (
              <code>gemini-3.8-flash</code>). Model lain yang berlaku saat ini
              misalnya <code>gemini-3.5-flash-lite</code>.
            </p>
            <div className="form-row">
              <label>Kunci API Gemini</label>
              <input
                type="password"
                className="input"
                value={aiKey}
                onChange={(e) => setAiKey(e.target.value)}
                placeholder={
                  aiKeyConfigured
                    ? "Isi kunci baru untuk mengganti (kosongkan bila tidak mengubah kunci)"
                    : "Tempel kunci API Gemini di sini"
                }
                autoComplete="off"
              />
            </div>
            <p className="hint">
              Kunci gratis bisa didapat di{" "}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
              >
                Google AI Studio
              </a>{" "}
              (masuk dengan akun Google → Create API key).
            </p>
            <div className="btn-row">
              <button className="btn btn-primary" type="submit" disabled={busy}>
                Simpan Pengaturan AI
              </button>
              {aiKeyConfigured && (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={deleteAiKey}
                  disabled={busy}
                >
                  Hapus Kunci
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <div className="btn-row mb" role="tablist" aria-label="Akun Petugas dan Data Siswa yang Login">
          <button
            type="button"
            role="tab"
            aria-selected={petugasTab === "petugas"}
            className={`btn${petugasTab === "petugas" ? " btn-primary" : ""}`}
            onClick={() => setPetugasTab("petugas")}
          >
            Akun Petugas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={petugasTab === "siswa-login"}
            className={`btn${petugasTab === "siswa-login" ? " btn-primary" : ""}`}
            onClick={openSiswaLoginTab}
          >
            Data Siswa yang Login
          </button>
        </div>

        {petugasTab === "petugas" ? (
          <>
            <h3>Akun Petugas</h3>
            <p className="hint">
              Hanya akun admin dan guru/sekolah. Siswa yang pernah login tidak
              tampil di sini — lihat tab Data Siswa yang Login.
            </p>
            <button className="btn btn-primary mb" onClick={openAdd}>
              + Tambah Petugas
            </button>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Username</th>
                    <th>Nama Sekolah</th>
                    <th>Kelas</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.name}</td>
                      <td>@{u.username}</td>
                      <td>
                        {u.role === "admin"
                          ? "Semua sekolah"
                          : u.school_name ?? "— (belum ditetapkan)"}
                      </td>
                      <td>{u.classes.join(", ") || "—"}</td>
                      <td>
                        <div className="btn-row">
                          <button className="btn btn-sm" onClick={() => openEdit(u)}>
                            Ubah
                          </button>
                          <button
                            className="btn btn-sm btn-danger"
                            onClick={() => deleteUser(u.id, u.name)}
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
          </>
        ) : (
          <>
            <h3>Data Siswa yang Login</h3>
            <p className="hint">
              Siswa yang pernah masuk dengan nama + kelas. Akun ini dibuat
              otomatis saat siswa pertama kali login dan terpisah dari Akun
              Petugas.
            </p>
            <div className="form-row">
              <label>Filter Nama Sekolah</label>
              <select
                className="select"
                value={loginSchoolFilter}
                onChange={(e) => {
                  setLoginSchoolFilter(e.target.value);
                  loadStudentLogins(e.target.value);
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
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nama Siswa</th>
                    <th>No. Peserta</th>
                    <th>Nama Sekolah</th>
                    <th>Rombel</th>
                    <th>Status</th>
                    <th>Pertama Login</th>
                  </tr>
                </thead>
                <tbody>
                  {studentLogins.map((sl) => (
                    <tr key={sl.user_id}>
                      <td>{sl.name}</td>
                      <td>{sl.nis ?? "—"}</td>
                      <td>{sl.school_name ?? "—"}</td>
                      <td>{sl.rombel ?? "—"}</td>
                      <td>
                        {sl.locked ? (
                          <span className="badge badge-red">Dikunci</span>
                        ) : (
                          <span className="badge badge-green">Aktif</span>
                        )}
                      </td>
                      <td>{formatDateTime(sl.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {studentLogins.length === 0 && (
              <p className="muted mt">
                Belum ada siswa yang login untuk filter sekolah ini.
              </p>
            )}
          </>
        )}
      </div>

      <div className="card">
        <h3>Penugasan Kelas Guru</h3>
        <p className="muted">
          Centang kelas yang diampu tiap guru. Guru hanya melihat siswa, monitoring,
          dan nilai dari kelasnya.
        </p>
        {teachers.length === 0 && <p className="muted">Belum ada akun guru.</p>}
        {teachers.map((t) => {
          const cur = assignEdits[t.id] ?? t.classes;
          const dirty = JSON.stringify(cur) !== JSON.stringify(t.classes);
          return (
            <div key={t.id} style={{ marginBottom: 16 }}>
              <strong>
                {t.name} <span className="muted">(@{t.username})</span>
              </strong>
              <div className="checks mt">
                {allClasses.map((c) => (
                  <label key={c}>
                    <input
                      type="checkbox"
                      checked={cur.includes(c)}
                      onChange={() => toggleAssign(t.id, c)}
                    />
                    {c}
                  </label>
                ))}
              </div>
              <button
                className="btn btn-sm mt"
                disabled={!dirty || cur.length === 0}
                onClick={() => saveAssign(t.id)}
              >
                Simpan Penugasan
              </button>
            </div>
          );
        })}
        <div className="form-inline mt">
          <div className="form-row">
            <label>Tambah Nama Kelas Baru</label>
            <input
              className="input"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              placeholder="cth. XII-IPA-2"
            />
          </div>
          <button className="btn" onClick={addNewClassName}>
            Tambah Kelas
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Satukan / Ganti Nama Kelas</h3>
        <p className="muted">
          Untuk menyatukan nama kelas yang dobel (mis. &quot;V&quot; dan &quot;Kelas V&quot;)
          atau mengganti nama rombel di semua data sekaligus.
        </p>
        <div className="form-inline">
          <div className="form-row">
            <label>Nama Lama</label>
            <select
              className="select"
              value={renameFrom}
              onChange={(e) => {
                setRenameFrom(e.target.value);
                setImpact(null);
              }}
            >
              <option value="">— Pilih —</option>
              {allClasses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label>Nama Tujuan</label>
            <select
              className="select"
              value={renameTo}
              onChange={(e) => setRenameTo(e.target.value)}
            >
              <option value="">— Pilih —</option>
              {allClasses
                .filter((c) => c !== renameFrom)
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              <option value="__baru__">+ Nama baru…</option>
            </select>
          </div>
          {renameTo === "__baru__" && (
            <div className="form-row">
              <label>Nama Baru</label>
              <input
                className="input"
                value={renameToNew}
                onChange={(e) => setRenameToNew(e.target.value)}
                placeholder="cth. Kelas V"
              />
            </div>
          )}
          <button className="btn" onClick={checkImpact} disabled={!renameFrom}>
            Periksa Dampak
          </button>
        </div>
        {impact && (
          <div className="mt">
            <p>
              Menyatukan <strong>{renameFrom}</strong> akan memindahkan{" "}
              <strong>{impact.students} siswa</strong>,{" "}
              <strong>{impact.assignments} penugasan guru</strong>, dan{" "}
              <strong>{impact.schedules} jadwal</strong>.
            </p>
            <button className="btn btn-primary" onClick={doRename}>
              Satukan Sekarang
            </button>
          </div>
        )}
      </div>

      {modal && (
        <div className="modal-overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{modal.editId ? "Ubah Petugas" : "Tambah Petugas"}</h3>
            <form onSubmit={saveUser}>
              <div className="form-row">
                <label>Nama Lengkap</label>
                <input
                  className="input"
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  required
                />
              </div>
              <div className="form-row">
                <label>Username</label>
                <input
                  className="input"
                  value={fUsername}
                  onChange={(e) => setFUsername(e.target.value)}
                  disabled={!!modal.editId}
                  required
                />
              </div>
              <div className="form-row">
                <label>Kata Sandi {modal.editId && "(kosongkan jika tidak diganti)"}</label>
                <input
                  type="password"
                  className="input"
                  value={fPassword}
                  onChange={(e) => setFPassword(e.target.value)}
                  required={!modal.editId}
                />
              </div>
              <div className="form-row">
                <label>Peran</label>
                <select
                  className="select"
                  value={fRole}
                  onChange={(e) => {
                    setFRole(e.target.value);
                    setFClasses([]);
                  }}
                >
                  <option value="guru">Guru</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              {fRole === "guru" && (
                <div className="form-row">
                  <label>Nama Sekolah</label>
                  <select
                    className="select"
                    value={fSchoolId}
                    onChange={(e) => setFSchoolId(e.target.value)}
                  >
                    <option value="">— Belum ditetapkan —</option>
                    {schools.map((sch) => (
                      <option key={sch.id} value={sch.id}>
                        {sch.name}
                      </option>
                    ))}
                  </select>
                  <p className="hint">
                    Satu guru = satu sekolah. Guru hanya melihat siswa dan
                    hasil sekolahnya.
                  </p>
                </div>
              )}
              {fRole === "guru" && (
                <div className="form-row">
                  <label>Kelas yang Diampu</label>
                  <div className="checks">
                    {allClasses.map((c) => (
                      <label key={c}>
                        <input
                          type="checkbox"
                          checked={fClasses.includes(c)}
                          onChange={() => toggleClass(c)}
                        />
                        {c}
                      </label>
                    ))}
                  </div>
                  <div className="form-inline mt">
                    <div className="form-row">
                      <input
                        className="input"
                        value={fNewClass}
                        onChange={(e) => setFNewClass(e.target.value)}
                        placeholder="Nama kelas baru"
                      />
                    </div>
                    <button type="button" className="btn btn-sm" onClick={addClassToForm}>
                      + Tambah
                    </button>
                  </div>
                  <p className="hint">
                    Pilih minimal satu kelas. Guru hanya melihat siswa dan nilai dari
                    kelas yang diampu.
                  </p>
                </div>
              )}
              <div className="btn-row">
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={busy || (fRole === "guru" && fClasses.length === 0)}
                >
                  Simpan Petugas
                </button>
                <button type="button" className="btn" onClick={() => setModal(null)}>
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
