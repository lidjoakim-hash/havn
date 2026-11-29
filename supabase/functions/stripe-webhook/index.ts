// Stripe webhook: keeps public.subscriptions in step with Stripe, which is what is_plus() reads.
// Deploy: Supabase → Edge Functions → stripe-webhook, turn OFF "Verify JWT" (Stripe calls it, signature is checked here).
// Secrets: STRIPE_WEBHOOK_SECRET (whsec_… from Stripe → Developers → Webhooks, endpoint = this function's URL).
// Events to send: customer.subscription.created, customer.subscription.updated, customer.subscription.deleted.
import { createClient } from "jsr:@supabase/supabase-js@2";

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function verify(raw: string, header: string, secret: string): Promise<boolean> {
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const t = parts["t"]; const sig = header.split(",").filter((x) => x.startsWith("v1=")).map((x) => x.slice(3));
  if (!t || !sig.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = hex(await crypto.subtle.sign("HMAC", k, enc.encode(`${t}.${raw}`)));
  return sig.some((s) => s.length === mac.length && s === mac);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method_not_allowed", { status: 405 });
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!secret) return new Response("not_configured", { status: 503 });
  const raw = await req.text();
  if (!(await verify(raw, req.headers.get("stripe-signature") ?? "", secret))) return new Response("bad_signature", { status: 400 });

  const ev = JSON.parse(raw);
  if (!String(ev.type).startsWith("customer.subscription.")) return new Response("ignored", { status: 200 });
  const s = ev.data.object;
  const userId = s.metadata?.user_id;
  if (!userId) return new Response("no_user", { status: 200 });

  const status = ev.type.endsWith(".deleted") ? "canceled"
    : s.status === "active" ? "active" : s.status === "trialing" ? "trialing" : s.status === "past_due" ? "past_due"
    : s.status === "canceled" ? "canceled" : "inactive";
  const interval = s.items?.data?.[0]?.price?.recurring?.interval;
  const periodEnd = s.current_period_end ?? s.items?.data?.[0]?.current_period_end;

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY")!);
  const { error } = await db.from("subscriptions").upsert({
    user_id: userId,
    plan: "plus",
    period: interval === "month" ? "month" : "year",
    status,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    cancel_at_period_end: !!s.cancel_at_period_end,
    provider: "stripe",
    provider_customer_id: String(s.customer ?? ""),
    provider_subscription_id: String(s.id ?? ""),
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) { console.error("upsert_failed", error.message); return new Response("db_error", { status: 500 }); }
  return new Response("ok", { status: 200 });
});
