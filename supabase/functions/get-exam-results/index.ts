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
  status_filter?: "all" | "completed" | "pending";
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
        .select("id, title, status, created_at, published_at, closed_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (search) {
        query = query.ilike("title", `%${search}%`);
      }

      const { data: exams, count, error: exErr } = await query;
      if (exErr) {
        throw new HttpError("EXAMS_FETCH_FAILED", "تعذر جلب الاختبارات", 500, exErr.message);
      }

      // Fetch counts via SQL GROUP BY RPC (no 1000-row PostgREST truncation), with fallback
      const examIds = (exams ?? []).map((e) => e.id);
      const countsMap: Record<string, { questions: number; authorized: number; submitted: number }> = {};
      for (const id of examIds) {
        countsMap[id] = { questions: 0, authorized: 0, submitted: 0 };
      }

      if (examIds.length > 0) {
        const { data: rpcCounts, error: rpcErr } = await admin.supabase.rpc("fn_get_exam_counts", {
          p_exam_ids: examIds,
        });

        if (!rpcErr && Array.isArray(rpcCounts)) {
          for (const c of rpcCounts as Array<{
            exam_id: string;
            questions_count: number;
            authorized_count: number;
            submitted_count: number;
          }>) {
            if (countsMap[c.exam_id]) {
              countsMap[c.exam_id] = {
                questions: Number(c.questions_count ?? 0),
                authorized: Number(c.authorized_count ?? 0),
                submitted: Number(c.submitted_count ?? 0),
              };
            }
          }
        } else {
          const perExam = await Promise.all(
            examIds.map(async (id) => {
              const [{ count: qCnt }, { count: esCnt }, { count: eaCnt }] = await Promise.all([
                admin.supabase.from("exam_questions").select("id", { count: "exact", head: true }).eq("exam_id", id),
                admin.supabase.from("exam_students").select("id", { count: "exact", head: true }).eq("exam_id", id),
                admin.supabase
                  .from("exam_attempts")
                  .select("id", { count: "exact", head: true })
                  .eq("exam_id", id)
                  .eq("status", "submitted"),
              ]);
              return { id, qCnt: qCnt ?? 0, esCnt: esCnt ?? 0, eaCnt: eaCnt ?? 0 };
            }),
          );
          for (const item of perExam) {
            countsMap[item.id] = { questions: item.qCnt, authorized: item.esCnt, submitted: item.eaCnt };
          }
        }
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
      const statusFilter = body.status_filter === "completed" || body.status_filter === "pending"
        ? body.status_filter
        : "all";

      const [{ data: exam }, { data: stats }, { data: rpcRows, error: rpcErr }] = await Promise.all([
        admin.supabase.from("exams").select("*").eq("id", examId).maybeSingle(),
        admin.supabase.rpc("fn_get_exam_stats", { p_exam_id: examId }),
        admin.supabase.rpc("fn_get_exam_details_rows", {
          p_exam_id: examId,
          p_search: search,
          p_status_filter: statusFilter,
          p_limit: pageSize,
          p_offset: offset,
        }),
      ]);

      if (!exam) {
        throw new HttpError("EXAM_NOT_FOUND", "الاختبار غير موجود", 404);
      }

      if (!rpcErr && Array.isArray(rpcRows)) {
        const typed = rpcRows as Array<{
          student_id: string;
          national_id: string;
          full_name: string;
          completed: boolean;
          score: number | null;
          submitted_at: string | null;
          added_at: string;
          total_count: number;
        }>;
        const total = typed.length > 0 ? Number(typed[0].total_count ?? 0) : 0;
        const rows = typed.map((r) => ({
          student_id: r.student_id,
          national_id: r.national_id,
          full_name: r.full_name,
          exam_title: exam.title,
          completed: Boolean(r.completed),
          status_label: r.completed ? "مكتمل" : "لم يؤد الاختبار",
          score: r.completed ? r.score : null,
          submitted_at: r.completed ? r.submitted_at : null,
          added_at: r.added_at,
        }));

        return jsonOk({
          exam,
          stats,
          rows,
          server_filtered: true,
          pagination: { page, page_size: pageSize, total },
        });
      }

      // Fallback if RPC migration is not yet applied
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
        server_filtered: false,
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
