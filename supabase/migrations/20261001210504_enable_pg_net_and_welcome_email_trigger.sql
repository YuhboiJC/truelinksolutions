create extension if not exists pg_net;

-- NOTE: the live migration stored a real random value here. It is replaced with a
-- placeholder in git. After running this on a NEW project, set the real secret (and the
-- same value as the send-welcome-email function's webhook secret) -- never commit it.
select vault.create_secret(
  'REPLACE_WITH_RANDOM_SECRET',
  'edge_function_webhook_secret',
  'Shared secret the subscribers insert trigger sends to the send-welcome-email edge function so the function can authenticate the caller without verify_jwt.'
);

create or replace function public.notify_new_subscriber()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  webhook_secret text;
begin
  select decrypted_secret into webhook_secret
  from vault.decrypted_secrets
  where name = 'edge_function_webhook_secret';

  perform net.http_post(
    url := 'https://zjgxafxajnndfwolvvjs.supabase.co/functions/v1/send-welcome-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', webhook_secret
    ),
    body := jsonb_build_object('record', to_jsonb(new)),
    timeout_milliseconds := 10000
  );

  return new;
end;
$$;

create trigger trg_subscribers_welcome_email
  after insert on public.subscribers
  for each row
  execute function public.notify_new_subscriber();
