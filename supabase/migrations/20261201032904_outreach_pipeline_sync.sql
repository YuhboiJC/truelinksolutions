alter table public.outreach_leads add column if not exists demo_sent_at timestamptz, add column if not exists last_called_at timestamptz;

create or replace function public.outreach_contact_status(s text) returns text language sql immutable as $$
  select case s when 'engaged' then 'prospect' when 'customer' then 'customer' when 'do_not_contact' then 'lost' else 'lead' end
$$;

create or replace function public.outreach_ensure_contact(l public.outreach_leads) returns uuid language plpgsql security definer set search_path=public as $$
declare cid uuid;
begin
  if l.email is not null then
    select id into cid from public.contacts where lower(email::text)=lower(l.email) limit 1;
  end if;
  if cid is null then
    insert into public.contacts (name, email, phone, business_name, city, website, status, source, audience, subscribed, next_follow_up)
    values (coalesce(nullif(l.contact_name,''), l.church_name), l.email, l.phone, l.church_name, l.city, l.website,
            public.outreach_contact_status(l.status), 'outreach', 'church', false, l.follow_up_on)
    returning id into cid;
  end if;
  return cid;
end $$;

create or replace function public.outreach_lead_before_insert() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.contact_id is null then new.contact_id := public.outreach_ensure_contact(new); end if;
  return new;
end $$;
drop trigger if exists outreach_lead_bi on public.outreach_leads;
create trigger outreach_lead_bi before insert on public.outreach_leads for each row execute function public.outreach_lead_before_insert();

create or replace function public.outreach_lead_after_update() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.contact_id is not null then
    update public.contacts set status = public.outreach_contact_status(new.status),
           next_follow_up = case when new.status='follow_up_later' then new.follow_up_on else next_follow_up end
     where id = new.contact_id
       and (status is distinct from public.outreach_contact_status(new.status)
            or (new.status='follow_up_later' and next_follow_up is distinct from new.follow_up_on))
       and status not in ('past');
  end if;
  return new;
end $$;
drop trigger if exists outreach_lead_au on public.outreach_leads;
create trigger outreach_lead_au after update of status, follow_up_on on public.outreach_leads for each row execute function public.outreach_lead_after_update();

create or replace function public.outreach_contact_after_update() returns trigger language plpgsql security definer set search_path=public as $$
declare ls text;
begin
  select status into ls from public.outreach_leads where contact_id = new.id limit 1;
  if ls is null then return new; end if;
  if public.outreach_contact_status(ls) = new.status then return new; end if;
  update public.outreach_leads set updated_at = now(), status = case new.status
      when 'prospect' then 'engaged' when 'customer' then 'customer' when 'lost' then 'do_not_contact'
      else case when first_emailed_at is null then 'new' else 'emailed' end end
   where contact_id = new.id;
  if new.status = 'lost' and new.email is not null then
    insert into public.outreach_suppressions(email, reason) values (lower(new.email::text), 'marked lost in pipeline') on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists outreach_contact_au on public.contacts;
create trigger outreach_contact_au after update of status on public.contacts for each row execute function public.outreach_contact_after_update();

update public.outreach_leads l set contact_id = public.outreach_ensure_contact(l) where contact_id is null;
