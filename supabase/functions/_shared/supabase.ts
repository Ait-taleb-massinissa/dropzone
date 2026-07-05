import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function requiredEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

export function adminClient() {
  return createClient(
    requiredEnv("SUPABASE_URL"),
    requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    }
  );
}

export async function requireUser(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    const error = new Error("Missing bearer token.");
    (error as Error & { status?: number }).status = 401;
    throw error;
  }

  const supabase = adminClient();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    const authError = new Error(error?.message || "Invalid bearer token.");
    (authError as Error & { status?: number }).status = 401;
    throw authError;
  }

  return { supabase, user: data.user };
}
