import { handleCors } from "../_shared/cors.ts";
import { requireAdmin } from "../_shared/auth.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";
import {
  isUuid,
  normalizeNationalId,
  validateNationalIdFormat,
} from "../_shared/validation.ts";

interface StudentImportRow {
  national_id?: unknown;
  student_name?: unknown;
  full_name?: unknown;
}

interface ImportStudentsBody {
  exam_id?: string;
  students?: StudentImportRow[];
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
    const body = await parseJsonBody<ImportStudentsBody>(req);

    if (!Array.isArray(body.students) || body.students.length === 0) {
      throw new HttpError("EMPTY_IMPORT", "قائمة الطلاب فارغة", 400);
    }

    let examId: string | null = null;
    if (body.exam_id !== undefined && body.exam_id !== null && body.exam_id !== "") {
      if (!isUuid(body.exam_id)) {
        throw new HttpError("INVALID_EXAM_ID", "معرف الاختبار غير صالح", 400);
      }
      examId = body.exam_id.trim();
    }

    const { data: settingsRow } = await admin.supabase
      .from("platform_settings")
      .select("national_id_length, national_id_digits_only")
      .eq("id", 1)
      .single();

    const settings = settingsRow ?? {
      national_id_length: 10,
      national_id_digits_only: true,
    };

    const accepted: Array<{ national_id: string; full_name: string }> = [];
    const rejected: Array<{ row: number; national_id: string; reason: string }> = [];
    const seen = new Set<string>();
    let duplicateCount = 0;

    for (let i = 0; i < body.students.length; i++) {
      const row = body.students[i] ?? {};
      const nid = normalizeNationalId(row.national_id);
      const name = String(row.full_name ?? row.student_name ?? "").trim();

      const idErr = validateNationalIdFormat(nid, settings);
      if (idErr) {
        rejected.push({ row: i + 1, national_id: nid, reason: idErr });
        continue;
      }
      if (name.length < 2) {
        rejected.push({ row: i + 1, national_id: nid, reason: "اسم الطالب مطلوب (حرفين على الأقل)" });
        continue;
      }
      if (seen.has(nid)) {
        duplicateCount++;
        continue;
      }
      seen.add(nid);
      accepted.push({ national_id: nid, full_name: name });
    }

    const studentIds: string[] = [];
    for (let i = 0; i < accepted.length; i += BATCH_SIZE) {
      const chunk = accepted.slice(i, i + BATCH_SIZE);
      const { data: upserted, error: upsertErr } = await admin.supabase
        .from("students")
        .upsert(chunk, { onConflict: "national_id" })
        .select("id");

      if (upsertErr) {
        throw new HttpError("BULK_UPSERT_FAILED", "حدث خطأ أثناء حفظ بيانات الطلاب", 500, upsertErr.message);
      }
      for (const s of upserted ?? []) {
        studentIds.push(s.id);
      }
    }

    let linkedCount = 0;
    if (examId && studentIds.length > 0) {
      for (let i = 0; i < studentIds.length; i += BATCH_SIZE) {
        const links = studentIds.slice(i, i + BATCH_SIZE).map((sid) => ({
          exam_id: examId,
          student_id: sid,
        }));
        const { error: linkErr } = await admin.supabase
          .from("exam_students")
          .upsert(links, { onConflict: "exam_id,student_id", ignoreDuplicates: true });

        if (linkErr) {
          throw new HttpError("LINK_STUDENTS_FAILED", "تعذر ربط الطلاب بالاختبار", 500, linkErr.message);
        }
      }
      linkedCount = studentIds.length;
    }

    return jsonOk({
      total_received: body.students.length,
      accepted_count: accepted.length,
      duplicate_count: duplicateCount,
      rejected_count: rejected.length,
      rejected_samples: rejected.slice(0, 50),
      linked_to_exam: linkedCount,
    });
  } catch (err) {
    return handleEdgeError(err, "import-students");
  }
});
