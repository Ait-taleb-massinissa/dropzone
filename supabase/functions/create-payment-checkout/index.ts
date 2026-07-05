import { lemonSqueezyRequest } from "../_shared/lemonsqueezy.ts";
import { corsHeaders, errorResponse, jsonResponse, readJson } from "../_shared/responses.ts";
import { requireUser } from "../_shared/supabase.ts";

const DEFAULT_RETURN_URL = "https://dropzone.app/billing/return";

function successUrl(returnUrl: string) {
  return `${returnUrl}${returnUrl.includes("?") ? "&" : "?"}payment=success`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { user } = await requireUser(req);
    const body = await readJson(req);
    const storeId = String(Deno.env.get("LEMON_SQUEEZY_STORE_ID") || "").trim();
    const variantId = String(Deno.env.get("LEMON_SQUEEZY_VARIANT_ID") || body.variantId || "").trim();
    const returnUrl = String(body.returnUrl || Deno.env.get("DROPZONE_BILLING_RETURN_URL") || DEFAULT_RETURN_URL);

    if (!storeId) throw new Error("LEMON_SQUEEZY_STORE_ID is not configured.");
    if (!variantId) throw new Error("LEMON_SQUEEZY_VARIANT_ID is not configured.");

    const checkout = await lemonSqueezyRequest("/checkouts", {
      data: {
        type: "checkouts",
        attributes: {
          checkout_data: {
            email: user.email || undefined,
            custom: {
              supabase_user_id: user.id
            }
          },
          product_options: {
            redirect_url: successUrl(returnUrl)
          },
          checkout_options: {
            embed: false,
            media: true
          },
          expires_at: null
        },
        relationships: {
          store: {
            data: {
              type: "stores",
              id: storeId
            }
          },
          variant: {
            data: {
              type: "variants",
              id: variantId
            }
          }
        }
      }
    });

    const data = checkout.data as Record<string, unknown> | undefined;
    const attributes = data?.attributes as Record<string, unknown> | undefined;
    const checkoutUrl = String(attributes?.url || "");
    if (!checkoutUrl) throw new Error("Lemon Squeezy did not return a checkout URL.");

    return jsonResponse({
      url: checkoutUrl,
      checkoutId: data?.id || null,
      variantId
    });
  } catch (error) {
    return errorResponse(error, "Could not create Lemon Squeezy checkout.");
  }
});
