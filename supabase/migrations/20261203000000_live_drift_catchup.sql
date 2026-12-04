-- Catch-up migration: objects that exist in the live HQ database (zjgxafxajnndfwolvvjs) but were
-- applied by hand and never recorded in a migration. Idempotent, safe to re-run. Matches live as of 2026-12-03.
-- NOTE: app_settings rows hold secrets/config and are NOT in git. Keys live today:
--   church_console_key, cron_secret, hostinger_mail_token, hostinger_mailbox_id, outreach_auto, outreach_daily_cap,
--   outreach_enabled, outreach_from, outreach_webhook_secret, resend_api_key, resend_webhook_id, resend_webhook_secret,
--   stripe_secret_key, stripe_webhook_id, stripe_webhook_secret
-- Set them by hand in a fresh project (see .env.example / README).

-- 1) outreach_sends.to_email auto-fill
create or replace function public.fill_send_to_email() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.to_email is null then select email into new.to_email from public.outreach_leads where id = new.lead_id; end if;
  return new;
end $$;
drop trigger if exists outreach_sends_fill_to on public.outreach_sends;
create trigger outreach_sends_fill_to before insert on public.outreach_sends for each row execute function public.fill_send_to_email();

-- 2) pg_cron jobs (all read their secret from app_settings at run time; no secret in the command)
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$ declare j text; begin
  foreach j in array array['hq-inbox-sync','truelink-lead-agent','truelink-newsletter-hourly','truelink-nurture-daily','truelink-renewals-daily'] loop
    perform cron.unschedule(j) where exists (select 1 from cron.job where jobname = j);
  end loop;
end $$;

select cron.schedule('hq-inbox-sync', '*/5 * * * *', $c$select net.http_get(url := 'https://zjgxafxajnndfwolvvjs.supabase.co/functions/v1/inbox/mail-webhook?s=' || (select value from public.app_settings where key='outreach_webhook_secret'), timeout_milliseconds := 55000)$c$);

select cron.schedule('truelink-lead-agent', '* * * * *', $c$
  select net.http_post(
    url := 'https://zjgxafxajnndfwolvvjs.supabase.co/functions/v1/lead-agent/tick',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_settings where key='cron_secret')),
    body := '{}'::jsonb)
  where exists (select 1 from public.lead_jobs where status in ('queued','finding'))
     or exists (select 1 from public.lead_research where status in ('pending','researching'));
$c$);

select cron.schedule('truelink-newsletter-hourly', '*/10 * * * *', $c$
  select net.http_post(
    url := 'https://zjgxafxajnndfwolvvjs.supabase.co/functions/v1/newsletter/poll',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_settings where key='cron_secret')),
    body := '{}'::jsonb);
$c$);

select cron.schedule('truelink-nurture-daily', '5 * * * *', $c$
  select net.http_post(
    url := 'https://zjgxafxajnndfwolvvjs.supabase.co/functions/v1/leads/nurture',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_settings where key='cron_secret')),
    body := '{}'::jsonb);
$c$);

select cron.schedule('truelink-renewals-daily', '40 12 * * *', $c$
  select net.http_post(
    url := 'https://zjgxafxajnndfwolvvjs.supabase.co/functions/v1/ops/renewals',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.app_settings where key='cron_secret')),
    body := '{}'::jsonb);
$c$);
