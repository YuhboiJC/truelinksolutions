import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "content-type" };
const BOT = /bot|crawl|spider|preview|headless|facebookexternalhit|slack|whatsapp|curl|wget|python|scanner|monitor|lighthouse/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const ok = new Response(JSON.stringify({ ok: true }), { headers: { ...CORS, "Content-Type": "application/json" } });
  try {
    const slug = (new URL(req.url).searchParams.get("s") ?? "").toLowerCase();
    const ua = req.headers.get("user-agent") ?? "";
    if (!/^[a-z0-9-]{3,80}$/.test(slug) || BOT.test(ua)) return ok;
    const { data: lead } = await admin.from("outreach_leads").select("id,church_name,demo_view_count,demo_first_viewed_at").ilike("demo_url", `%/demo/${slug}/%`).maybeSingle();
    if (!lead) return ok; // template or unknown demo: ignore
    // ignore repeat hits within 20 minutes (reloads, tab switching)
    const since = new Date(Date.now() - 20 * 60_000).toISOString();
    const { count } = await admin.from("demo_views").select("id", { count: "exact", head: true }).eq("lead_id", lead.id).gte("viewed_at", since);
    if ((count ?? 0) > 0) return ok;
    const now = new Date().toISOString();
    await admin.from("demo_views").insert({ lead_id: lead.id, slug, user_agent: ua.slice(0, 300) });
    await admin.from("outreach_leads").update({
      demo_view_count: (lead.demo_view_count ?? 0) + 1,
      demo_last_viewed_at: now,
      ...(lead.demo_first_viewed_at ? {} : { demo_first_viewed_at: now }),
    }).eq("id", lead.id);
    if (!lead.demo_first_viewed_at) {
      await admin.from("notifications").insert({ type: "demo_viewed", title: `${lead.church_name} opened their demo`, body: "They are looking at their sample dashboard right now or just did. A great time to call.", link: "/outreach" });
    }
    await admin.from("outreach_notes").insert({ lead_id: lead.id, type: "note", body: "Viewed their demo dashboard", created_by: "tracking" });
  } catch (_e) { /* never break the demo page */ }
  return ok;
});
