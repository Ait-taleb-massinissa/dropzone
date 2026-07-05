import { corsHeaders, errorResponse, jsonResponse } from "../_shared/responses.ts";
import { requireUser } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { supabase, user } = await requireUser(req);
    const { data, error } = await supabase
      .from("license_entitlements")
      .select("plan,status,current_period_start,current_period_end,source_payment_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) throw error;

    const currentPeriodEnd = data?.current_period_end ? new Date(data.current_period_end) : null;
    const active = Boolean(
      data &&
      data.status === "active" &&
      currentPeriodEnd &&
      currentPeriodEnd.getTime() > Date.now()
    );

    return jsonResponse({
      plan: active ? "pro" : "free",
      status: active ? "active" : data?.status || "free",
      active,
      paymentId: data?.source_payment_id || null,
      currentPeriodEnd: active ? data?.current_period_end : null,
      cancelAtPeriodEnd: false
    });
  } catch (error) {
    return errorResponse(error, "Could not load license status.");
  }
});
