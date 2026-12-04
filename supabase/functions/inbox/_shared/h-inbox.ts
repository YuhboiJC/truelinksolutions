// Business inbox: syncs info@ mailbox into HQ (Hostinger Mail API), matches replies to outreach leads, flags Calendly bookings.
import { admin, getSetting, requireAdmin } from "../../_shared/db.ts";
import { json, preflight } from "../../_shared/http.ts";

const API = "https://api.mail.hostinger.com/api/v1";
const SELF = "info@truelinksolutions.com";

async function mail(path: string) {
  const token = await getSetting("hostinger_mail_token");
  if (!token) throw new Error("Mailbox token not set");
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (!r.ok) throw new Error(`Mail API ${r.status}`);
  return await r.json();
}

function classify(from: string, subject: string, leads: Map<string, string>, domains: Map<string, string>) {
  const f = from.toLowerCase();
  if (f === SELF) return { kind: "system", lead: null as string | null };
  if (/@(.*\.)?calendly\.com$/.test(f)) return { kind: /new event|invitee|scheduled|confirmed/i.test(subject) ? "calendly" : "other", lead: null };
  const dom = f.split("@")[1] ?? "";
  const lead = leads.get(f) ?? domains.get(dom) ?? null;
  return { kind: lead ? "reply" : "other", lead };
}

export async function syncInbox(): Promise<{ added: number }> {
  const id = await getSetting("hostinger_mailbox_id");
  if (!id) throw new Error("Mailbox id not set");
  const list = await mail(`/mailboxes/${id}/folders/INBOX/messages?page=1&perPage=50&sort=-uid`);
  const msgs: any[] = list?.data ?? [];
  if (!msgs.length) return { added: 0 };
  const keys = msgs.map((m) => String(m.messageId ?? `uid-${m.uid}`));
  const { data: have } = await admin.from("inbox_messages").select("message_key").in("message_key", keys);
  const seen = new Set((have ?? []).map((r) => r.message_key));
  const fresh = msgs.filter((m) => !seen.has(String(m.messageId ?? `uid-${m.uid}`))).sort((a, b) => a.uid - b.uid);
  if (!fresh.length) return { added: 0 };

  const { data: leadRows } = await admin.from("outreach_leads").select("id,email,domain");
  const leads = new Map<string, string>(), domains = new Map<string, string>();
  for (const l of leadRows ?? []) {
    if (l.email) leads.set(l.email.toLowerCase(), l.id);
    if (l.domain) domains.set(String(l.domain).toLowerCase(), l.id);
  }

  let added = 0;
  for (const m of fresh) {
    const fromEmail = String(m.from?.address ?? "").toLowerCase();
    const subject = String(m.subject ?? "");
    let text = "";
    try { const t = await mail(`/mailboxes/${id}/folders/INBOX/messages/${m.uid}/text`); text = String(t?.data?.text ?? "").slice(0, 60000); } catch { /* keep going */ }
    const c = classify(fromEmail, subject, leads, domains);
    const { error } = await admin.from("inbox_messages").insert({
      message_key: String(m.messageId ?? `uid-${m.uid}`), mail_uid: m.uid, folder: "INBOX",
      from_name: m.from?.name ?? null, from_email: fromEmail, to_email: m.to?.[0]?.address ?? null,
      subject, body_text: text, received_at: m.date, kind: c.kind, lead_id: c.lead,
      read_at: (m.flags ?? []).includes("\\Seen") ? m.date : null,
    });
    if (error) continue;
    added++;
    if (c.kind === "reply" && c.lead) {
      await admin.from("outreach_leads").update({ last_reply_at: m.date, updated_at: new Date().toISOString() }).eq("id", c.lead);
      await admin.from("outreach_notes").insert({ lead_id: c.lead, type: "reply", body: `Reply received: ${subject}`, created_by: fromEmail });
    }
  }
  return { added };
}

export async function handleInbox(req: Request): Promise<Response> {
  const pre = preflight(req); if (pre) return pre;
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  if (path.endsWith("/mail-webhook")) {
    const secret = await getSetting("outreach_webhook_secret");
    if (!secret || url.searchParams.get("s") !== secret) return json(req, { ok: false }, 403);
    try { return json(req, { ok: true, ...(await syncInbox()) }); } catch (e) { return json(req, { ok: false, error: (e as Error).message }, 500); }
  }
  const who = await requireAdmin(req);
  if (!who) return json(req, { ok: false, error: "Not authorized" }, 401);
  const b = await req.json().catch(() => ({}));
  try {
    switch (b.action) {
      case "sync": return json(req, { ok: true, ...(await syncInbox()) });
      default: return json(req, { ok: false, error: "Unknown action" }, 400);
    }
  } catch (e) { return json(req, { ok: false, error: (e as Error).message }, 500); }
}
