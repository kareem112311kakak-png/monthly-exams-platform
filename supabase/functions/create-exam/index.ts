import { handleCors } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import {
  normalizeNationalId,
  validateNationalIdFormat,
  validateQuestionsPayload,
} from "../_shared/validation.ts";

interface CreateExamBody {
  title?: string;
  questions?: unknown[];
  students?: Array<{ national_id?: unknown; student_name?: unknown; full_name?: unknown }>;
}

const BATCH_SIZE = 500;

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    if (req.method !== "POST") {
      throw new HttpError("METHOD_NOT_ALLOWED", "الطريقة غير مسموحة", 405);
    }

    const admin = await requireAdmin(req);
    const body = await parseJsonBody<CreateExamBody>(req);

    const title = String(body.title ?? "").trim();
    if (title.length < 2) {
      throw new HttpError("INVALID_TITLE", "اسم الاختبار يجب أن لا يقل عن حرفين", 400);
    }

    const normalizedQuestions = validateQuestionsPayload(body.questions);

    // Validate optional students list before creating exam
    const validStudents: Array<{ national_id: string; full_name: string }> = [];
    if (Array.isArray(body.students) && body.students.length > 0) {
      const { data: settings } = await admin.supabase
        .from("platform_settings")
        .select("national_id_length, national_id_digits_only")
        .eq("id", 1)
        .single();

      const seen = new Set<string>();
      for (let i = 0; i < body.students.length; i++) {
        const s = body.students[i];
        const nid = normalizeNationalId(s?.national_id);
        const name = String(s?.full_name ?? s?.student_name ?? "").trim();
        const errMsg = validateNationalIdFormat(
          nid,
          settings ?? { national_id_length: 10, national_id_digits_only: true },
        );
        if (errMsg) {
          throw new HttpError("INVALID_STUDENT_ROW", `سطر الطالب ${i + 1}: ${errMsg}`, 400);
        }
        if (name.length < 2) {
          throw new HttpError("INVALID_STUDENT_ROW", `سطر الطالب ${i + 1}: اسم الطالب غير صالح`, 400);
        }
        if (!seen.has(nid)) {
          seen.add(nid);
          validStudents.push({ national_id: nid, full_name: name });
        }
      }
    }

    // 1. Insert Exam (published by default; admin can close/reopen later)
    const { data: exam, error: examErr } = await admin.supabase
      .from("exams")
      .insert({
        title,
        status: "published",
        published_at: new Date().toISOString(),
        created_by: admin.userId,
      })
      .select("*")
      .single();

    if (examErr || !exam) {
      throw new HttpError("CREATE_EXAM_FAILED", "تعذر إنشاء الاختبار", 500, examErr?.message);
    }

    // 2. Insert 10 Questions
    const questionRows = normalizedQuestions.map((q) => ({
      ...q,
      exam_id: exam.id,
    }));

    const { error: qErr } = await admin.supabase
      .from("exam_questions")
      .insert(questionRows);

    if (qErr) {
      await admin.supabase.from("exams").delete().eq("id", exam.id);
      throw new HttpError("CREATE_QUESTIONS_FAILED", "تعذر حفظ أسئلة الاختبار", 500, qErr.message);
    }

    // 3. Bulk upsert students & link to exam if provided
    let linkedCount = 0;
    if (validStudents.length > 0) {
      const studentIds: string[] = [];
      for (let i = 0; i < validStudents.length; i += BATCH_SIZE) {
        const chunk = validStudents.slice(i, i + BATCH_SIZE);
        const { data: upserted, error: sErr } = await admin.supabase
          .from("students")
          .upsert(chunk, { onConflict: "national_id" })
          .select("id");

        if (sErr) {
          throw new HttpError("IMPORT_STUDENTS_FAILED", "تم إنشاء الاختبار لكن تعذر حفظ بعض الطلاب", 500, sErr.message);
        }
        for (const row of upserted ?? []) {
          studentIds.push(row.id);
        }
      }

      for (let i = 0; i < studentIds.length; i += BATCH_SIZE) {
        const links = studentIds.slice(i, i + BATCH_SIZE).map((sid) => ({
          exam_id: exam.id,
          student_id: sid,
        }));
        const { error: lErr } = await admin.supabase
          .from("exam_students")
          .upsert(links, { onConflict: "exam_id,student_id", ignoreDuplicates: true });

        if (lErr) {
          throw new HttpError("LINK_STUDENTS_FAILED", "تعذر ربط الطلاب بالاختبار", 500, lErr.message);
        }
      }
      linkedCount = studentIds.length;
    }

    return jsonOk({
      exam,
      questions_count: 10,
      students_linked: linkedCount,
    }, 201);
  } catch (err) {
    return handleEdgeError(err, "create-exam");
  }
});
