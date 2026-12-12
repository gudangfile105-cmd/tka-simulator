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
  const sp = new URL(req.url).searchParams;
  const packageId = sp.get("packageId");
  // Filter leger: paket soal (wajib supaya mapel tidak tercampur) + sekolah
  // (admin saja; guru sudah dibatasi ke sekolahnya sendiri).
  const filterPid = packageId ? Number(packageId) : null;
  const filterSchoolNone = me.role === "admin" && sp.get("schoolId") === "none";
  const filterSchoolId =
    me.role === "admin" && sp.get("schoolId") && sp.get("schoolId") !== "none"
      ? Number(sp.get("schoolId"))
      : null;

  // Hasil + daftar paket independen — jalankan serentak.
  const params: unknown[] = [];
  const conds: string[] = ["a.status = 'finished'"];
  if (me.role !== "admin") {
    params.push(classes, me.schoolId ?? null);
    conds.push(`s.rombel = ANY($${params.length - 1})`);
    conds.push(`s.school_id IS NOT DISTINCT FROM $${params.length}`);
  }
  if (filterPid) {
    params.push(filterPid);
    conds.push(`p.id = $${params.length}`);
  }
  if (filterSchoolNone) {
    conds.push(`s.school_id IS NULL`);
  } else if (filterSchoolId) {
    params.push(filterSchoolId);
    conds.push(`s.school_id IS NOT DISTINCT FROM $${params.length}`);
  }
  const resultsP = query<{
    id: number;
    student_name: string;
    nis: string;
    rombel: string;
    school_id: number | null;
    school_name: string | null;
    schedule_title: string;
    package_title: string;
    package_id: number;
    score: number | null;
    started_at: string;
    finished_at: string | null;
  }>(
    `SELECT a.id, s.name AS student_name, s.nis, s.rombel, s.school_id, sch.name AS school_name,
            sc.title AS schedule_title, p.title AS package_title, p.id AS package_id,
            a.score, a.started_at, a.finished_at
       FROM attempts a
       JOIN students s ON s.id = a.student_id
       LEFT JOIN schools sch ON sch.id = s.school_id
       JOIN schedules sc ON sc.id = a.schedule_id
       JOIN packages p ON p.id = sc.package_id
      WHERE ${conds.join(" AND ")}
      ORDER BY a.finished_at DESC`,
    params as never[]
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
    // Posisi gambar + pembahasan ikut dikirim (analisis guru/admin);
    // bila kolom belum ada, pakai "below" dan pembahasan kosong.
    // Route ini hanya admin/guru — kunci/pembahasan tidak ke siswa.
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
        explanation?: string;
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
        explanation?: string;
      }>(
        `SELECT id, type, question_text, options, correct_index, answer, weight, image_url, image_caption,
                COALESCE(image_position, 'below') AS image_position,
                COALESCE(explanation, '') AS explanation
         FROM questions WHERE package_id = $1 ORDER BY sort_order, id`,
        [pid]
      );
    } catch (e) {
      if (!(e instanceof Error) || !/image_position|explanation/.test(e.message)) throw e;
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
        explanation?: string;
      }>(
        `SELECT id, type, question_text, options, correct_index, answer, weight, image_url, image_caption
         FROM questions WHERE package_id = $1 ORDER BY sort_order, id`,
        [pid]
      );
      qs.rows = qs.rows.map((q) => ({ ...q, image_position: "below", explanation: "" }));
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
          explanation: q.explanation ?? "",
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
