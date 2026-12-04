create extension if not exists citext with schema extensions;

create table public.admins (
  email extensions.citext primary key,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
insert into public.admins (email) values ('info@truelinksolutions.com'), ('yuhboijc@gmail.com');

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.role() = 'authenticated' and exists (
    select 1 from public.admins a
    where a.email = (auth.jwt() ->> 'email')::extensions.citext
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create policy "admins read self" on public.admins for select to authenticated using (public.is_admin());

create table public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  name text,
  email extensions.citext not null unique,
  phone text,
  business_name text,
  website text,
  status text not null default 'lead' check (status in ('lead','prospect','customer','past','lost')),
  source text not null default 'manual' check (source in ('newsletter','audit','manual','referral','outreach','other')),
  tags text[] not null default '{}',
  estimated_value numeric(12,2),
  next_follow_up date,
  stripe_customer_id text unique,
  subscribed boolean not null default false,
  unsubscribed_at timestamptz,
  unsubscribe_token uuid not null default gen_random_uuid() unique,
  nurture_step smallint not null default 0,
  nurture_last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index contacts_status_idx on public.contacts (status);
create index contacts_nurture_idx on public.contacts (subscribed, nurture_step, nurture_last_sent_at);
alter table public.contacts enable row level security;
create policy "admins manage contacts" on public.contacts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts(id) on delete cascade,
  type text not null default 'note' check (type in ('note','call','email','meeting','form','status_change','invoice','system')),
  body text not null,
  created_at timestamptz not null default now()
);
create index activities_contact_idx on public.activities (contact_id, created_at desc);
alter table public.activities enable row level security;
create policy "admins manage activities" on public.activities for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references public.contacts(id) on delete set null,
  stripe_invoice_id text unique,
  number text,
  status text not null default 'draft' check (status in ('draft','open','paid','void','uncollectible')),
  description text,
  line_items jsonb not null default '[]',
  amount_due integer not null default 0,
  amount_paid integer not null default 0,
  currency text not null default 'usd',
  due_date date,
  hosted_invoice_url text,
  invoice_pdf text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index invoices_contact_idx on public.invoices (contact_id);
create index invoices_status_idx on public.invoices (status);
alter table public.invoices enable row level security;
create policy "admins read invoices" on public.invoices for select to authenticated using (public.is_admin());

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end; $$;
revoke all on function public.touch_updated_at() from public, anon, authenticated;

create trigger contacts_touch before update on public.contacts
  for each row execute function public.touch_updated_at();
create trigger invoices_touch before update on public.invoices
  for each row execute function public.touch_updated_at();

create or replace function public.log_status_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    insert into public.activities (contact_id, type, body)
    values (new.id, 'status_change', 'Status changed from ' || old.status || ' to ' || new.status);
  end if;
  return new;
end; $$;
revoke all on function public.log_status_change() from public, anon, authenticated;

create trigger contacts_status_log after update of status on public.contacts
  for each row execute function public.log_status_change();
