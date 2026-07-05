/**
 * DropZone issue-license — generates signed Ed25519 license tokens.
 *
 * This function creates a cryptographically signed license key after a
 * successful payment. The license key follows the format:
 *   DZ2.<base64url(payloadJSON)>.<base64url(signature)>
 *
 * The payload is signed with the DropZone Ed25519 private key (stored as
 * a Supabase secret). The app verifies it with the embedded public key.
 *
 * Only the Supabase service role can call this (admin access).
 */
import { adminClient } from "../_shared/supabase.ts";
import { corsHeaders, errorResponse, jsonResponse, readJson } from "../_shared/responses.ts";

// Ed25519 signing via tweetnacl running in Deno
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

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

/**
 * Generate a signed license token for a given user and plan.
 * Returns a license string like DZ2.<payload>.<signature>
 */
async function generateLicenseToken(
  userId: string,
  plan: string,
  type: string,
  expiresAt: number | null,
  customerId: string
): Promise<string> {
  const privateKeyB64 = requiredEnv("DROPZONE_LICENSE_PRIVATE_KEY");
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

/**
 * Issue a license for a subscription user (after webhook confirms payment).
 * Called by the admin or triggered after lemonsqueezy-webhook processes an order.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Verify admin access via service role key
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!token || token !== serviceRoleKey) {
    return jsonResponse({ error: "Unauthorized." }, 403);
  }

  try {
    const body = await readJson(req);
    const userId = String(body.userId || "").trim();
    const plan = String(body.plan || "pro").trim().toLowerCase();
    const type = String(body.type || "subscription").trim().toLowerCase();
    const expiresAt = body.expiresAt ? Number(body.expiresAt) : null;
    const customerId = String(body.customerId || body.customer || userId).trim();

    if (!userId) throw new Error("userId is required.");
    if (!["pro", "lifetime"].includes(plan)) throw new Error("Plan must be 'pro' or 'lifetime'.");

    const supabase = adminClient();

    // Generate the signed license token
    const licenseToken = await generateLicenseToken(userId, plan, type, expiresAt, customerId);

    // Store the license token in the database
    const { error: upsertError } = await supabase
      .from("license_entitlements")
      .upsert({
        user_id: userId,
        plan: "pro",
        status: "active",
        current_period_start: new Date().toISOString(),
        current_period_end: expiresAt ? new Date(expiresAt * 1000).toISOString() : null,
        source_payment_id: body.paymentId || null
      }, { onConflict: "user_id" });

    if (upsertError) throw upsertError;

    return jsonResponse({
      ok: true,
      licenseToken,
      userId,
      plan,
      type,
      expiresAt
    });
  } catch (error) {
    return errorResponse(error, "Could not issue license.");
  }
});
