alter table public.business_profile
  add column substack_url text not null default 'https://truelinksolutions.substack.com',
  add column newsletter_auto_send boolean not null default true,
  add column newsletter_start_at timestamptz not null default now();

create table public.newsletter_issues (
  id uuid primary key default gen_random_uuid(),
  guid text not null unique,
  title text not null,
  subtitle text,
  url text,
  html text not null,
  published_at timestamptz,
  status text not null default 'ready' check (status in ('ready','sending','sent','skipped')),
  recipient_count integer not null default 0,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
alter table public.newsletter_issues enable row level security;
create policy "admins read issues" on public.newsletter_issues for select to authenticated using (public.is_admin());
create policy "admins update issues" on public.newsletter_issues for update to authenticated using (public.is_admin()) with check (public.is_admin());

create table public.newsletter_sends (
  issue_id uuid not null references public.newsletter_issues(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (issue_id, contact_id)
);
create index newsletter_sends_contact_idx on public.newsletter_sends (contact_id);
alter table public.newsletter_sends enable row level security;
create policy "admins read sends" on public.newsletter_sends for select to authenticated using (public.is_admin());

-- People who already get the newsletter from Substack (so we don't double-send)
create table public.substack_subscribers (
  email extensions.citext primary key,
  imported_at timestamptz not null default now()
);
alter table public.substack_subscribers enable row level security;
create policy "admins read substack list" on public.substack_subscribers for select to authenticated using (public.is_admin());

-- Who the next issue goes to
create or replace view public.newsletter_audience with (security_invoker = true) as
  select c.id, c.name, c.email, c.unsubscribe_token
  from public.contacts c
  where c.subscribed and c.unsubscribed_at is null
    and not exists (select 1 from public.substack_subscribers s where s.email = c.email);
