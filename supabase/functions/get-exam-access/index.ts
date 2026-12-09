import { handleCors } from "../_shared/cors.ts";
import { signStudentToken } from "../_shared/auth.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import {
  isUuid,
  maskNationalId,
  normalizeNationalId,
  validateNationalIdFormat,
} from "../_shared/validation.ts";

interface AccessBody {
  exam_id?: string;
  national_id?: string;
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    if (req.method !== "POST") {
      throw new HttpError("METHOD_NOT_ALLOWED", "الطريقة غير مسموحة", 405);
    }

    const body = await parseJsonBody<AccessBody>(req);
    const nationalId = normalizeNationalId(body.national_id);
    const explicitExamId = body.exam_id && isUuid(body.exam_id) ? body.exam_id.trim() : null;

    const supabase = getServiceClient();

    // 1-3. Fetch platform settings, student record, and explicit exam (if any) in parallel
    const [settingsRes, studentRes, explicitExamRes] = await Promise.all([
      supabase
        .from("platform_settings")
        .select("national_id_length, national_id_digits_only")
        .eq("id", 1)
        .single(),
      supabase
        .from("students")
        .select("id, full_name")
        .eq("national_id", nationalId)
        .maybeSingle(),
      explicitExamId
        ? supabase
            .from("exams")
            .select("id, title, status")
            .eq("id", explicitExamId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    const idErr = validateNationalIdFormat(
      nationalId,
      settingsRes.data ?? { national_id_length: 10, national_id_digits_only: true },
    );
    if (idErr) {
      throw new HttpError("INVALID_NATIONAL_ID", idErr, 400);
    }

    if (explicitExamId) {
      if (explicitExamRes.error || !explicitExamRes.data || explicitExamRes.data.status !== "published") {
        throw new HttpError("EXAM_NOT_OPEN", "الاختبار غير متاح حاليًا.", 403);
      }
    }

    const student = studentRes.data;
    if (!student) {
      console.info(`[get-exam-access] denied unknown_id=${maskNationalId(nationalId)}`);
      throw new HttpError(
        "NOT_AUTHORIZED",
        "عذرًا، أنت غير مسجل ضمن الطلاب المسموح لهم بأداء هذا الاختبار. برجاء مراجعة مشرف الدبلوم.",
        403,
      );
    }

    // 4. Resolve target published exam(s) for this student
    let targetExam: { id: string; title: string } | null = null;

    if (explicitExamId) {
      const { data: enrollment } = await supabase
        .from("exam_students")
        .select("exam_id, exams!inner(id, title, status)")
        .eq("exam_id", explicitExamId)
        .eq("student_id", student.id)
        .eq("exams.status", "published")
        .maybeSingle();

      if (!enrollment) {
        console.info(`[get-exam-access] denied not_enrolled=${maskNationalId(nationalId)} exam=${explicitExamId}`);
        throw new HttpError(
          "NOT_AUTHORIZED",
          "عذرًا، أنت غير مسجل ضمن الطلاب المسموح لهم بأداء هذا الاختبار. برجاء مراجعة مشرف الدبلوم.",
          403,
        );
      }

      const ex = enrollment.exams as unknown as { id: string; title: string };
      const { data: existingAttempt } = await supabase
        .from("exam_attempts")
        .select("id")
        .eq("exam_id", ex.id)
        .eq("student_id", student.id)
        .eq("status", "submitted")
        .maybeSingle();

      if (existingAttempt) {
        throw new HttpError(
          "ALREADY_SUBMITTED",
          "سبق لك أداء هذا الاختبار وإرسال إجاباتك، ولا يمكن إعادة المحاولة.",
          409,
        );
      }
      targetExam = { id: ex.id, title: ex.title };
    } else {
      // Auto-detect published exam(s) this student is authorized for
      const { data: enrollments } = await supabase
        .from("exam_students")
        .select("exam_id, exams!inner(id, title, status, published_at)")
        .eq("student_id", student.id)
        .eq("exams.status", "published");

      if (!enrollments || enrollments.length === 0) {
        console.info(`[get-exam-access] denied no_open_exam id=${maskNationalId(nationalId)}`);
        throw new HttpError(
          "NOT_AUTHORIZED",
          "عذرًا، أنت غير مسجل ضمن الطلاب المسموح لهم بأداء هذا الاختبار. برجاء مراجعة مشرف الدبلوم.",
          403,
        );
      }

      const examIds = enrollments.map((e) => e.exam_id);
      const { data: submittedAttempts } = await supabase
        .from("exam_attempts")
        .select("exam_id")
        .eq("student_id", student.id)
        .eq("status", "submitted")
        .in("exam_id", examIds);

      const submittedSet = new Set((submittedAttempts ?? []).map((a) => a.exam_id));
      const available = enrollments.find((e) => !submittedSet.has(e.exam_id));

      if (!available) {
        throw new HttpError(
          "ALREADY_SUBMITTED",
          "سبق لك أداء هذا الاختبار وإرسال إجاباتك، ولا يمكن إعادة المحاولة.",
          409,
        );
      }

      const ex = available.exams as unknown as { id: string; title: string };
      targetExam = { id: ex.id, title: ex.title };
    }

    // 5. Fetch ONLY safe question columns (NEVER correct_answer!)
    const { data: questions, error: qErr } = await supabase
      .from("exam_questions")
      .select("id, question_text, option_a, option_b, option_c, option_d, question_type, sort_order")
      .eq("exam_id", targetExam.id)
      .order("sort_order", { ascending: true });

    if (qErr || !questions || questions.length !== 10) {
      throw new HttpError("EXAM_NOT_READY", "الاختبار غير جاهز حاليًا.", 500);
    }

    const sessionToken = await signStudentToken(targetExam.id, student.id);

    console.info(`[get-exam-access] granted id=${maskNationalId(nationalId)} exam=${targetExam.id}`);

    return jsonOk({
      session_token: sessionToken,
      exam: {
        id: targetExam.id,
        title: targetExam.title,
      },
      student: {
        full_name: student.full_name,
      },
      questions,
    });
  } catch (err) {
    return handleEdgeError(err, "get-exam-access");
  }
});
