import { handleCors } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import { requireUuid } from "../_shared/validation.ts";

interface ResultsBody {
  action?: "dashboard" | "exams" | "exam_details" | "students" | "questions_preview";
  exam_id?: string;
  page?: number;
  page_size?: number;
  search?: string;
  include_archived?: boolean;
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    if (req.method !== "POST") {
      throw new HttpError("METHOD_NOT_ALLOWED", "الطريقة غير مسموحة", 405);
    }

    const admin = await requireAdmin(req);
    const body = await parseJsonBody<ResultsBody>(req);
    const action = body.action ?? "dashboard";
    const page = Math.max(1, Math.trunc(body.page ?? 1));
    const pageSize = Math.min(100, Math.max(5, Math.trunc(body.page_size ?? 25)));
    const offset = (page - 1) * pageSize;
    const search = String(body.search ?? "").trim();

    if (action === "dashboard") {
      const { data: stats, error: statsErr } = await admin.supabase.rpc("fn_get_dashboard_stats");
      if (statsErr) {
        throw new HttpError("STATS_FAILED", "تعذر تحميل الإحصائيات", 500, statsErr.message);
      }

      const { data: settings } = await admin.supabase
        .from("platform_settings")
        .select("*")
        .eq("id", 1)
        .single();

      return jsonOk({ stats, settings });
    }

    if (action === "exams") {
      let query = admin.supabase
        .from("exams")
        .select("id, title, status, created_at, published_at, closed_at, archived_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (!body.include_archived) {
        query = query.neq("status", "archived");
      }
      if (search) {
        query = query.ilike("title", `%${search}%`);
      }

      const { data: exams, count, error: exErr } = await query;
      if (exErr) {
        throw new HttpError("EXAMS_FETCH_FAILED", "تعذر جلب الاختبارات", 500, exErr.message);
      }

      // Fetch counts for these exams without N+1 per-row loops
      const examIds = (exams ?? []).map((e) => e.id);
      const countsMap: Record<string, { questions: number; authorized: number; submitted: number }> = {};
      for (const id of examIds) {
        countsMap[id] = { questions: 0, authorized: 0, submitted: 0 };
      }

      if (examIds.length > 0) {
        const [{ data: qRows }, { data: esRows }, { data: eaRows }] = await Promise.all([
          admin.supabase.from("exam_questions").select("exam_id").in("exam_id", examIds),
          admin.supabase.from("exam_students").select("exam_id").in("exam_id", examIds),
          admin.supabase.from("exam_attempts").select("exam_id").eq("status", "submitted").in("exam_id", examIds),
        ]);

        for (const r of qRows ?? []) if (countsMap[r.exam_id]) countsMap[r.exam_id].questions++;
        for (const r of esRows ?? []) if (countsMap[r.exam_id]) countsMap[r.exam_id].authorized++;
        for (const r of eaRows ?? []) if (countsMap[r.exam_id]) countsMap[r.exam_id].submitted++;
      }

      const enriched = (exams ?? []).map((e) => {
        const c = countsMap[e.id] ?? { questions: 0, authorized: 0, submitted: 0 };
        return {
          ...e,
          questions_count: c.questions,
          authorized_count: c.authorized,
          submitted_count: c.submitted,
          pending_count: Math.max(0, c.authorized - c.submitted),
        };
      });

      return jsonOk({
        exams: enriched,
        pagination: { page, page_size: pageSize, total: count ?? 0 },
      });
    }

    if (action === "questions_preview") {
      const examId = requireUuid(body.exam_id, "الاختبار");
      const [{ data: questions, error: qErr }, { count: attemptCount }] = await Promise.all([
        admin.supabase
          .from("exam_questions")
          .select("*")
          .eq("exam_id", examId)
          .order("sort_order", { ascending: true }),
        admin.supabase
          .from("exam_attempts")
          .select("id", { count: "exact", head: true })
          .eq("exam_id", examId),
      ]);

      if (qErr) {
        throw new HttpError("QUESTIONS_FETCH_FAILED", "تعذر جلب الأسئلة", 500, qErr.message);
      }

      return jsonOk({
        questions: questions ?? [],
        has_attempts: (attemptCount ?? 0) > 0,
      });
    }

    if (action === "exam_details") {
      const examId = requireUuid(body.exam_id, "الاختبار");
      const [{ data: exam }, { data: stats }] = await Promise.all([
        admin.supabase.from("exams").select("*").eq("id", examId).maybeSingle(),
        admin.supabase.rpc("fn_get_exam_stats", { p_exam_id: examId }),
      ]);

      if (!exam) {
        throw new HttpError("EXAM_NOT_FOUND", "الاختبار غير موجود", 404);
      }

      // Query exam_students joined with students
      let esQuery = admin.supabase
        .from("exam_students")
        .select("student_id, added_at, students!inner(id, national_id, full_name)", { count: "exact" })
        .eq("exam_id", examId)
        .order("added_at", { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (search) {
        esQuery = esQuery.or(`national_id.ilike.%${search}%,full_name.ilike.%${search}%`, {
          referencedTable: "students",
        });
      }

      const { data: roster, count, error: rErr } = await esQuery;
      if (rErr) {
        throw new HttpError("ROSTER_FETCH_FAILED", "تعذر جلب قائمة الطلاب", 500, rErr.message);
      }

      const studentIds = (roster ?? []).map((r) => r.student_id);
      const attemptsMap = new Map<string, { score: number; status: string; submitted_at: string | null }>();

      if (studentIds.length > 0) {
        const { data: attempts } = await admin.supabase
          .from("exam_attempts")
          .select("student_id, score, status, submitted_at")
          .eq("exam_id", examId)
          .in("student_id", studentIds);

        for (const a of attempts ?? []) {
          attemptsMap.set(a.student_id, {
            score: a.score,
            status: a.status,
            submitted_at: a.submitted_at,
          });
        }
      }

      const rows = (roster ?? []).map((r) => {
        const st = r.students as unknown as { id: string; national_id: string; full_name: string };
        const att = attemptsMap.get(r.student_id);
        const completed = att?.status === "submitted";
        return {
          student_id: st.id,
          national_id: st.national_id,
          full_name: st.full_name,
          exam_title: exam.title,
          completed,
          status_label: completed ? "مكتمل" : "لم يؤد الاختبار",
          score: completed ? att!.score : null,
          submitted_at: completed ? att!.submitted_at : null,
          added_at: r.added_at,
        };
      });

      return jsonOk({
        exam,
        stats,
        rows,
        pagination: { page, page_size: pageSize, total: count ?? 0 },
      });
    }

    if (action === "students") {
      let sQuery = admin.supabase
        .from("students")
        .select("id, national_id, full_name, created_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (search) {
        sQuery = sQuery.or(`national_id.ilike.%${search}%,full_name.ilike.%${search}%`);
      }

      const { data: students, count, error: sErr } = await sQuery;
      if (sErr) {
        throw new HttpError("STUDENTS_FETCH_FAILED", "تعذر جلب الطلاب", 500, sErr.message);
      }

      return jsonOk({
        students: students ?? [],
        pagination: { page, page_size: pageSize, total: count ?? 0 },
      });
    }

    throw new HttpError("INVALID_ACTION", "الإجراء المطلوب غير مدعوم", 400);
  } catch (err) {
    return handleEdgeError(err, "get-exam-results");
  }
});
