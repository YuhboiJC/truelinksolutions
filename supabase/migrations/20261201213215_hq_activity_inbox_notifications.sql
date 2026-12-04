
alter table public.outreach_sends
  add column if not exists to_email text,
  add column if not exists delivered_at timestamptz,
  add column if not exists opened_at timestamptz,
  add column if not exists open_count int not null default 0,
  add column if not exists click_count int not null default 0,
  add column if not exists last_event text,
  add column if not exists last_event_at timestamptz,
  add column if not exists sent_by text;

update public.outreach_sends s set to_email = l.email from public.outreach_leads l where l.id = s.lead_id and s.to_email is null;

create table if not exists public.outreach_email_events (
  id uuid primary key default gen_random_uuid(),
  send_id uuid references public.outreach_sends(id) on delete cascade,
  resend_id text,
  type text not null,
  occurred_at timestamptz not null default now(),
  data jsonb,
  unique (resend_id, type, occurred_at)
);
create index if not exists outreach_email_events_send on public.outreach_email_events(send_id, occurred_at);

create table if not exists public.inbox_messages (
  id uuid primary key default gen_random_uuid(),
  message_key text unique not null,
  mail_uid bigint,
  folder text default 'INBOX',
  from_name text,
  from_email text,
  to_email text,
  subject text,
  body_text text,
  body_html text,
  received_at timestamptz not null default now(),
  read_at timestamptz,
  kind text not null default 'other',
  lead_id uuid references public.outreach_leads(id) on delete set null,
  contact_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists inbox_messages_received on public.inbox_messages(received_at desc);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  title text not null,
  body text,
  link text,
  created_at timestamptz not null default now()
);
create index if not exists notifications_created on public.notifications(created_at desc);

create table if not exists public.notification_state (
  email text primary key,
  last_seen_at timestamptz not null default now()
);

alter table public.outreach_email_events enable row level security;
alter table public.inbox_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_state enable row level security;
create policy "admins manage email events" on public.outreach_email_events for all using (is_admin()) with check (is_admin());
create policy "admins manage inbox" on public.inbox_messages for all using (is_admin()) with check (is_admin());
create policy "admins read notifications" on public.notifications for select using (is_admin());
create policy "admins own notification state" on public.notification_state for all
  using (is_admin() and email = (auth.jwt() ->> 'email')) with check (is_admin() and email = (auth.jwt() ->> 'email'));

-- New lead notification (anything that is not a bulk outreach import)
create or replace function public.notify_new_contact() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); who text;
begin
  if coalesce(j->>'source','') = 'outreach' then return new; end if;
  who := coalesce(nullif(j->>'name',''), nullif(j->>'company',''), nullif(j->>'email',''), 'Someone');
  insert into public.notifications(type, title, body, link)
  values ('new_lead', 'New lead: ' || who, 'Source: ' || coalesce(j->>'source','unknown') || coalesce(' · ' || nullif(j->>'email',''), ''), '/contacts/' || (j->>'id'));
  return new;
end $$;
drop trigger if exists contacts_notify_new on public.contacts;
create trigger contacts_notify_new after insert on public.contacts for each row execute function public.notify_new_contact();

-- New inbox email / booked call notification
create or replace function public.notify_inbox_message() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'calendly' then
    insert into public.notifications(type, title, body, link) values ('call_scheduled', 'Call scheduled: ' || coalesce(new.subject,'Calendly booking'), left(coalesce(new.body_text,''), 200), '/inbox');
  elsif new.kind = 'reply' then
    insert into public.notifications(type, title, body, link) values ('reply', 'Reply from ' || coalesce(nullif(new.from_name,''), new.from_email), coalesce(new.subject,''), '/inbox');
  else
    insert into public.notifications(type, title, body, link) values ('new_email', 'New email from ' || coalesce(nullif(new.from_name,''), new.from_email), coalesce(new.subject,''), '/inbox');
  end if;
  return new;
end $$;
drop trigger if exists inbox_notify on public.inbox_messages;
create trigger inbox_notify after insert on public.inbox_messages for each row execute function public.notify_inbox_message();
