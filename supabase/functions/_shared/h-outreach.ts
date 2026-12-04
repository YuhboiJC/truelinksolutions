// Church outreach: import (deduped), manual sends, status changes, unsubscribe, Resend webhook. Nothing sends automatically.
import { admin, getSetting, requireAdmin } from "./db.ts";
import { json, preflight } from "./http.ts";

const SITE = "https://truelinksolutions.com";
const BOOK = "https://calendly.com/truelinksolutions-info";
let FROM = "Josh McLaughlin <jmclaughlin@truelinksolutions.com>";
async function loadFrom() { const v = await getSetting("outreach_from"); if (v) FROM = v; }
const REPLY_TO = "info@truelinksolutions.com";
const ADDRESS = "TrueLink Solutions, 3404 Lucerne Terr, Port Charlotte, FL";
const STATUSES = ["new", "emailed", "engaged", "customer", "follow_up_later", "do_not_contact"];
const FREEMAIL = /^(gmail|yahoo|hotmail|outlook|aol|icloud|comcast|att|bellsouth|live|msn)\./i;

const unsubUrl = (t: string) => `${SITE}/unsubscribe.html?outreach=${encodeURIComponent(t)}`;
const footer = (t: string) => `${ADDRESS}\nNot a fit? Just reply "stop" or opt out here: ${unsubUrl(t)}`;

const TITLES = /^(pastor|pst\.?|rev\.?|reverend|dr\.?|father|fr\.?|elder|deacon|minister|bishop)$/i;
function greeting(name?: string | null) {
  const t = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!t.length) return "Hi there,";
  if (TITLES.test(t[0])) return t[1] ? `Hi ${/^pastor$|^pst/i.test(t[0]) ? "Pastor" : t[0].replace(/\.$/, "")} ${t[1]},` : "Hi there,";
  return `Hi ${t[0]},`;
}

// Plain-looking HTML copy of the same text. Needed so opens can be recorded; no images, buttons or styling beyond a normal email.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function toHtml(text: string) {
  const linked = esc(text).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, (u) => `<a href="${u}">${u}</a>`);
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#222">${linked.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, "<br>")}</p>`).join("")}</div>`;
}

export function coldEmail(lead: { church_name: string; contact_name?: string | null; unsubscribe_token: string; demo_url?: string | null }) {
  const subject = `Quick question, ${lead.church_name}`;
  const body = `${greeting(lead.contact_name)}

My name is Josh McLaughlin. My wife and I run the tech side at our own church: the website, the livestream, social media, the newsletter. I know how much of Sunday turns into a Monday pile of administration tasks for a handful of volunteers.

That's why I built TrueLink. It keeps members and visitors, volunteer scheduling, giving, announcements and the weekly posts from your sermon in one place, so your team spends less time on paperwork and more time with people. You shouldn't have to hire more staff or find more volunteers just to keep things running.

Before the holidays I'm bringing on a small group of churches. Anyone who joins gets first access to TrueLink Live, a livestream tool we're testing right now. Think ProPresenter, but simple enough that any volunteer can run it without training.

Can I ask you something? What's the one thing that takes the most time or causes the most headaches for your team each week? Visitor follow-up, scheduling volunteers, getting announcements out, something else?

Just reply with a sentence or two. I'll build a sample dashboard around ${lead.church_name} that shows how TrueLink could handle it, and you can try it out for yourself, no cost and no commitment. If you'd rather talk it through, here's my calendar: ${BOOK}

Blessings,
Josh McLaughlin
TrueLink Solutions

${footer(lead.unsubscribe_token)}`;
  return { subject, body };
}

export function demoEmail(lead: { church_name: string; contact_name?: string | null; unsubscribe_token: string; demo_url?: string | null }) {
  const subject = `The sample dashboard for ${lead.church_name}`;
  const body = `${greeting(lead.contact_name)}

Josh from TrueLink here. I put together a sample dashboard for ${lead.church_name}: ${lead.demo_url}

Everything on it is sample data, so the numbers aren't real. It's just meant to show how your members, volunteers, giving and weekly content could look in one place.

If you want to talk it through, here's my calendar: ${BOOK}. Or reply "trial" and I'll set you up with a free week to try it.

Blessings,
Josh

${footer(lead.unsubscribe_token)}`;
  return { subject, body };
}

async function resendKey() {
  return Deno.env.get("RESEND_API_KEY") || await getSetting("resend_api_key");
}

async function sendOne(lead: any, kind = "cold", custom?: { subject: string; body: string }) {
  await loadFrom();
  const key = await resendKey();
  if (!key) throw new Error("RESEND_API_KEY is not set");
  const { subject, body } = custom ?? (kind === "demo" ? demoEmail(lead) : coldEmail(lead));
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `outreach-${lead.id}-${kind}-${lead.last_emailed_at ?? "0"}` },
    body: JSON.stringify({
      from: FROM, to: [lead.email], subject, text: body, html: toHtml(body), reply_to: REPLY_TO,
      headers: {
        "List-Unsubscribe": `<${unsubUrl(lead.unsubscribe_token)}>, <mailto:${REPLY_TO}?subject=unsubscribe>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    }),
  });
  const out = await res.json().catch(() => ({}));
  const ok = res.ok;
  await admin.from("outreach_sends").insert({
    lead_id: lead.id, kind, subject, body, resend_id: out.id ?? null,
    status: ok ? "sent" : "failed", error: ok ? null : JSON.stringify(out).slice(0, 500),
  });
  if (!ok) throw new Error(`Resend ${res.status}: ${JSON.stringify(out).slice(0, 200)}`);
  return out.id as string;
}

async function suppressed(): Promise<Set<string>> {
  const { data } = await admin.from("outreach_suppressions").select("email");
  return new Set((data ?? []).map((r) => r.email.toLowerCase()));
}

export async function importLeads(rows: any[]) {
  const sup = await suppressed();
  let added = 0, dupes = 0, blocked = 0, invalid = 0;
  const { data: existingDomains } = await admin.from("outreach_leads").select("domain,church_name");
  const seenChurch = new Set((existingDomains ?? []).map((r) => (r.church_name ?? "").toLowerCase().trim()));
  for (const r of rows) {
    const rawEmail = String(r.email ?? "").trim().toLowerCase();
    const email = rawEmail || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { invalid++; continue; }
    if (!email && !String(r.phone ?? "").trim()) { invalid++; continue; }
    if (email && sup.has(email)) { blocked++; continue; }
    const name = String(r.church_name ?? "").trim();
    if (!name) { invalid++; continue; }
    const domain = email ? email.split("@")[1] : "";
    const { data: existing } = email ? await admin.from("outreach_leads").select("id").ilike("email", email).maybeSingle() : { data: null };
    if (existing) { dupes++; continue; }
    if (seenChurch.has(name.toLowerCase())) { dupes++; continue; }
    seenChurch.add(name.toLowerCase());
    const { error } = await admin.from("outreach_leads").insert({
      church_name: name, contact_name: r.contact_name || null, email, phone: r.phone || null,
      city: r.city || null, county: r.county || null, website: r.website || null,
      domain: !domain || FREEMAIL.test(domain) ? null : domain, size_signal: r.size_signal || null,
      notes: r.notes || null, priority: r.priority || null, source: r.source ?? "research",
    });
    if (error) dupes++; else added++;
  }
  return { added, dupes, blocked, invalid };
}

export async function setStatus(id: string, status: string, extra: { follow_up_on?: string; note?: string; by?: string }) {
  if (!STATUSES.includes(status)) throw new Error("Bad status");
  const { data: lead } = await admin.from("outreach_leads").select("*").eq("id", id).single();
  if (!lead) throw new Error("Lead not found");
  const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (extra.follow_up_on) patch.follow_up_on = extra.follow_up_on;
  if (status === "engaged") patch.last_reply_at = new Date().toISOString();
  if (status === "do_not_contact" && lead.email) {
    await admin.from("outreach_suppressions").upsert({ email: lead.email.toLowerCase(), reason: "do_not_contact" });
  }
  await admin.from("outreach_leads").update(patch).eq("id", id);
  await admin.from("outreach_notes").insert({ lead_id: id, type: "status", body: `Status → ${status}${extra.note ? `: ${extra.note}` : ""}${extra.follow_up_on ? ` (${extra.follow_up_on})` : ""}`, created_by: extra.by });
}

export async function handleOutreach(req: Request): Promise<Response> {
  const pre = preflight(req); if (pre) return pre;
  const path = new URL(req.url).pathname.replace(/\/+$/, "");

  if (path.endsWith("/unsubscribe")) {
    const { token } = await req.json().catch(() => ({ token: "" }));
    if (/^[0-9a-f-]{36}$/i.test(String(token))) {
      const { data } = await admin.from("outreach_leads").select("id").eq("unsubscribe_token", token).maybeSingle();
      if (data) await setStatus(data.id, "do_not_contact", { note: "opted out via link" });
    }
    return json(req, { ok: true });
  }
  if (path.endsWith("/webhook")) {
    // Superseded by the email-events function; kept so old webhook URLs do not error.
    return json(req, { ok: true });
  }

  const adminEmail = await requireAdmin(req);
  if (!adminEmail) return json(req, { ok: false, error: "Not authorized" }, 401);
  const b = await req.json().catch(() => ({}));
  try {
    switch (b.action) {
      case "import": return json(req, { ok: true, ...(await importLeads(b.rows ?? [])) });
      case "preview": {
        const { data: l } = await admin.from("outreach_leads").select("*").eq("id", b.id).single();
        return json(req, { ok: true, ...(b.kind === "demo" ? demoEmail(l) : coldEmail(l)) });
      }
      case "set_status": await setStatus(b.id, b.status, { follow_up_on: b.follow_up_on, note: b.note, by: adminEmail }); return json(req, { ok: true });
      case "send_test": {
        await loadFrom();
        const lead = { id: crypto.randomUUID(), email: b.to, church_name: "Sample Community Church", contact_name: "Josh", unsubscribe_token: crypto.randomUUID() };
        const key = await resendKey(); if (!key) throw new Error("No Resend key");
        const { subject, body } = coldEmail(lead);
        const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: FROM, to: [b.to], subject: `[TEST] ${subject}`, text: body, html: toHtml(body), reply_to: REPLY_TO }) });
        if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
        return json(req, { ok: true });
      }
      case "send_lead": {
        const kind = b.kind === "demo" ? "demo" : "cold";
        const { data: lead } = await admin.from("outreach_leads").select("*").eq("id", b.id).single();
        if (!lead) throw new Error("Lead not found");
        if (!lead.email) throw new Error("No email address on file for this church. Call them instead.");
        if (lead.status === "do_not_contact" || (await suppressed()).has(lead.email.toLowerCase())) throw new Error("This church has opted out. Not sent.");
        if (kind === "cold") {
          if (lead.first_emailed_at) throw new Error("This church was already emailed. Use 'Email the demo' or call instead.");
          const cap = Number(await getSetting("outreach_daily_cap") ?? 25);
          const { count } = await admin.from("outreach_sends").select("id", { count: "exact", head: true })
            .eq("kind", "cold").neq("status", "failed").gte("sent_at", new Date(Date.now() - 20 * 3600_000).toISOString());
          if ((count ?? 0) >= cap) throw new Error(`Daily limit of ${cap} intro emails reached (keeps our email reputation healthy). Make calls today and send more tomorrow.`);
        } else {
          if (!lead.demo_url) throw new Error("Add the demo link first.");
        }
        // Edited email from the preview window. The opt-out footer is always kept (legal requirement).
        let custom: { subject: string; body: string } | undefined;
        const eSub = String(b.subject ?? "").trim().slice(0, 200);
        let eBody = String(b.body ?? "").trim().slice(0, 8000);
        if (eSub && eBody) {
          if (!eBody.includes(unsubUrl(lead.unsubscribe_token))) eBody = `${eBody}\n\n${footer(lead.unsubscribe_token)}`;
          if (kind === "demo" && lead.demo_url && !eBody.includes(lead.demo_url)) throw new Error("The demo link was removed from the email. Put it back, or it cannot be tracked.");
          custom = { subject: eSub, body: eBody };
        }
        await sendOne(lead, kind, custom);
        const now = new Date().toISOString();
        const patch: Record<string, unknown> = { last_emailed_at: now, updated_at: now };
        if (!lead.first_emailed_at) { patch.first_emailed_at = now; if (lead.status === "new") patch.status = "emailed"; }
        if (kind === "demo") patch.demo_sent_at = now;
        await admin.from("outreach_leads").update(patch).eq("id", lead.id);
        await admin.from("outreach_notes").insert({ lead_id: lead.id, type: kind === "demo" ? "demo" : "note", body: (kind === "demo" ? `Demo emailed: ${lead.demo_url}` : "Intro email sent") + (custom ? " (edited before sending)" : ""), created_by: adminEmail });
        return json(req, { ok: true });
      }
      case "log_call": {
        const outcome = String(b.outcome ?? "");
        await admin.from("outreach_notes").insert({ lead_id: b.id, type: "call", body: `Call: ${outcome}${b.note ? ` - ${b.note}` : ""}`, created_by: adminEmail });
        await admin.from("outreach_leads").update({ updated_at: new Date().toISOString(), ...(outcome !== "Wrong number" ? { last_called_at: new Date().toISOString() } : {}) }).eq("id", b.id);
        return json(req, { ok: true });
      }
      case "settings": {
        for (const k of ["outreach_daily_cap"]) if (b[k] !== undefined) await admin.from("app_settings").upsert({ key: k, value: String(b[k]) });
        return json(req, { ok: true });
      }
      case "get_settings": {
        const { count: sent20 } = await admin.from("outreach_sends").select("id", { count: "exact", head: true }).eq("kind", "cold").neq("status", "failed").gte("sent_at", new Date(Date.now() - 20 * 3600_000).toISOString());
        return json(req, { ok: true, sent_recent: sent20 ?? 0, outreach_daily_cap: await getSetting("outreach_daily_cap") });
      }
      default: return json(req, { ok: false, error: "Unknown action" }, 400);
    }
  } catch (e) { return json(req, { ok: false, error: (e as Error).message }, 500); }
}
