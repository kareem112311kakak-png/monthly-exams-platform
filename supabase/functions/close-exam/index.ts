import { handleCors } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import { requireUuid } from "../_shared/validation.ts";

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

    const { data: exam, error: fetchErr } = await admin.supabase
      .from("exams")
      .select("id, status")
      .eq("id", examId)
      .maybeSingle();

    if (fetchErr || !exam) {
      throw new HttpError("EXAM_NOT_FOUND", "الاختبار غير موجود", 404);
    }
    if (exam.status === "archived") {
      throw new HttpError("EXAM_ARCHIVED", "الاختبار مؤرشف بالفعل", 400);
    }

    const { data: updated, error: updErr } = await admin.supabase
      .from("exams")
      .update({
        status: "closed",
        closed_at: new Date().toISOString(),
      })
      .eq("id", examId)
      .select("*")
      .single();

    if (updErr || !updated) {
      throw new HttpError("CLOSE_FAILED", "تعذر إغلاق الاختبار", 500, updErr?.message);
    }

    return jsonOk({ exam: updated });
  } catch (err) {
    return handleEdgeError(err, "close-exam");
  }
});
