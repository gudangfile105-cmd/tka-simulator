import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { computeScore } from "@/lib/score";

export const dynamic = "force-dynamic";

/**
 * Siswa memulai ujian dengan token. Mengembalikan soal TANPA kunci jawaban.
 *
 * Satu kali per paket: siswa yang sudah menyelesaikan paket ini (di jadwal
 * mana pun) tidak bisa mengulang — start mengembalikan {finished, score}
 * dan halaman menampilkan layar "Ujian Sudah Selesai". Siswa yang masih
 * mengerjakan (in_progress) melanjutkan attempt yang sama dari perangkat
 * mana pun; jawaban yang sudah tersimpan ikut terbawa.
 */
export async function POST(req: Request) {
  const me = await requireUser(["siswa"]);
  if (me instanceof Response) return me;
  if (!me.studentId) {
    return NextResponse.json(
      { error: "Akun siswa ini belum terhubung ke data siswa." },
      { status: 400 }
    );
  }
  const body = await req.json();
  const token = String(body.token ?? "").trim().toUpperCase();
  if (!token) {
    return NextResponse.json({ error: "Token wajib diisi." }, { status: 400 });
  }
  const sc = await query<{
    id: number;
    package_id: number;
    title: string;
    rombel: string;
    duration_minutes: number;
    starts_at: string | null;
    ends_at: string | null;
    status: string;
    package_title: string;
  }>(
    `SELECT sc.id, sc.package_id, sc.title, sc.rombel, sc.duration_minutes,
            sc.starts_at, sc.ends_at, sc.status, p.title AS package_title
     FROM schedules sc JOIN packages p ON p.id = sc.package_id
     WHERE sc.token = $1`,
    [token]
  );
  const schedule = sc.rows[0];
  if (!schedule) {
    return NextResponse.json({ error: "Token tidak ditemukan." }, { status: 404 });
  }
  if (schedule.status !== "active") {
    return NextResponse.json({ error: "Jadwal ujian ini tidak aktif." }, { status: 400 });
  }
  if (schedule.rombel !== me.rombel) {
    return NextResponse.json(
      { error: `Ujian ini untuk kelas ${schedule.rombel}, bukan kelas Anda (${me.rombel ?? "—"}).` },
      { status: 403 }
    );
  }
  const now = new Date();
  if (schedule.starts_at && now < new Date(schedule.starts_at)) {
    return NextResponse.json({ error: "Ujian belum dimulai." }, { status: 400 });
  }
  if (schedule.ends_at && now > new Date(schedule.ends_at)) {
    return NextResponse.json({ error: "Waktu ujian sudah berakhir." }, { status: 400 });
  }

  // Attempt terbaru siswa ini untuk PAKET ini — di jadwal mana pun.
  // (Bukan per jadwal saja: paket yang sama bisa punya dua jadwal untuk
  // kelas yang sama, dan itu tetap satu kali pengerjaan.)
  const existing = await query<{
    id: number;
    status: string;
    answers: Record<string, number>;
    doubt: number[];
    score: number | null;
    started_at: string;
    schedule_id: number;
    att_duration: number;
    att_title: string;
  }>(
    `SELECT a.id, a.status, a.answers, a.doubt, a.score, a.started_at,
            a.schedule_id, sc.duration_minutes AS att_duration, sc.title AS att_title
     FROM attempts a JOIN schedules sc ON sc.id = a.schedule_id
     WHERE a.student_id = $1 AND sc.package_id = $2
     ORDER BY a.started_at DESC LIMIT 1`,
    [me.studentId, schedule.package_id]
  );
  const att = existing.rows[0];
  if (att && att.status === "finished") {
    return NextResponse.json({
      finished: true,
      score: att.score,
      scheduleTitle: schedule.title,
    });
  }

  let attemptId: number;
  let startedAt: Date;
  let answers: Record<string, number> = {};
  let doubt: number[] = [];
  let respTitle = schedule.title;
  let respDuration = schedule.duration_minutes;
  if (att && att.status === "in_progress") {
    // Ujian yang sudah lewat batas waktu tidak bisa dilanjutkan dari
    // perangkat mana pun: selesaikan otomatis dengan jawaban yang tersimpan.
    const deadline = new Date(
      new Date(att.started_at).getTime() + att.att_duration * 60 * 1000
    );
    if (now > deadline) {
      const qs = await query<{
        id: number;
        type: string;
        correct_index: number;
        answer: Record<string, unknown> | null;
        weight: number;
      }>(
        `SELECT q.id, q.type, q.correct_index, q.answer, q.weight FROM questions q
         JOIN schedules sc ON sc.package_id = q.package_id WHERE sc.id = $1`,
        [att.schedule_id]
      );
      const { score } = computeScore(qs.rows, att.answers ?? {});
      await query(
        `UPDATE attempts SET status = 'finished', score = $1, finished_at = NOW() WHERE id = $2`,
        [score, att.id]
      );
      return NextResponse.json({
        finished: true,
        score,
        scheduleTitle: schedule.title,
      });
    }
    attemptId = att.id;
    startedAt = new Date(att.started_at);
    answers = att.answers ?? {};
    doubt = att.doubt ?? [];
    respTitle = att.att_title;
    respDuration = att.att_duration;
  } else {
    // ON CONFLICT: dua ketukan "Mulai" bersamaan (atau dua tab/perangkat)
    // tidak boleh membuat dua attempt — yang kalah memakai attempt yang ada.
    const r = await query<{ id: number }>(
      `INSERT INTO attempts (student_id, schedule_id, status)
       VALUES ($1, $2, 'in_progress')
       ON CONFLICT (student_id, schedule_id) WHERE status = 'in_progress'
       DO NOTHING RETURNING id`,
      [me.studentId, schedule.id]
    );
    if (r.rows[0]) {
      attemptId = r.rows[0].id;
      startedAt = new Date();
    } else {
      const again = await query<{
        id: number;
        status: string;
        answers: Record<string, number>;
        doubt: number[];
        started_at: string;
        att_duration: number;
        att_title: string;
      }>(
        `SELECT a.id, a.status, a.answers, a.doubt, a.started_at,
                sc.duration_minutes AS att_duration, sc.title AS att_title
         FROM attempts a JOIN schedules sc ON sc.id = a.schedule_id
         WHERE a.student_id = $1 AND sc.package_id = $2 AND a.status = 'in_progress'
         ORDER BY a.started_at DESC LIMIT 1`,
        [me.studentId, schedule.package_id]
      );
      const won = again.rows[0];
      if (!won) {
        return NextResponse.json(
          { error: "Gagal memulai ujian. Coba lagi." },
          { status: 500 }
        );
      }
      attemptId = won.id;
      startedAt = new Date(won.started_at);
      answers = won.answers ?? {};
      doubt = won.doubt ?? [];
      respTitle = won.att_title;
      respDuration = won.att_duration;
    }
  }

  // Posisi gambar ikut dikirim; bila kolom image_position belum ada
  // (migrasi belum dijalankan), pakai "below" supaya ujian tetap jalan.
  let qs: {
    rows: {
      id: number;
      type: string;
      question_text: string;
      options: string[];
      weight: number;
      image_url: string | null;
      image_caption: string | null;
      image_position?: string;
      answer: Record<string, unknown> | null;
    }[];
  };
  try {
    qs = await query<{
      id: number;
      type: string;
      question_text: string;
      options: string[];
      weight: number;
      image_url: string | null;
      image_caption: string | null;
      image_position?: string;
      answer: Record<string, unknown> | null;
    }>(
      `SELECT id, type, question_text, options, weight, image_url, image_caption,
              COALESCE(image_position, 'below') AS image_position, answer
       FROM questions WHERE package_id = $1 ORDER BY sort_order, id`,
      [schedule.package_id]
    );
  } catch (e) {
    if (!(e instanceof Error) || !/image_position/.test(e.message)) throw e;
    qs = await query<{
      id: number;
      type: string;
      question_text: string;
      options: string[];
      weight: number;
      image_url: string | null;
      image_caption: string | null;
      image_position?: string;
      answer: Record<string, unknown> | null;
    }>(
      `SELECT id, type, question_text, options, weight, image_url, image_caption, answer
       FROM questions WHERE package_id = $1 ORDER BY sort_order, id`,
      [schedule.package_id]
    );
    qs.rows = qs.rows.map((q) => ({ ...q, image_position: "below" }));
  }
  const endsAt = new Date(startedAt.getTime() + respDuration * 60 * 1000);
  return NextResponse.json({
    attemptId,
    scheduleTitle: respTitle,
    packageTitle: schedule.package_title,
    durationMinutes: respDuration,
    endsAt: endsAt.toISOString(),
    questions: qs.rows
      // Baris lama "menjodohkan" bukan bentuk TKA — jangan kirim ke
      // siswa (dan jangan dinilai; computeScore juga mengabaikannya).
      .filter((q) => q.type !== "menjodohkan")
      .map((q) => {
        // Baris lama "benar_salah": jadikan PGK Kategori satu pernyataan
        // (pernyataannya adalah teks soal itu sendiri).
        if (q.type === "benar_salah") {
          return {
            id: q.id,
            type: "pgk_kategori",
            question_text: "Tentukan Benar atau Salah untuk pernyataan berikut!",
            options: [q.question_text],
            weight: q.weight,
            image_url: q.image_url,
            image_caption: q.image_caption,
            image_position: q.image_position ?? "below",
            category_pair: "benar_salah",
          };
        }
        const answer = q.answer ?? {};
        return {
          id: q.id,
          type: q.type,
          question_text: q.question_text,
          options: q.options,
          weight: q.weight,
          image_url: q.image_url,
          image_caption: q.image_caption,
          image_position: q.image_position ?? "below",
          category_pair:
            typeof answer.category_pair === "string" ? answer.category_pair : undefined,
        };
      }),
    answers,
    doubt,
  });
}
