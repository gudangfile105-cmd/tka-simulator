import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeePackage, visibleClasses } from "@/lib/scope";
import { isAnswerCorrect } from "@/lib/question-types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const me = await requireUser(["admin", "guru"]);
  if (me instanceof Response) return me;
  const classes = await visibleClasses(me);
  const packageId = new URL(req.url).searchParams.get("packageId");

  // Hasil + daftar paket independen — jalankan serentak.
  const resultsP = query<{
    id: number;
    student_name: string;
    nis: string;
    rombel: string;
    schedule_title: string;
    package_title: string;
    package_id: number;
    score: number | null;
    started_at: string;
    finished_at: string | null;
  }>(
    me.role === "admin"
      ? `SELECT a.id, s.name AS student_name, s.nis, s.rombel,
              sc.title AS schedule_title, p.title AS package_title, p.id AS package_id,
              a.score, a.started_at, a.finished_at
         FROM attempts a
         JOIN students s ON s.id = a.student_id
         JOIN schedules sc ON sc.id = a.schedule_id
         JOIN packages p ON p.id = sc.package_id
         WHERE a.status = 'finished'
         ORDER BY a.finished_at DESC`
      : `SELECT a.id, s.name AS student_name, s.nis, s.rombel,
              sc.title AS schedule_title, p.title AS package_title, p.id AS package_id,
              a.score, a.started_at, a.finished_at
         FROM attempts a
         JOIN students s ON s.id = a.student_id
         JOIN schedules sc ON sc.id = a.schedule_id
         JOIN packages p ON p.id = sc.package_id
         WHERE a.status = 'finished' AND s.rombel = ANY($1) AND s.school_id IS NOT DISTINCT FROM $2
         ORDER BY a.finished_at DESC`,
    me.role === "admin" ? [] : [classes, me.schoolId ?? null]
  );

  // Paket yang terlihat (untuk pemilih analisis butir soal).
  const pkgsP = query<{ id: number; title: string; owner_id: number | null; school_id: number | null }>(
    `SELECT id, title, owner_id, school_id FROM packages ORDER BY title`
  );
  const [results, pkgs] = await Promise.all([resultsP, pkgsP]);
  const visiblePackages = pkgs.rows.filter((p) => canSeePackage(me, p));

  let analysis = null;
  if (packageId) {
    const pid = Number(packageId);
    const pkg = visiblePackages.find((p) => p.id === pid);
    if (!pkg) {
      return NextResponse.json(
        { error: "Paket ini milik guru lain dan tidak dapat dianalisis." },
        { status: 403 }
      );
    }
    // Posisi gambar ikut dikirim; bila kolom belum ada, pakai "below".
    let qs: {
      rows: {
        id: number;
        type: string;
        question_text: string;
        options: string[];
        correct_index: number;
        answer: Record<string, unknown> | null;
        weight: number;
        image_url: string | null;
        image_caption: string | null;
        image_position?: string;
      }[];
    };
    try {
      qs = await query<{
        id: number;
        type: string;
        question_text: string;
        options: string[];
        correct_index: number;
        answer: Record<string, unknown> | null;
        weight: number;
        image_url: string | null;
        image_caption: string | null;
        image_position?: string;
      }>(
        `SELECT id, type, question_text, options, correct_index, answer, weight, image_url, image_caption,
                COALESCE(image_position, 'below') AS image_position
         FROM questions WHERE package_id = $1 ORDER BY sort_order, id`,
        [pid]
      );
    } catch (e) {
      if (!(e instanceof Error) || !/image_position/.test(e.message)) throw e;
      qs = await query<{
        id: number;
        type: string;
        question_text: string;
        options: string[];
        correct_index: number;
        answer: Record<string, unknown> | null;
        weight: number;
        image_url: string | null;
        image_caption: string | null;
        image_position?: string;
      }>(
        `SELECT id, type, question_text, options, correct_index, answer, weight, image_url, image_caption
         FROM questions WHERE package_id = $1 ORDER BY sort_order, id`,
        [pid]
      );
      qs.rows = qs.rows.map((q) => ({ ...q, image_position: "below" }));
    }
    const attempts = await query<{ answers: Record<string, unknown> }>(
      `SELECT a.answers FROM attempts a
       JOIN schedules sc ON sc.id = a.schedule_id
       WHERE sc.package_id = $1 AND a.status = 'finished'`,
      [pid]
    );
    analysis = {
      packageId: pid,
      totalAttempts: attempts.rows.length,
      items: qs.rows.map((q) => {
        let correct = 0;
        let answered = 0;
        const manual = false;
        for (const a of attempts.rows) {
          const ans = (a.answers ?? {})[String(q.id)];
          if (ans !== undefined && ans !== null && ans !== "" && !(Array.isArray(ans) && ans.length === 0)) {
            answered += 1;
            if (isAnswerCorrect(q, ans)) correct += 1;
          }
        }
        return {
          id: q.id,
          type: q.type,
          question_text: q.question_text,
          options: q.options,
          correct_index: q.correct_index,
          answer: q.answer,
          weight: Number(q.weight),
          image_url: q.image_url,
          image_caption: q.image_caption,
          image_position: q.image_position ?? "below",
          answered,
          correct,
          percent: answered === 0 ? null : Math.round((correct / answered) * 100),
        };
      }),
    };
  }

  return NextResponse.json({
    results: results.rows,
    packages: visiblePackages,
    analysis,
  });
}
