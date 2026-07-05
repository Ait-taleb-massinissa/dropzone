const API_URL = "https://api.lemonsqueezy.com/v1";

export function lemonSqueezyApiKey() {
  const apiKey = Deno.env.get("LEMON_SQUEEZY_API_KEY");
  if (!apiKey) throw new Error("LEMON_SQUEEZY_API_KEY is not configured.");
  return apiKey;
}

export async function lemonSqueezyRequest(path: string, body: Record<string, unknown>) {
  const response = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${lemonSqueezyApiKey()}`,
      Accept: "application/vnd.api+json",
      "Content-Type": "application/vnd.api+json"
    },
    body: JSON.stringify(body)
  });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};

  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { message: text };
  }

  if (!response.ok) {
    const errors = Array.isArray(parsed.errors)
      ? parsed.errors.map((item) => item.detail || item.title).filter(Boolean).join("; ")
      : "";
    const message = String(errors || parsed.message || `Lemon Squeezy returned HTTP ${response.status}`);
    throw new Error(message);
  }

  return parsed;
}

function bytesToHex(bytes: ArrayBuffer) {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;

  let result = 0;
  for (let index = 0; index < a.length; index += 1) {
    result |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return result === 0;
}

export async function verifyWebhookSignature(payload: string, signature: string | null) {
  if (!signature) return false;

  const secret = Deno.env.get("LEMON_SQUEEZY_WEBHOOK_SECRET");
  if (!secret) throw new Error("LEMON_SQUEEZY_WEBHOOK_SECRET is not configured.");

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const expected = bytesToHex(digest);
  return timingSafeEqual(expected, signature);
}

export function timestampToIso(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function numberFrom(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
