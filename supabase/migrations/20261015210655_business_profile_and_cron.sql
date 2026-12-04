create table public.business_profile (
  id boolean primary key default true check (id),
  business_name text not null default 'Truelink Solutions',
  mailing_address text,
  calendly_url text not null default 'https://calendly.com/truelinksolutions-info/15min',
  notify_email text not null default 'info@truelinksolutions.com',
  updated_at timestamptz not null default now()
);
insert into public.business_profile (id) values (true);
alter table public.business_profile enable row level security;
create policy "admins read profile" on public.business_profile for select to authenticated using (public.is_admin());
create policy "admins update profile" on public.business_profile for update to authenticated using (public.is_admin()) with check (public.is_admin());

create extension if not exists pg_cron;
insert into public.app_settings (key, value)
values ('cron_secret', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;
