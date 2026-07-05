import {
  numberFrom,
  timestampToIso,
  verifyWebhookSignature
} from "../_shared/lemonsqueezy.ts";
import { errorResponse, jsonResponse } from "../_shared/responses.ts";
import { adminClient } from "../_shared/supabase.ts";

// Ed25519 signing for offline license tokens
import nacl from "npm:tweetnacl@1.0.3";
import naclUtil from "npm:tweetnacl-util@0.15.1";

function base64UrlEncode(bytes: Uint8Array): string {
  return naclUtil.encodeBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return naclUtil.decodeBase64(padded);
}

const PRODUCT = "dropzone";
const KEY_PREFIX = "DZ2.";

function generateLicenseToken(
  userId: string,
  plan: string,
  type: string,
  expiresAt: number | null,
  customerId: string
): string {
  const privateKeyB64 = Deno.env.get("DROPZONE_LICENSE_PRIVATE_KEY") || "";
  if (!privateKeyB64) return "";

  const privateKey = base64UrlDecode(privateKeyB64);
  const payload = {
    product: PRODUCT,
    plan,
    type,
    customerId,
    customer: customerId,
    issuedAt: Date.now(),
    expiresAt
  };

  const payloadJson = naclUtil.decodeUTF8(JSON.stringify(payload));
  const signature = nacl.sign.detached(payloadJson, privateKey);

  const payloadB64 = base64UrlEncode(payloadJson);
  const signatureB64 = base64UrlEncode(signature);

  return `${KEY_PREFIX}${payloadB64}.${signatureB64}`;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

async function extendLicense(supabase: any, payment: {
  id: string;
  user_id: string;
  access_days: number;
}) {
  const now = new Date();
  const { data: existing, error: readError } = await supabase
    .from("license_entitlements")
    .select("current_period_end,license_token")
    .eq("user_id", payment.user_id)
    .maybeSingle();

  if (readError) throw readError;

  const previousEnd = existing?.current_period_end
    ? new Date(existing.current_period_end)
    : null;
  const startsAt = previousEnd && previousEnd.getTime() > now.getTime() ? previousEnd : now;
  const endsAt = addDays(startsAt, payment.access_days);
  const expiresAtMs = payment.access_days > 365 * 100 ? null : endsAt.getTime();

  // Generate a signed offline license token
  const licenseToken = existing?.license_token || generateLicenseToken(
    payment.user_id,
    "pro",
    payment.access_days > 365 * 100 ? "lifetime" : "subscription",
    expiresAtMs,
    payment.user_id
  );

  const { error } = await supabase
    .from("license_entitlements")
    .upsert({
      user_id: payment.user_id,
      plan: "pro",
      status: "active",
      current_period_start: startsAt.toISOString(),
      current_period_end: endsAt.toISOString(),
      source_payment_id: payment.id,
      license_token: licenseToken || null
    }, { onConflict: "user_id" });

  if (error) throw error;
}

async function resolveUserId(supabase: any, explicitUserId: unknown, email: unknown) {
  const userId = String(explicitUserId || "").trim();
  if (userId) return userId;

  const userEmail = String(email || "").trim().toLowerCase();
  if (!userEmail) return "";

  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .ilike("email", userEmail)
    .maybeSingle();

  if (error) throw error;
  return data?.id || "";
}

async function setSubscriptionLicense(supabase: any, payload: any, active: boolean) {
  const custom = payload.meta?.custom_data || payload.data?.attributes?.custom_data || {};
  const attributes = payload.data?.attributes || {};
  const userId = await resolveUserId(supabase, custom.supabase_user_id, attributes.user_email);
  if (!userId) throw new Error("Missing Supabase user mapping.");

  const subscriptionId = String(payload.data?.id || "");
  const renewsAt = timestampToIso(attributes.renews_at);
  const endsAt = timestampToIso(attributes.ends_at);
  const currentPeriodEnd = active ? (renewsAt || endsAt) : endsAt;

  if (!currentPeriodEnd) return;

  const { error } = await supabase
    .from("license_entitlements")
    .upsert({
      user_id: userId,
      plan: active ? "pro" : "free",
      status: active ? "active" : String(attributes.status || "inactive"),
      current_period_start: new Date().toISOString(),
      current_period_end: currentPeriodEnd,
      source_payment_id: subscriptionId
    }, { onConflict: "user_id" });

  if (error) throw error;
}

async function handleOrderCreated(supabase: any, payload: any) {
  const attributes = payload.data?.attributes || {};
  const custom = payload.meta?.custom_data || attributes.custom_data || {};
  const userId = await resolveUserId(supabase, custom.supabase_user_id, attributes.user_email);
  if (!userId) throw new Error("Missing Supabase user mapping.");

  const orderId = String(payload.data?.id || "");
  const accessDays = numberFrom(Deno.env.get("DROPZONE_PRO_ACCESS_DAYS"), 30);
  const amount = numberFrom(attributes.total, 0);
  const currency = String(attributes.currency || "usd").toLowerCase();

  const { data: existingPayment, error: existingError } = await supabase
    .from("payments")
    .select("id,status,access_days")
    .eq("id", orderId)
    .maybeSingle();

  if (existingError) throw existingError;
  if (existingPayment?.status === "paid") return;

  const { error } = await supabase
    .from("payments")
    .upsert({
      id: orderId,
      user_id: userId,
      provider: "lemonsqueezy",
      provider_checkout_id: String(attributes.identifier || orderId),
      amount,
      currency,
      status: "paid",
      access_days: accessDays,
      paid_at: timestampToIso(attributes.created_at) || new Date().toISOString(),
      provider_payload: payload
    }, { onConflict: "id" });

  if (error) throw error;

  await extendLicense(supabase, {
    id: orderId,
    user_id: userId,
    access_days: accessDays
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const body = await req.text();
    const signature = req.headers.get("X-Signature");
    const valid = await verifyWebhookSignature(body, signature);
    if (!valid) return jsonResponse({ error: "Invalid signature." }, 403);

    const payload = JSON.parse(body);
    const eventName = String(payload.meta?.event_name || "");
    const supabase = adminClient();

    if (eventName === "order_created") {
      await handleOrderCreated(supabase, payload);
    }

    if (["subscription_created", "subscription_updated", "subscription_resumed"].includes(eventName)) {
      await setSubscriptionLicense(supabase, payload, true);
    }

    if (["subscription_cancelled", "subscription_expired"].includes(eventName)) {
      await setSubscriptionLicense(supabase, payload, false);
    }

    return jsonResponse({ received: true });
  } catch (error) {
    return errorResponse(error, "Lemon Squeezy webhook failed.", 400);
  }
});
