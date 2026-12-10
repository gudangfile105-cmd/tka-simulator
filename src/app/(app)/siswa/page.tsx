"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

interface Student {
  id: number;
  name: string;
  nis: string;
  rombel: string;
  room: string | null;
  locked: boolean;
  has_account: boolean;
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
  const [fRombel, setFRombel] = useState("");
  const [fRombelNew, setFRombelNew] = useState("");
  const [fRoom, setFRoom] = useState("");
  const [editId, setEditId] = useState<number | null>(null);

  async function load() {
    try {
      // Ketiga panggilan independen — kirim serentak, bukan berurutan.
      const [me, s, j] = await Promise.all([
        api<{ user: { role: string } }>("/api/me"),
        api<{ students: Student[]; classes: string[] }>("/api/students"),
        api<{ schedules: Schedule[] }>("/api/schedules"),
      ]);
      setIsAdmin(me.user.role === "admin");
      setIsGuru(me.user.role === "guru");
      setStudents(s.students);
      setClasses(s.classes);
      setSchedules(j.schedules);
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
    setFRombel("");
    setFRombelNew("");
    setFRoom("");
    setEditId(null);
  }

  async function saveStudent(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    const rombel = fRombel === "__baru__" ? fRombelNew.trim() : fRombel;
    if (!fName.trim() || !rombel) {
      setErr("Nama dan rombel wajib diisi.");
      return;
    }
    try {
      if (editId) {
        await api(`/api/students/${editId}`, {
          method: "PUT",
          body: JSON.stringify({ name: fName, nis: fNis, rombel, room: fRoom }),
        });
        setMsg("Data siswa diperbarui.");
      } else {
        await api("/api/students", {
          method: "POST",
          body: JSON.stringify({ name: fName, nis: fNis, rombel, room: fRoom }),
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
    setFRombel(s.rombel);
    setFRombelNew("");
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
      <h2>2. Data Siswa &amp; Kartu Ujian</h2>
      <p className="page-sub">
        Daftar siswa sesuai kelas yang Anda lihat. Kartu ujian memuat token jadwal
        aktif kelasnya.
      </p>
      {err && <div className="error">{err}</div>}
      {msg && <div className="success">{msg}</div>}

      {canManage && (
        <div className="card">
          <h3>{editId ? "Ubah Siswa" : "Tambah Siswa"}</h3>
          <form onSubmit={saveStudent}>
            <div className="form-inline">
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
                  {/* Guru hanya boleh memilih kelas yang diampunya. */}
                  {!isGuru && <option value="__baru__">+ Kelas baru…</option>}
                </select>
              </div>
              {fRombel === "__baru__" && (
                <div className="form-row">
                  <label>Nama Kelas Baru</label>
                  <input
                    className="input"
                    value={fRombelNew}
                    onChange={(e) => setFRombelNew(e.target.value)}
                    placeholder="cth. X-C"
                  />
                </div>
              )}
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
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama</th>
                <th>No. Peserta</th>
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
