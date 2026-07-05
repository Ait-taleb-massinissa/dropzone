export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

export function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
}

export function errorResponse(error: unknown, fallback = "Unexpected error", status = 400) {
  const message = error instanceof Error ? error.message : fallback;
  const errorStatus = typeof error === "object" && error && "status" in error
    ? Number((error as { status?: number }).status) || status
    : status;

  return jsonResponse({ error: message }, errorStatus);
}

export async function readJson(req: Request) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}
