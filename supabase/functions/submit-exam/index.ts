import { handleCors } from "../_shared/cors.ts";
import { verifyStudentToken } from "../_shared/auth.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import { requireUuid } from "../_shared/validation.ts";

interface SubmitBody {
  session_token?: string;
  exam_id?: string;
  idempotency_key?: string;
  answers?: Array<{ question_id?: string; selected_answer?: string }>;
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    if (req.method !== "POST") {
      throw new HttpError("METHOD_NOT_ALLOWED", "الطريقة غير مسموحة", 405);
    }

    const body = await parseJsonBody<SubmitBody>(req);
    if (!body.session_token || typeof body.session_token !== "string") {
      throw new HttpError("MISSING_SESSION", "جلسة الاختبار مفقودة", 401);
    }

    const examId = requireUuid(body.exam_id, "الاختبار");
    const session = await verifyStudentToken(body.session_token);

    if (session.exam_id !== examId) {
      throw new HttpError("SESSION_MISMATCH", "جلسة الاختبار لا تطابق هذا الاختبار", 403);
    }

    if (!Array.isArray(body.answers) || body.answers.length !== 10) {
      throw new HttpError("INCOMPLETE_ANSWERS", "يجب الإجابة عن جميع الأسئلة العشرة قبل الإرسال", 400);
    }

    const cleanAnswers = body.answers.map((a) => ({
      question_id: requireUuid(a?.question_id, "السؤال"),
      selected_answer: String(a?.selected_answer ?? "").trim().toUpperCase(),
    }));

    const idempotencyKey =
      typeof body.idempotency_key === "string" && body.idempotency_key.trim().length > 0
        ? body.idempotency_key.trim().slice(0, 128)
        : null;

    const supabase = getServiceClient();

    // Atomic PostgreSQL transaction: validates, grades server-side, inserts attempt + 10 answers
    const { data, error } = await supabase.rpc("fn_submit_exam_attempt", {
      p_exam_id: session.exam_id,
      p_student_id: session.student_id,
      p_answers: cleanAnswers,
      p_idempotency_key: idempotencyKey,
    });

    if (error) {
      const msg = error.message ?? "";
      if (msg.includes("ALREADY_SUBMITTED")) {
        throw new HttpError(
          "ALREADY_SUBMITTED",
          "سبق لك أداء هذا الاختبار وإرسال إجاباتك، ولا يمكن إعادة المحاولة.",
          409,
        );
      }
      if (msg.includes("EXAM_NOT_OPEN") || msg.includes("EXAM_NOT_FOUND")) {
        throw new HttpError("EXAM_NOT_OPEN", "الاختبار مغلق أو غير متاح حاليًا.", 403);
      }
      if (msg.includes("STUDENT_NOT_AUTHORIZED")) {
        throw new HttpError("NOT_AUTHORIZED", "غير مصرح لك بأداء هذا الاختبار.", 403);
      }
      if (msg.includes("INVALID_ANSWERS")) {
        throw new HttpError("INVALID_ANSWERS", "الرجاء التأكد من الإجابة عن جميع الأسئلة بشكل صحيح.", 400);
      }
      throw new HttpError("SUBMIT_FAILED", "تعذر تسجيل الإجابات، حاول مرة أخرى", 500, msg);
    }

    // NEVER return score or correct answers to the student
    return jsonOk({
      status: "submitted",
      attempt_id: data?.attempt_id ?? null,
      submitted_at: data?.submitted_at ?? new Date().toISOString(),
      idempotent: Boolean(data?.idempotent),
    });
  } catch (err) {
    return handleEdgeError(err, "submit-exam");
  }
});
