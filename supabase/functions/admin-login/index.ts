import { handleCors } from "../_shared/cors.ts";
import { getAnonClient, getServiceClient } from "../_shared/supabase.ts";
import { handleEdgeError, HttpError, jsonOk, parseJsonBody } from "../_shared/response.ts";

interface LoginBody {
  username?: string;
  email?: string;
  password?: string;
}

Deno.serve(async (req: Request) => {
  const cors = handleCors(req);
  if (cors) return cors;

  try {
    if (req.method !== "POST") {
      throw new HttpError("METHOD_NOT_ALLOWED", "الطريقة غير مسموحة", 405);
    }

    const body = await parseJsonBody<LoginBody>(req);
    const rawIdentifier = String(body.username ?? body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");

    if (!rawIdentifier || !password) {
      throw new HttpError("MISSING_CREDENTIALS", "اسم المستخدم وكلمة المرور مطلوبان", 400);
    }

    // Map plain username (e.g. "admin") to internal Supabase Auth email
    const adminDomain = Deno.env.get("ADMIN_AUTH_DOMAIN") ?? "saudi-institute.local";
    const email = rawIdentifier.includes("@") ? rawIdentifier : `${rawIdentifier}@${adminDomain}`;

    const anon = getAnonClient();
    const { data: authData, error: authErr } = await anon.auth.signInWithPassword({
      email,
      password,
    });

    if (authErr || !authData.session || !authData.user) {
      throw new HttpError("INVALID_CREDENTIALS", "اسم المستخدم أو كلمة المرور غير صحيحة", 401);
    }

    const service = getServiceClient();
    const { data: adminRow, error: adminErr } = await service
      .from("admin_users")
      .select("user_id, email, role")
      .eq("user_id", authData.user.id)
      .eq("role", "admin")
      .maybeSingle();

    if (adminErr || !adminRow) {
      throw new HttpError("FORBIDDEN", "هذا الحساب غير مصرح له بإدارة المنصة", 403);
    }

    return jsonOk({
      access_token: authData.session.access_token,
      refresh_token: authData.session.refresh_token,
      expires_at: authData.session.expires_at,
      user: {
        id: authData.user.id,
        email: adminRow.email,
      },
    });
  } catch (err) {
    return handleEdgeError(err, "admin-login");
  }
});
