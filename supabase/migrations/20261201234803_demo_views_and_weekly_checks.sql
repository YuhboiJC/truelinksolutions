
create table if not exists demo_views (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references outreach_leads(id) on delete cascade,
  slug text not null,
  viewed_at timestamptz not null default now(),
  user_agent text
);
create index if not exists demo_views_lead_idx on demo_views(lead_id, viewed_at desc);
alter table demo_views enable row level security;
create policy "admins read demo views" on demo_views for select using (is_admin());

alter table outreach_leads
  add column if not exists demo_view_count int not null default 0,
  add column if not exists demo_first_viewed_at timestamptz,
  add column if not exists demo_last_viewed_at timestamptz;

create table if not exists weekly_checks (
  week_start date not null,
  task_key text not null,
  done boolean not null default false,
  done_by text,
  done_at timestamptz,
  note text,
  primary key (week_start, task_key)
);
alter table weekly_checks enable row level security;
create policy "admins manage weekly checks" on weekly_checks for all using (is_admin()) with check (is_admin());
