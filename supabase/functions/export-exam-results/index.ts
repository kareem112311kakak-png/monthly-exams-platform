import { handleCors } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import { requireUuid } from "../_shared/validation.ts";

const PAGE_SIZE = 1000;

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    if (req.method !== "POST") {
      throw new HttpError("METHOD_NOT_ALLOWED", "الطريقة غير مسموحة", 405);
    }

    const admin = await requireAdmin(req);
    const body = await parseJsonBody<{ exam_id?: string }>(req);
    const examId = requireUuid(body.exam_id, "الاختبار");

    const [{ data: exam }, { data: stats }] = await Promise.all([
      admin.supabase.from("exams").select("id, title, status, created_at, published_at, closed_at").eq("id", examId).maybeSingle(),
      admin.supabase.rpc("fn_get_exam_stats", { p_exam_id: examId }),
    ]);

    if (!exam) {
      throw new HttpError("EXAM_NOT_FOUND", "الاختبار غير موجود", 404);
    }

    // Fetch all attempts for this exam in chunks
    const attemptsMap = new Map<string, { score: number; status: string; submitted_at: string | null }>();
    let aOffset = 0;
    while (true) {
      const { data: attempts, error: aErr } = await admin.supabase
        .from("exam_attempts")
        .select("student_id, score, status, submitted_at")
        .eq("exam_id", examId)
        .range(aOffset, aOffset + PAGE_SIZE - 1);

      if (aErr) {
        throw new HttpError("EXPORT_FAILED", "تعذر قراءة نتائج الاختبار", 500, aErr.message);
      }
      for (const a of attempts ?? []) {
        attemptsMap.set(a.student_id, {
          score: a.score,
          status: a.status,
          submitted_at: a.submitted_at,
        });
      }
      if (!attempts || attempts.length < PAGE_SIZE) break;
      aOffset += PAGE_SIZE;
    }

    // Fetch all authorized students for this exam in chunks
    const rows: Array<{
      national_id: string;
      full_name: string;
      score: number | null;
      status_label: string;
      submitted_at: string | null;
    }> = [];

    let offset = 0;
    while (true) {
      const { data: roster, error: rErr } = await admin.supabase
        .from("exam_students")
        .select("student_id, students!inner(national_id, full_name)")
        .eq("exam_id", examId)
        .order("added_at", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (rErr) {
        throw new HttpError("EXPORT_FAILED", "تعذر قراءة قائمة الطلاب", 500, rErr.message);
      }

      for (const item of roster ?? []) {
        const st = item.students as unknown as { national_id: string; full_name: string };
        const att = attemptsMap.get(item.student_id);
        const completed = att?.status === "submitted";
        rows.push({
          national_id: st.national_id,
          full_name: st.full_name,
          score: completed ? att!.score : null, // NEVER 0 for non-attenders
          status_label: completed ? "مكتمل" : "لم يؤد الاختبار",
          submitted_at: completed ? att!.submitted_at : null,
        });
      }

      if (!roster || roster.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    return jsonOk({
      exam,
      stats,
      rows,
    });
  } catch (err) {
    return handleEdgeError(err, "export-exam-results");
  }
});
