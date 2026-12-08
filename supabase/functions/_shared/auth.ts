import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { getServiceClient } from "./supabase.ts";
import { HttpError } from "./response.ts";

export interface AdminContext {
  userId: string;
  email: string;
  supabase: SupabaseClient;
}

export async function requireAdmin(req: Request): Promise<AdminContext> {
  const authHeader = req.headers.get("Authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new HttpError("UNAUTHORIZED", "يجب تسجيل الدخول كمدير أولاً", 401);
  }
  const token = match[1].trim();
  const supabase = getServiceClient();

  const { data: userData, error: userErr } = await supabase.auth.getUser(token);
  if (userErr || !userData?.user) {
    throw new HttpError("UNAUTHORIZED", "جلسة المدير غير صالحة أو منتهية", 401);
  }

  const { data: adminRow, error: adminErr } = await supabase
    .from("admin_users")
    .select("user_id, email, role")
    .eq("user_id", userData.user.id)
    .eq("role", "admin")
    .maybeSingle();

  if (adminErr || !adminRow) {
    throw new HttpError("FORBIDDEN", "ليس لديك صلاحية تنفيذ هذه العملية", 403);
  }

  return {
    userId: adminRow.user_id,
    email: adminRow.email,
    supabase,
  };
}

// HMAC-SHA256 Student Session Token (short-lived, never exposes DB secrets)
async function getHmacKey(): Promise<CryptoKey> {
  const secret =
    Deno.env.get("STUDENT_SESSION_SECRET") ??
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    "local-dev-secret-change-me";
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export interface StudentSessionPayload {
  exam_id: string;
  student_id: string;
  exp: number;
}

export async function signStudentToken(
  examId: string,
  studentId: string,
  ttlSeconds = 60 * 60 * 6,
): Promise<string> {
  const payload: StudentSessionPayload = {
    exam_id: examId,
    student_id: studentId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const payloadB64 = toBase64Url(payloadBytes);
  const key = await getHmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sig));
  return `${payloadB64}.${sigB64}`;
}

export async function verifyStudentToken(token: string): Promise<StudentSessionPayload> {
  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new HttpError("INVALID_SESSION", "جلسة الاختبار غير صالحة", 401);
  }
  const [payloadB64, sigB64] = parts;
  const key = await getHmacKey();
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    fromBase64Url(sigB64),
    new TextEncoder().encode(payloadB64),
  );
  if (!valid) {
    throw new HttpError("INVALID_SESSION", "جلسة الاختبار غير صالحة", 401);
  }
  const payload = JSON.parse(
    new TextDecoder().decode(fromBase64Url(payloadB64)),
  ) as StudentSessionPayload;
  if (!payload.exam_id || !payload.student_id || !payload.exp) {
    throw new HttpError("INVALID_SESSION", "بيانات الجلسة غير مكتملة", 401);
  }
  if (payload.exp < Math.floor(Date.now() / 1000)) {
    throw new HttpError("SESSION_EXPIRED", "انتهت صلاحية جلسة الاختبار، أعد إدخال رقم الهوية", 401);
  }
  return payload;
}
