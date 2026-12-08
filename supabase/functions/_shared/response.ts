import { corsHeaders } from "./cors.ts";

export function jsonOk(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({ ok: true, data }),
    {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

export function jsonError(
  code: string,
  message: string,
  status = 400,
  details?: unknown,
): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    }),
    {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function parseJsonBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError("INVALID_JSON", "تنسيق البيانات المرسلة غير صالح", 400);
  }
}

export class HttpError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function handleEdgeError(err: unknown, context: string): Response {
  if (err instanceof HttpError) {
    return jsonError(err.code, err.message, err.status, err.details);
  }
  const message = err instanceof Error ? err.message : "خطأ غير متوقع في الخادم";
  console.error(`[${context}] unexpected_error:`, message);
  return jsonError("INTERNAL_ERROR", "حدث خطأ داخلي في الخادم", 500);
}
