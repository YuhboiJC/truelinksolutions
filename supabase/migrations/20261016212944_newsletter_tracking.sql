
alter table public.newsletter_sends
  add column if not exists email text,
  add column if not exists resend_id text,
  add column if not exists status text not null default 'sent',
  add column if not exists delivered_at timestamptz,
  add column if not exists opened_at timestamptz,
  add column if not exists last_opened_at timestamptz,
  add column if not exists open_count int not null default 0,
  add column if not exists clicked_at timestamptz,
  add column if not exists click_count int not null default 0,
  add column if not exists clicked_links text[] not null default '{}',
  add column if not exists bounced_at timestamptz,
  add column if not exists complained_at timestamptz;
create unique index if not exists newsletter_sends_resend_id_key on public.newsletter_sends(resend_id) where resend_id is not null;

create or replace function public.apply_newsletter_event(p_resend_id text, p_type text, p_at timestamptz, p_link text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.newsletter_sends s set
    status = case
      when p_type = 'email.complained' then 'complained'
      when p_type = 'email.bounced' then 'bounced'
      when p_type = 'email.clicked' and s.status not in ('bounced','complained') then 'clicked'
      when p_type = 'email.opened' and s.status in ('sent','delivered') then 'opened'
      when p_type = 'email.delivered' and s.status = 'sent' then 'delivered'
      else s.status end,
    delivered_at = case when p_type = 'email.delivered' then coalesce(s.delivered_at, p_at) else s.delivered_at end,
    opened_at = case when p_type in ('email.opened','email.clicked') then coalesce(s.opened_at, p_at) else s.opened_at end,
    last_opened_at = case when p_type = 'email.opened' then greatest(coalesce(s.last_opened_at, p_at), p_at) else s.last_opened_at end,
    open_count = s.open_count + case when p_type = 'email.opened' then 1 else 0 end,
    clicked_at = case when p_type = 'email.clicked' then coalesce(s.clicked_at, p_at) else s.clicked_at end,
    click_count = s.click_count + case when p_type = 'email.clicked' then 1 else 0 end,
    clicked_links = case when p_type = 'email.clicked' and p_link is not null and not (p_link = any(s.clicked_links))
                      then array_append(s.clicked_links, p_link) else s.clicked_links end,
    bounced_at = case when p_type = 'email.bounced' then coalesce(s.bounced_at, p_at) else s.bounced_at end,
    complained_at = case when p_type = 'email.complained' then coalesce(s.complained_at, p_at) else s.complained_at end
  where s.resend_id = p_resend_id;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.apply_newsletter_event(text, text, timestamptz, text) from public, anon, authenticated;

create or replace function public.newsletter_send_unsubscribe() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('bounced','complained') and old.status is distinct from new.status then
    update public.contacts set subscribed = false, unsubscribed_at = coalesce(unsubscribed_at, now()) where id = new.contact_id;
  end if;
  return new;
end $$;
create or replace trigger newsletter_send_unsub after update of status on public.newsletter_sends for each row execute function public.newsletter_send_unsubscribe();
