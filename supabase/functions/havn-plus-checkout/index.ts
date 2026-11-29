// Havn Plus checkout: creates a hosted Stripe Checkout subscription for the signed-in user.
// Deploy: Supabase → Edge Functions → havn-plus-checkout (leave "Verify JWT" ON, the user must be signed in).
// Secret (Edge Functions → Secrets): STRIPE_SECRET_KEY. Prices are fixed here, never taken from the browser.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SITE = "https://havncareerhub.com";
const PRICES = { month: { amount: 9900, interval: "month" }, year: { amount: 79000, interval: "year" } } as const;
const CORS = { "Access-Control-Allow-Origin": SITE, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) return json({ error: "payments_not_configured" }, 503);

  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  const user = u?.user;
  if (!user) return json({ error: "signin" }, 401);

  const body = await req.json().catch(() => ({}));
  const period = body?.period === "month" ? "month" : "year";
  const pr = PRICES[period];

  const p = new URLSearchParams();
  p.set("mode", "subscription");
  p.set("locale", "auto");
  p.set("client_reference_id", user.id);
  if (user.email) p.set("customer_email", user.email);
  p.set("success_url", `${SITE}/#plus?betalt=1`);
  p.set("cancel_url", `${SITE}/#plus`);
  p.set("line_items[0][quantity]", "1");
  p.set("line_items[0][price_data][currency]", "nok");
  p.set("line_items[0][price_data][unit_amount]", String(pr.amount));
  p.set("line_items[0][price_data][recurring][interval]", pr.interval);
  p.set("line_items[0][price_data][product_data][name]", "Havn Plus");
  p.set("subscription_data[metadata][user_id]", user.id);
  p.set("subscription_data[metadata][period]", period);

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: p,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) { console.error("stripe_error", res.status, data?.error?.type, data?.error?.code); return json({ error: "checkout_failed" }, 502); }
  return json({ url: data.url });
});
