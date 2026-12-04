
create table public.services (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references public.contacts(id) on delete set null,
  category text not null default 'other' check (category in
    ('website','domain','hosting','email','ai_agent','newsletter','social_media','chat_assistant','livestream','automation','software','other')),
  name text not null,
  provider text,
  url text,
  status text not null default 'active' check (status in ('planned','in_progress','active','paused','cancelled')),
  account_owner text not null default 'truelink' check (account_owner in ('truelink','client')),
  billing_cycle text not null default 'yearly' check (billing_cycle in ('monthly','yearly','one_time','none')),
  renews_on date,
  auto_renew boolean not null default true,
  our_cost numeric(10,2),
  client_price numeric(10,2),
  external_id text,
  notes text,
  last_reminded_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index services_external_id_key on public.services(external_id) where external_id is not null;
create index services_contact_idx on public.services(contact_id);
create index services_renews_idx on public.services(renews_on);
alter table public.services enable row level security;
create policy services_admin_all on public.services for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table public.testimonials (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references public.contacts(id) on delete set null,
  quote text not null,
  author_name text not null,
  author_role text,
  organization text,
  published boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.testimonials enable row level security;
create policy testimonials_admin_all on public.testimonials for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger services_touch before update on public.services for each row execute function public.touch_updated_at();
create trigger testimonials_touch before update on public.testimonials for each row execute function public.touch_updated_at();
