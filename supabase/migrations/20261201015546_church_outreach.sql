create table if not exists public.outreach_leads (
  id uuid primary key default gen_random_uuid(),
  church_name text not null,
  contact_name text,
  email text not null,
  phone text,
  city text,
  county text,
  website text,
  domain text,
  size_signal text,
  notes text,
  source text not null default 'research',
  priority text,
  status text not null default 'new'
    check (status in ('new','emailed','engaged','customer','follow_up_later','do_not_contact')),
  first_emailed_at timestamptz,
  last_emailed_at timestamptz,
  follow_up_on date,
  last_reply_at timestamptz,
  demo_url text,
  brand jsonb not null default '{}'::jsonb,
  plan_interest text check (plan_interest in ('seed','harvest','legacy')),
  contact_id uuid references public.contacts(id) on delete set null,
  unsubscribe_token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists outreach_leads_email_uq on public.outreach_leads (lower(email));
create unique index if not exists outreach_leads_token_uq on public.outreach_leads (unsubscribe_token);
create index if not exists outreach_leads_status_idx on public.outreach_leads (status, first_emailed_at);

create table if not exists public.outreach_sends (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.outreach_leads(id) on delete cascade,
  kind text not null default 'cold' check (kind in ('cold','followup','demo','manual')),
  subject text not null,
  body text not null,
  resend_id text,
  status text not null default 'sent' check (status in ('sent','delivered','bounced','complained','failed')),
  error text,
  sent_at timestamptz not null default now()
);
create index if not exists outreach_sends_lead_idx on public.outreach_sends (lead_id, sent_at desc);

create table if not exists public.outreach_notes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.outreach_leads(id) on delete cascade,
  type text not null default 'note' check (type in ('note','reply','call','status','demo')),
  body text not null,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.outreach_suppressions (
  email text primary key,
  reason text not null default 'do_not_contact',
  created_at timestamptz not null default now()
);

alter table public.outreach_leads enable row level security;
alter table public.outreach_sends enable row level security;
alter table public.outreach_notes enable row level security;
alter table public.outreach_suppressions enable row level security;
create policy "admins manage outreach leads" on public.outreach_leads for all to authenticated using (is_admin()) with check (is_admin());
create policy "admins manage outreach sends" on public.outreach_sends for all to authenticated using (is_admin()) with check (is_admin());
create policy "admins manage outreach notes" on public.outreach_notes for all to authenticated using (is_admin()) with check (is_admin());
create policy "admins manage outreach suppressions" on public.outreach_suppressions for all to authenticated using (is_admin()) with check (is_admin());

insert into public.app_settings (key, value) values
  ('outreach_enabled','false'), ('outreach_daily_cap','25'), ('outreach_auto','false')
on conflict (key) do nothing;
