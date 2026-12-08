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
    const body = await parseJsonBody<{ exam_id?: string; student_id?: string }>(req);
    const examId = requireUuid(body.exam_id, "الاختبار");
    const studentId = requireUuid(body.student_id, "الطالب");

    const { data: attempt } = await admin.supabase
      .from("exam_attempts")
      .select("id, status")
      .eq("exam_id", examId)
      .eq("student_id", studentId)
      .eq("status", "submitted")
      .maybeSingle();

    if (attempt) {
      throw new HttpError(
        "CANNOT_REMOVE_COMPLETED_STUDENT",
        "لا يمكن إزالة صلاحية طالب أتم الاختبار حفاظًا على سجلات النتائج",
        409,
      );
    }

    const { error: delErr } = await admin.supabase
      .from("exam_students")
      .delete()
      .eq("exam_id", examId)
      .eq("student_id", studentId);

    if (delErr) {
      throw new HttpError("REMOVE_FAILED", "تعذر إزالة الطالب من الاختبار", 500, delErr.message);
    }

    return jsonOk({ removed: true, exam_id: examId, student_id: studentId });
  } catch (err) {
    return handleEdgeError(err, "remove-exam-student");
  }
});
