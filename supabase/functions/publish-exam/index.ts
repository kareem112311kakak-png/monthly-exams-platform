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

    const { data, error } = await admin.supabase.rpc("fn_publish_exam", {
      p_exam_id: examId,
    });

    if (error) {
      const msg = error.message ?? "";
      if (msg.includes("INVALID_QUESTION_COUNT")) {
        throw new HttpError("INVALID_QUESTION_COUNT", "يجب أن يحتوي الاختبار على 10 أسئلة بالضبط قبل النشر", 400);
      }
      if (msg.includes("EXAM_NOT_FOUND")) {
        throw new HttpError("EXAM_NOT_FOUND", "الاختبار غير موجود", 404);
      }
      if (msg.includes("EXAM_ARCHIVED")) {
        throw new HttpError("EXAM_ARCHIVED", "لا يمكن فتح اختبار مؤرشف", 400);
      }
      throw new HttpError("PUBLISH_FAILED", "تعذر فتح الاختبار", 500, msg);
    }

    return jsonOk({ exam: data });
  } catch (err) {
    return handleEdgeError(err, "publish-exam");
  }
});
