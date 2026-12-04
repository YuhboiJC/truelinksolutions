import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const BRAND = {
  name: "Truelink Solutions",
  phone: "(941) 840-3649",
  logoUrl: "https://truelinksolutions.com/logo.png",
  calendlyUrl: "https://calendly.com/truelinksolutions-info/15min",
  mailingAddress: "[Your Business Mailing Address Here], Southwest Florida",
  fromEmail: "info@truelinksolutions.com",
  fromName: "Josh from Truelink Solutions",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function buildWelcomeEmail(name: string | null, unsubscribeUrl: string) {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  const greeting = first ? `Hey ${escapeHtml(first)},` : "Hey there,";

  const body = `
    <p style="margin:0 0 16px 0;">${greeting}</p>
    <p style="margin:0 0 16px 0;">Thanks for stopping by Truelink Solutions &mdash; and for trusting me with your email. I don't take that lightly, so here's my promise: no spam, no daily sales pitches. Just useful stuff, every now and then.</p>
    <p style="margin:0 0 16px 0;">I'm Josh. I run Truelink out of Port Charlotte, and I'm a small business owner myself. I started this because I kept watching local businesses &mdash; property managers, clinics, contractors, shops &mdash; lose time and money to things that could quietly run on autopilot.</p>
    <p style="margin:0 0 12px 0;">Here's a quick win you can think about this week:</p>
    <div style="background-color:#fde8d2;border-left:4px solid #f0821f;border-radius:8px;padding:16px 20px;margin:0 0 20px 0;">
      <p style="margin:0 0 8px 0;font-weight:600;color:#081b30;">Missed-call text-back</p>
      <p style="margin:0;">If your phone rings and you can't pick up, most callers just hang up and try the next business. A simple automation can text them back within seconds &mdash; &ldquo;Hey, sorry we missed you! What can we help with?&rdquo; &mdash; and keep that lead warm. It's a small thing that quietly protects revenue you didn't know you were losing.</p>
    </div>
    <p style="margin:0 0 20px 0;">If you'd like a second pair of eyes on your business sooner rather than later, I'm offering a <strong>free 15-minute automation audit</strong> &mdash; no cost, no obligation, just a real conversation and at least one idea you can use.</p>
    <p style="margin:0 0 24px 0;text-align:center;">
      <a href="${BRAND.calendlyUrl}" style="display:inline-block;background-color:#f0821f;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 28px;border-radius:9999px;">Book Your Free Audit</a>
    </p>
    <p style="margin:0 0 16px 0;">Or just reply to this email any time &mdash; I read and respond to every one personally.</p>
    <p style="margin:0 0 4px 0;">Talk soon,</p>
    <p style="margin:0;font-weight:600;">Josh McLaughlin</p>
    <p style="margin:0;color:#64748b;">Founder, Truelink Solutions</p>
  `;

  const preheader = "A quick automation win, plus a free 15-minute audit whenever you're ready";

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${BRAND.name}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:'DM Sans',Helvetica,Arial,sans-serif;color:#081b30;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,0.08);">
            <tr>
              <td style="background:linear-gradient(135deg,#123a66,#f0821f);padding:28px 32px;text-align:center;">
                <img src="${BRAND.logoUrl}" alt="${BRAND.name}" style="height:42px;width:auto;display:inline-block;" />
              </td>
            </tr>
            <tr>
              <td style="padding:32px 32px 8px 32px;font-size:16px;line-height:1.65;color:#1f2937;">
                ${body}
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 32px 32px;font-size:13px;line-height:1.6;color:#64748b;border-top:1px solid #e2e8f0;">
                <p style="margin:16px 0 4px 0;">${BRAND.name} &middot; ${BRAND.mailingAddress}</p>
                <p style="margin:0 0 4px 0;">
                  <a href="mailto:${BRAND.fromEmail}" style="color:#123a66;text-decoration:none;">${BRAND.fromEmail}</a>
                  &middot; ${BRAND.phone}
                </p>
                <p style="margin:12px 0 0 0;">
                  You're receiving this because you signed up at truelinksolutions.com.
                  <a href="${unsubscribeUrl}" style="color:#94a3b8;text-decoration:underline;">Unsubscribe</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    subject: "Welcome — here's a quick win for your business",
    html,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  // This function is invoked by a database trigger (pg_net), not an end user,
  // so it's deployed with verify_jwt=false and authenticates the caller with
  // its own shared secret instead of a Supabase JWT.
  if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return new Response("Unauthorized", { status: 401 });
  }

  if (!RESEND_API_KEY) {
    console.error("RESEND_API_KEY is not configured");
    return new Response("Server misconfigured", { status: 500 });
  }

  let payload: { record?: { id?: string; name?: string | null; email?: string; unsubscribe_token?: string } };
  try {
    payload = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const record = payload.record;
  if (!record?.email || !record?.id || !record?.unsubscribe_token) {
    return new Response("Missing subscriber fields", { status: 400 });
  }

  const unsubscribeUrl = `${SUPABASE_URL}/functions/v1/unsubscribe?token=${record.unsubscribe_token}`;
  const { subject, html } = buildWelcomeEmail(record.name ?? null, unsubscribeUrl);

  const resendRes = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `${BRAND.fromName} <${BRAND.fromEmail}>`,
      to: [record.email],
      subject,
      html,
    }),
  });

  if (!resendRes.ok) {
    const errText = await resendRes.text();
    console.error("Resend send failed", resendRes.status, errText);
    return new Response("Email send failed", { status: 502 });
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { error: updateError } = await supabaseAdmin
    .from("subscribers")
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq("id", record.id);

  if (updateError) {
    console.error("Failed to mark welcome_email_sent_at", updateError);
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { "Content-Type": "application/json" },
  });
});
