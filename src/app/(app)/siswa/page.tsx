"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

interface Student {
  id: number;
  name: string;
  nis: string;
  rombel: string;
  room: string | null;
  school_id: number | null;
  school_name: string | null;
  locked: boolean;
  has_account: boolean;
}

interface SchoolOption {
  id: number;
  name: string;
}

interface Schedule {
  id: number;
  title: string;
  rombel: string;
  token: string;
  status: string;
}

export default function SiswaPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<string[]>([]);
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [schoolFilter, setSchoolFilter] = useState("");
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isGuru, setIsGuru] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // Guru boleh tambah/ubah siswa dan mengaktifkan/menonaktifkan akun
  // siswa di kelasnya sendiri (hapus tetap admin). Server memeriksa
  // lagi kelasnya — UI di sini hanya menampilkan tombolnya.
  const canManage = isAdmin || isGuru;

  const [fName, setFName] = useState("");
  const [fNis, setFNis] = useState("");
  const [fSchoolId, setFSchoolId] = useState("");
  // Rombel lama siswa yang sedang diubah dipertahankan apa adanya
  // (form sekarang memilih Nama Sekolah, bukan Rombel/Kelas).
  const [editRombel, setEditRombel] = useState("");
  const [fRoom, setFRoom] = useState("");
  const [editId, setEditId] = useState<number | null>(null);

  async function load(filter: string = schoolFilter) {
    try {
      // Panggilan independen — kirim serentak, bukan berurutan.
      const q = filter ? `?schoolId=${encodeURIComponent(filter)}` : "";
      const [me, s, j, sc] = await Promise.all([
        api<{ user: { role: string; schoolId?: number | null } }>("/api/me"),
        api<{ students: Student[]; classes: string[] }>(`/api/students${q}`),
        api<{ schedules: Schedule[] }>("/api/schedules"),
        // Admin: semua sekolah. Guru: hanya sekolahnya sendiri (server).
        api<{ schools: SchoolOption[] }>("/api/schools").catch(() => ({ schools: [] })),
      ]);
      setIsAdmin(me.user.role === "admin");
      setIsGuru(me.user.role === "guru");
      setStudents(s.students);
      setClasses(s.classes);
      setSchedules(j.schedules);
      setSchools(sc.schools ?? []);
      // Guru: Nama Sekolah otomatis sekolahnya sendiri.
      if (me.user.role === "guru" && me.user.schoolId) {
        setFSchoolId((prev) => prev || String(me.user.schoolId));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal memuat data.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  function tokenFor(rombel: string): string {
    const s = schedules.find((x) => x.rombel === rombel && x.status === "active");
    return s ? s.token : "—";
  }

  function resetForm() {
    setFName("");
    setFNis("");
    if (!isGuru) setFSchoolId("");
    setEditRombel("");
    setFRoom("");
    setEditId(null);
  }

  async function saveStudent(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    if (!fName.trim()) {
      setErr("Nama siswa wajib diisi.");
      return;
    }
    if (!fSchoolId) {
      setErr("Nama sekolah wajib dipilih.");
      return;
    }
    try {
      if (editId) {
        await api(`/api/students/${editId}`, {
          method: "PUT",
          body: JSON.stringify({
            name: fName,
            nis: fNis,
            // Rombel lama dipertahankan; yang diubah adalah sekolahnya.
            rombel: editRombel || undefined,
            school_id: Number(fSchoolId),
            room: fRoom,
          }),
        });
        setMsg("Data siswa diperbarui.");
      } else {
        await api("/api/students", {
          method: "POST",
          body: JSON.stringify({
            name: fName,
            nis: fNis,
            school_id: Number(fSchoolId),
            room: fRoom,
          }),
        });
        setMsg("Siswa ditambahkan.");
      }
      resetForm();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan siswa.");
    }
  }

  function startEdit(s: Student) {
    setEditId(s.id);
    setFName(s.name);
    setFNis(s.nis);
    setFSchoolId(s.school_id ? String(s.school_id) : "");
    setEditRombel(s.rombel);
    setFRoom(s.room ?? "");
  }

  async function toggleLock(s: Student) {
    setErr("");
    setMsg("");
    try {
      await api("/api/monitoring", {
        method: "POST",
        body: JSON.stringify({ action: s.locked ? "unlock" : "lock", studentId: s.id }),
      });
      setMsg(
        s.locked
          ? `Akun ${s.name} diaktifkan kembali.`
          : `Akun ${s.name} dinonaktifkan.`
      );
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal mengubah status siswa.");
    }
  }

  async function deleteStudent(id: number, name: string) {
    if (!confirm(`Hapus siswa "${name}" beserta akunnya?`)) return;
    try {
      await api(`/api/students/${id}`, { method: "DELETE" });
      setMsg("Siswa dihapus.");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menghapus siswa.");
    }
  }

  return (
    <div>
      <h2>Data Siswa &amp; Kartu Ujian</h2>
      <p className="page-sub">
        Daftar siswa sesuai sekolah yang Anda lihat. Kartu ujian memuat token jadwal
        aktif kelasnya.
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      {canManage && (
        <div className="card">
          <h3>{editId ? "Ubah Siswa" : "Tambah Siswa"}</h3>
          <form onSubmit={saveStudent}>
            <div className="form-grid-4">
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
                <label>No. Peserta (kosongkan = otomatis)</label>
                <input
                  className="input"
                  value={fNis}
                  onChange={(e) => setFNis(e.target.value)}
                  placeholder="cth. P-0001"
                />
              </div>
              <div className="form-row">
                <label>Nama Sekolah</label>
                <select
                  className="select"
                  value={fSchoolId}
                  onChange={(e) => setFSchoolId(e.target.value)}
                  required
                  disabled={isGuru}
                >
                  <option value="">— Pilih sekolah —</option>
                  {schools.map((sch) => (
                    <option key={sch.id} value={sch.id}>
                      {sch.name}
                    </option>
                  ))}
                </select>
                {isGuru && (
                  <p className="hint">Sekolah Anda sendiri (satu guru = satu sekolah).</p>
                )}
              </div>
              <div className="form-row">
                <label>Ruang (opsional)</label>
                <input
                  className="input"
                  value={fRoom}
                  onChange={(e) => setFRoom(e.target.value)}
                />
              </div>
            </div>
            <div className="btn-row mt">
              <button className="btn btn-primary" type="submit">
                {editId ? "Simpan Perubahan" : "Tambah Siswa"}
              </button>
              {editId && (
                <button type="button" className="btn" onClick={resetForm}>
                  Batal
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <h3>Daftar Siswa ({students.length})</h3>
        {isAdmin && (
          <div className="form-row">
            <label>Filter Nama Sekolah</label>
            <select
              className="select"
              value={schoolFilter}
              onChange={(e) => {
                setSchoolFilter(e.target.value);
                load(e.target.value);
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
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama</th>
                <th>No. Peserta</th>
                <th>Nama Sekolah</th>
                <th>Rombel</th>
                <th>Ruang</th>
                <th>Status</th>
                {canManage && <th>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{s.nis}</td>
                  <td>{s.school_name ?? "—"}</td>
                  <td>{s.rombel}</td>
                  <td>{s.room ?? "—"}</td>
                  <td>
                    {s.locked ? (
                      <span className="badge badge-red">Dikunci</span>
                    ) : (
                      <span className="badge badge-green">Aktif</span>
                    )}
                  </td>
                  {canManage && (
                    <td>
                      <div className="btn-row">
                        <button className="btn btn-sm" onClick={() => startEdit(s)}>
                          Ubah
                        </button>
                        <button
                          className="btn btn-sm"
                          disabled={!s.has_account}
                          title={
                            s.has_account
                              ? ""
                              : "Siswa belum pernah login — belum ada akun untuk dikunci."
                          }
                          onClick={() => toggleLock(s)}
                        >
                          {s.locked ? "Aktifkan" : "Nonaktifkan"}
                        </button>
                        {isAdmin && (
                          <button
                            className="btn btn-sm btn-danger"
                            onClick={() => deleteStudent(s.id, s.name)}
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Kartu Ujian</h3>
        <button className="btn mb no-print" onClick={() => window.print()}>
          Cetak Kartu
        </button>
        <div className="exam-cards">
          {students.map((s) => (
            <div key={s.id} className="exam-card">
              <h4>{s.name}</h4>
              <div>
                Kelas {s.rombel}
                {s.room ? ` • Ruang ${s.room}` : ""}
              </div>
              <div className="mt">
                Token ujian: <span className="token">{tokenFor(s.rombel)}</span>
              </div>
              <div className="hint">Masuk dengan nama dan kelas, lalu token ujian.</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
