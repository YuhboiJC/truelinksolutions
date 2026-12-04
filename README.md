# Truelink Solutions: website + TrueLink HQ

| Folder | What it is | Where it runs |
|---|---|---|
| `web/` | Marketing site (React + Vite + Tailwind) | Hostinger `public_html/` |
| `hq/` | **TrueLink HQ** dashboard: contacts, pipeline, invoices | Hostinger `public_html/hq/` → truelinksolutions.com/hq |
| `supabase/functions/` | Server code (edge functions) | Supabase project `truelinksolutions` |

Everything is stored in **Supabase** (one database). No PHP or MySQL.

## How the pieces connect

- **Website forms** (newsletter signup + "Book a Free Audit") → `leads/capture` edge function →
  creates/updates a row in `contacts`, logs it in `activities`, sends emails through **Resend**.
- **Welcome series**: 4 emails (day 0, +2, +3, +4). A `pg_cron` job calls `leads/nurture`
  every hour; it sends whatever is due and retries failed welcome emails.
- **Unsubscribe**: `truelinksolutions.com/unsubscribe.html?token=…` → `leads/unsubscribe`.
- **TrueLink HQ** signs in with Supabase Auth. Row Level Security only lets emails in the
  `admins` table see data.
- **Invoices**: HQ → `stripe` edge function creates the Stripe customer + invoice and Stripe
  emails it. Stripe calls `stripe/webhook` when it's paid/voided, and HQ updates automatically
  (a paid lead becomes a customer).

## Secrets (Supabase → Edge Functions → Secrets)

- `RESEND_API_KEY`: optional. Already stored server-only in `app_settings` (send-only key, created Oct 15, 2026)
- `STRIPE_SECRET_KEY`: optional. Easier: paste it in HQ → Settings (stored server-only in `app_settings`)

The Stripe webhook secret is created automatically when you click **Turn on payment sync** in
HQ → Settings.

## Database tables

`contacts`, `activities`, `invoices`, `business_profile` (mailing address, booking link,
alert email: editable in HQ → Settings), `admins` (who can sign in), `app_settings` (server-only).

## Build & deploy

```bash
./build.sh          # → release/truelink-site.zip
```
Upload `truelink-site.zip` to Hostinger `public_html` and extract it (or ask Claude to deploy it).

Edge functions: deploy `supabase/functions/leads` and `supabase/functions/stripe`
(both with JWT verification **off**: they check auth themselves).

## Local development

```bash
cd web && npm install && npm run dev   # site on :5173
cd hq  && npm install && npm run dev   # dashboard on :5174
```

## TrueLink AI Weekly (newsletter)

- Website "Get Free Tips" → `leads/capture` → contact with `subscribed = true` → welcome email ("You're in! Welcome to TrueLink AI Weekly").
- Josh publishes each issue on Substack. A `pg_cron` job calls `newsletter/poll` every hour (:20): it reads
  `https://truelinksolutions.substack.com/feed`, saves new posts in `newsletter_issues`, and (if auto-send is on)
  emails them through Resend's batch API to the `newsletter_audience` view: subscribed website contacts minus
  anyone in `substack_subscribers` (uploaded from Substack's subscriber export in HQ → Newsletter).
- `newsletter_sends` records who got what, so a send that hits the daily email limit simply resumes next hour.
- Resend free plan: 100 emails/day, 3,000/month. Upgrade to Pro once the list is near 100 people.

## AI lead finder (HQ → Pipeline → Find leads with AI)

- `lead-agent` edge function + `lead_jobs` / `lead_research` tables. Uses Claude (`claude-sonnet-5-5`) with web search.
- Step 1 finds leads and adds them to `contacts` (source `ai_agent`, status `lead`). Step 2 researches each one:
  decision makers, gaps, recommended plan, 3-stage sales script, outreach drafts, brief, and a demo-build prompt.
- `pg_cron` job `truelink-lead-agent` calls `lead-agent/tick` every minute while there's work, so it keeps going
  after the browser closes. The Anthropic API key is stored server-only in `app_settings` (HQ → Settings).

## Tools & platforms (HQ → Settings)

TrueLink's own accounts are rows in `services` with `contact_id` null, plus billing fields
(`payment_method`, `payment_connected`, `last_paid_on`, `login_email`, `who_can_access`). They also appear in the
daily renewal email. Team access (who can sign in) is the `admins` table, managed in Settings.

---

# Update (Dec 2026): HQ current state

**Branch `hq-latest` is a snapshot of what is live on Hostinger + Supabase `zjgxafxajnndfwolvvjs`. Do NOT deploy over live hosting without comparing first.**

## HQ tabs (hq/src/components/Layout.jsx)
Overview · Weekly plan (`/plan`, weekly_checks) · Pipeline · Church Outreach (`/outreach`: call list, import, intro/demo emails, status, notes, call log, demo-view tracking) · Inbox (`info@` mailbox sync, replies matched to leads, Calendly bookings) · Email activity (Resend events per send) · Contacts · Services (tools & platforms tracker) · Invoices · Newsletter · Testimonials · Church console (link to https://app.truelinksolutions.com; bridge function `church-console` also exists) · Settings. Plus a notification bell.

## Edge functions (all `verify_jwt=false`; they check auth themselves)
`leads`, `stripe`, `newsletter`, `ops`, `lead-agent`, `outreach`, `inbox`, `email-events`, `demo-view`, `church-console`, `unsubscribe`, `send-welcome-email`. Shared code in `supabase/functions/_shared/` (some functions are self-contained: email-events, demo-view, church-console, unsubscribe, send-welcome-email).

## Resend webhooks
- `email-events` (outreach): `https://<project>.supabase.co/functions/v1/email-events?s=<app_settings.outreach_webhook_secret>`; events: sent, delivered, delivery_delayed, opened, clicked, bounced, complained, failed. Updates `outreach_sends` / `outreach_email_events`, notifies on first open, suppresses bounces/complaints.
- `newsletter/resend-webhook` (newsletter sends): delivered, opened, clicked, bounced, complained.
- Demo tracking: demo pages call `demo-view?s=<slug>`; mailbox sync: pg_cron `hq-inbox-sync` every 5 min.

## Database
`supabase/migrations/` holds every live migration under its live version name, plus `20261203000000_live_drift_catchup.sql` for hand-applied objects (cron jobs, trigger). Secrets are NOT in git: the pg_net welcome-email migration uses a placeholder (`REPLACE_WITH_RANDOM_SECRET`); `app_settings` values must be set by hand (keys listed in `.env.example`).
Tables — contacts: `contacts`; church leads/pipeline: `outreach_leads` (two-way synced to `contacts.status` by triggers); emails: `outreach_sends`, `outreach_email_events`, `newsletter_sends`, `inbox_messages`, `notifications`; calls: `outreach_notes` (type `call`) + `outreach_leads.last_called_at`; tasks: `weekly_checks`, `lead_jobs`/`lead_research` (AI lead finder).
