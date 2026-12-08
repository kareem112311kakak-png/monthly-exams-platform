import { HttpError } from "./response.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(val: unknown): val is string {
  return typeof val === "string" && UUID_RE.test(val.trim());
}

export function requireUuid(val: unknown, fieldName: string): string {
  if (!isUuid(val)) {
    throw new HttpError("INVALID_ID", `معرف ${fieldName} غير صالح`, 400);
  }
  return val.trim();
}

export function normalizeNationalId(val: unknown): string {
  if (typeof val !== "string" && typeof val !== "number") return "";
  return String(val).trim();
}

export function maskNationalId(nationalId: string): string {
  if (nationalId.length <= 4) return "****";
  return "*".repeat(nationalId.length - 4) + nationalId.slice(-4);
}

export interface NationalIdSettings {
  national_id_length: number;
  national_id_digits_only: boolean;
}

export function validateNationalIdFormat(
  nationalId: string,
  settings: NationalIdSettings,
): string | null {
  if (!nationalId) return "رقم الهوية مطلوب";
  if (settings.national_id_digits_only && !/^\d+$/.test(nationalId)) {
    return "رقم الهوية يجب أن يحتوي على أرقام فقط";
  }
  if (nationalId.length !== settings.national_id_length) {
    return `رقم الهوية يجب أن يتكون من ${settings.national_id_length} خانات`;
  }
  return null;
}

export interface RawQuestionInput {
  question_text?: unknown;
  question?: unknown;
  option_a?: unknown;
  option_b?: unknown;
  option_c?: unknown;
  option_d?: unknown;
  correct_answer?: unknown;
  question_type?: unknown;
}

export interface NormalizedQuestion {
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string | null;
  option_d: string | null;
  question_type: "mcq" | "true_false";
  correct_answer: "A" | "B" | "C" | "D";
  sort_order: number;
}

export function validateQuestionsPayload(questions: unknown): NormalizedQuestion[] {
  if (!Array.isArray(questions) || questions.length !== 10) {
    throw new HttpError(
      "INVALID_QUESTIONS_COUNT",
      `يجب أن يحتوي الاختبار على 10 أسئلة بالضبط (تم استلام ${Array.isArray(questions) ? questions.length : 0})`,
      400,
    );
  }

  return questions.map((item, idx) => {
    const row = (item ?? {}) as RawQuestionInput;
    const num = idx + 1;
    const questionText = String(row.question_text ?? row.question ?? "").trim();
    const optionA = String(row.option_a ?? "").trim();
    const optionB = String(row.option_b ?? "").trim();
    const optionCRaw = row.option_c === null || row.option_c === undefined ? "" : String(row.option_c).trim();
    const optionDRaw = row.option_d === null || row.option_d === undefined ? "" : String(row.option_d).trim();
    const correctAnswer = String(row.correct_answer ?? "").trim().toUpperCase();

    if (!questionText) {
      throw new HttpError("INVALID_QUESTION", `نص السؤال رقم ${num} فارغ`, 400);
    }
    if (!optionA || !optionB) {
      throw new HttpError("INVALID_QUESTION", `الاختيار A و B مطلوبان في السؤال رقم ${num}`, 400);
    }

    const isTrueFalse = !optionCRaw && !optionDRaw;
    if (!isTrueFalse && (!optionCRaw || !optionDRaw)) {
      throw new HttpError(
        "INVALID_QUESTION",
        `السؤال رقم ${num} يجب أن يحتوي على 4 اختيارات كاملة أو اختيارين فقط (صح/خطأ)`,
        400,
      );
    }

    const questionType: "mcq" | "true_false" = isTrueFalse ? "true_false" : "mcq";

    if (questionType === "true_false") {
      if (correctAnswer !== "A" && correctAnswer !== "B") {
        throw new HttpError(
          "INVALID_CORRECT_ANSWER",
          `الإجابة الصحيحة للسؤال رقم ${num} (صح/خطأ) يجب أن تكون A أو B فقط`,
          400,
        );
      }
    } else {
      if (!["A", "B", "C", "D"].includes(correctAnswer)) {
        throw new HttpError(
          "INVALID_CORRECT_ANSWER",
          `الإجابة الصحيحة للسؤال رقم ${num} يجب أن تكون A أو B أو C أو D`,
          400,
        );
      }
    }

    return {
      question_text: questionText,
      option_a: optionA,
      option_b: optionB,
      option_c: isTrueFalse ? null : optionCRaw,
      option_d: isTrueFalse ? null : optionDRaw,
      question_type: questionType,
      correct_answer: correctAnswer as "A" | "B" | "C" | "D",
      sort_order: num,
    };
  });
}
