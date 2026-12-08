import { handleCors } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import { requireUuid, validateQuestionsPayload } from "../_shared/validation.ts";

interface UpdateExamBody {
  action?: "rename" | "delete" | "update_settings" | "update_questions";
  exam_id?: string;
  title?: string;
  questions?: unknown[];
  settings?: {
    institute_name?: string;
    platform_title?: string;
    national_id_length?: number;
    national_id_digits_only?: boolean;
  };
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    if (req.method !== "POST") {
      throw new HttpError("METHOD_NOT_ALLOWED", "الطريقة غير مسموحة", 405);
    }

    const admin = await requireAdmin(req);
    const body = await parseJsonBody<UpdateExamBody>(req);

    if (body.action === "update_settings") {
      const s = body.settings ?? {};
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof s.institute_name === "string" && s.institute_name.trim().length >= 2) {
        patch.institute_name = s.institute_name.trim();
      }
      if (typeof s.platform_title === "string" && s.platform_title.trim().length >= 2) {
        patch.platform_title = s.platform_title.trim();
      }
      if (typeof s.national_id_length === "number") {
        const len = Math.trunc(s.national_id_length);
        if (len < 5 || len > 20) {
          throw new HttpError("INVALID_SETTING", "طول رقم الهوية يجب أن يكون بين 5 و 20", 400);
        }
        patch.national_id_length = len;
      }
      if (typeof s.national_id_digits_only === "boolean") {
        patch.national_id_digits_only = s.national_id_digits_only;
      }

      const { data: updatedSettings, error: setErr } = await admin.supabase
        .from("platform_settings")
        .update(patch)
        .eq("id", 1)
        .select("*")
        .single();

      if (setErr) {
        throw new HttpError("SETTINGS_UPDATE_FAILED", "تعذر تحديث الإعدادات", 500, setErr.message);
      }
      return jsonOk({ settings: updatedSettings });
    }

    const examId = requireUuid(body.exam_id, "الاختبار");

    if (body.action === "delete") {
      const { error: delErr } = await admin.supabase.rpc("fn_delete_exam", {
        p_exam_id: examId,
      });

      if (delErr) {
        throw new HttpError("DELETE_FAILED", "تعذر حذف الاختبار", 400, delErr.message);
      }
      return jsonOk({ deleted: true, exam_id: examId });
    }

    if (body.action === "update_questions") {
      const { count: attemptCount } = await admin.supabase
        .from("exam_attempts")
        .select("id", { count: "exact", head: true })
        .eq("exam_id", examId);

      if ((attemptCount ?? 0) > 0) {
        throw new HttpError(
          "CANNOT_MODIFY_QUESTIONS_WITH_ATTEMPTS",
          "لا يمكن تعديل الأسئلة بعد بدء وجود محاولات مسجلة",
          409,
        );
      }

      const normalized = validateQuestionsPayload(body.questions);
      for (const q of normalized) {
        const { error: qUpdErr } = await admin.supabase
          .from("exam_questions")
          .update({
            question_text: q.question_text,
            option_a: q.option_a,
            option_b: q.option_b,
            option_c: q.option_c,
            option_d: q.option_d,
            question_type: q.question_type,
            correct_answer: q.correct_answer,
          })
          .eq("exam_id", examId)
          .eq("sort_order", q.sort_order);

        if (qUpdErr) {
          throw new HttpError("UPDATE_QUESTIONS_FAILED", "تعذر تحديث الأسئلة", 500, qUpdErr.message);
        }
      }

      return jsonOk({ updated: true, exam_id: examId });
    }

    // Default: rename exam
    const title = String(body.title ?? "").trim();
    if (title.length < 2) {
      throw new HttpError("INVALID_TITLE", "اسم الاختبار يجب أن لا يقل عن حرفين", 400);
    }

    const { data: renamed, error: renErr } = await admin.supabase
      .from("exams")
      .update({ title })
      .eq("id", examId)
      .select("*")
      .single();

    if (renErr || !renamed) {
      throw new HttpError("UPDATE_FAILED", "تعذر تعديل اسم الاختبار", 400, renErr?.message);
    }

    return jsonOk({ exam: renamed });
  } catch (err) {
    return handleEdgeError(err, "update-exam");
  }
});
