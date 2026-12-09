import { handleCors } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import {
  isUuid,
  normalizeNationalId,
  requireUuid,
  validateNationalIdFormat,
} from "../_shared/validation.ts";

interface AddStudentBody {
  exam_id?: string;
  student_id?: string;
  national_id?: string;
  full_name?: string;
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    if (req.method !== "POST") {
      throw new HttpError("METHOD_NOT_ALLOWED", "الطريقة غير مسموحة", 405);
    }

    const admin = await requireAdmin(req);
    const body = await parseJsonBody<AddStudentBody>(req);
    const examId = requireUuid(body.exam_id, "الاختبار");

    let studentId: string;

    if (body.student_id) {
      if (!isUuid(body.student_id)) {
        throw new HttpError("INVALID_STUDENT_ID", "معرف الطالب غير صالح", 400);
      }
      const { data: existing, error: exErr } = await admin.supabase
        .from("students")
        .select("id")
        .eq("id", body.student_id.trim())
        .maybeSingle();

      if (exErr || !existing) {
        throw new HttpError("STUDENT_NOT_FOUND", "الطالب غير موجود في قاعدة البيانات", 404);
      }
      studentId = existing.id;
    } else {
      const nid = normalizeNationalId(body.national_id);
      const fullName = String(body.full_name ?? "").trim();

      const { data: settingsRow } = await admin.supabase
        .from("platform_settings")
        .select("national_id_length, national_id_digits_only")
        .eq("id", 1)
        .single();

      const idErr = validateNationalIdFormat(
        nid,
        settingsRow ?? { national_id_length: 10, national_id_digits_only: true },
      );
      if (idErr) {
        throw new HttpError("INVALID_NATIONAL_ID", idErr, 400);
      }
      if (fullName.length < 2) {
        throw new HttpError("INVALID_NAME", "اسم الطالب يجب أن لا يقل عن حرفين", 400);
      }

      // Check if national_id already exists
      const { data: existingStudent } = await admin.supabase
        .from("students")
        .select("id, national_id, full_name")
        .eq("national_id", nid)
        .maybeSingle();

      if (existingStudent) {
        studentId = existingStudent.id;
      } else {
        const { data: created, error: createErr } = await admin.supabase
          .from("students")
          .insert({ national_id: nid, full_name: fullName })
          .select("id")
          .single();

        if (createErr || !created) {
          throw new HttpError("CREATE_STUDENT_FAILED", "تعذر إضافة الطالب", 500, createErr?.message);
        }
        studentId = created.id;
      }
    }

    // Prevent adding a student who is already registered in another exam
    const { data: otherLinks, error: otherErr } = await admin.supabase
      .from("exam_students")
      .select("exam_id, exams(title)")
      .eq("student_id", studentId)
      .neq("exam_id", examId)
      .limit(1);

    if (otherErr) {
      throw new HttpError("CHECK_STUDENT_FAILED", "تعذر التحقق من تسجيل الطالب في اختبارات أخرى", 500, otherErr.message);
    }
    if (otherLinks && otherLinks.length > 0) {
      const otherTitle = (otherLinks[0].exams as { title?: string } | null)?.title || "اختبار آخر";
      throw new HttpError(
        "STUDENT_ALREADY_IN_OTHER_EXAM",
        `لا يمكن إضافة الطالب لأنه مسجل بالفعل في اختبار آخر: "${otherTitle}" (لا يُسمح بوجود الطالب في أكثر من اختبار)`,
        409,
      );
    }

    const { error: linkErr } = await admin.supabase
      .from("exam_students")
      .upsert(
        { exam_id: examId, student_id: studentId },
        { onConflict: "exam_id,student_id", ignoreDuplicates: true },
      );

    if (linkErr) {
      throw new HttpError("LINK_FAILED", "تعذر إضافة الطالب إلى الاختبار", 500, linkErr.message);
    }

    return jsonOk({ exam_id: examId, student_id: studentId }, 201);
  } catch (err) {
    return handleEdgeError(err, "add-exam-student");
  }
});
