import { admin, getSetting } from "../_shared/db.ts";

// Receives Resend delivery events for outreach emails and records exactly what happened and when.
// Webhook URL (configured in Resend): https://<project>.supabase.co/functions/v1/email-events?s=<outreach_webhook_secret>
Deno.serve(async (req) => {
  const url = new URL(req.url);
  const secret = await getSetting("outreach_webhook_secret");
  if (!secret || url.searchParams.get("s") !== secret) return new Response("forbidden", { status: 403 });
  const ev = await req.json().catch(() => null);
  const type = String(ev?.type ?? "").replace(/^email\./, "");
  const rid = ev?.data?.email_id as string | undefined;
  if (!type || !rid) return new Response("ignored");

  const { data: send } = await admin.from("outreach_sends").select("id,lead_id,kind,open_count,click_count,opened_at").eq("resend_id", rid).maybeSingle();
  if (!send) return new Response("not an outreach email"); // newsletter and other mail are handled elsewhere

  const at = ev.created_at ?? new Date().toISOString();
  const detail: Record<string, unknown> = {};
  if (ev.data?.click?.link) detail.link = ev.data.click.link;
  if (ev.data?.bounce?.message) detail.message = String(ev.data.bounce.message).slice(0, 300);
  if (ev.data?.bounce?.type) detail.bounce_type = ev.data.bounce.type;
  await admin.from("outreach_email_events").upsert({ send_id: send.id, resend_id: rid, type, occurred_at: at, data: detail }, { onConflict: "resend_id,type,occurred_at", ignoreDuplicates: true });

  const patch: Record<string, unknown> = { last_event_at: at };
  // keep the most meaningful status on the row: opened beats delivered
  if (type !== "delivered" || !send.opened_at) patch.last_event = type;
  if (type === "delivered") patch.delivered_at = at;
  if (type === "opened") { patch.open_count = (send.open_count ?? 0) + 1; if (!send.opened_at) patch.opened_at = at; }
  if (type === "clicked") patch.click_count = (send.click_count ?? 0) + 1;
  await admin.from("outreach_sends").update(patch).eq("id", send.id);

  if (type === "opened" && !send.opened_at) {
    const { data: lead } = await admin.from("outreach_leads").select("church_name").eq("id", send.lead_id).maybeSingle();
    await admin.from("notifications").insert({
      type: "email_opened",
      title: `${lead?.church_name ?? "A church"} opened your ${send.kind === "demo" ? "demo" : "intro"} email`,
      body: "A good moment to call them. (Opens are not always exact: some email apps pre-load messages.)",
      link: "/outreach",
    });
  }

  if (type === "bounced" || type === "complained") {
    const to = String(ev.data?.to?.[0] ?? "").toLowerCase();
    if (to) await admin.from("outreach_suppressions").upsert({ email: to, reason: `email.${type}` });
    if (type === "complained" && to) await admin.from("outreach_leads").update({ status: "do_not_contact", updated_at: new Date().toISOString() }).ilike("email", to);
    await admin.from("outreach_notes").insert({ lead_id: send.lead_id, type: "note", body: type === "bounced" ? "Email bounced (that address did not accept it). Call the church instead." : "Recipient marked the email as spam. Marked do not contact.", created_by: "system" });
  }
  return new Response("ok");
});
