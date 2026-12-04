create table public.subscribers (
  id uuid primary key default gen_random_uuid(),
  name text,
  email text not null unique,
  unsubscribed boolean not null default false,
  unsubscribe_token uuid not null default gen_random_uuid(),
  welcome_email_sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.subscribers enable row level security;

-- Public signup form inserts via the anon/publishable key. No select/update/delete
-- policy is granted to anon/authenticated, so rows are write-only from the client.
create policy "Anyone can sign up"
  on public.subscribers
  for insert
  to anon, authenticated
  with check (true);
