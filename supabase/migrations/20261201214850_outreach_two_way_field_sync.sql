
create or replace function public.outreach_domain_of(e text) returns text language sql immutable set search_path = '' as $$
  select case when e is null or position('@' in e) = 0 then null
              when split_part(e,'@',2) ~* '^(gmail|yahoo|hotmail|outlook|aol|icloud|comcast|att|bellsouth|live|msn)\.' then null
              else lower(split_part(e,'@',2)) end $$;

-- Pipeline/Contacts edit -> Outreach lead
create or replace function public.outreach_contact_after_update() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare ls text; new_contact_name text;
begin
  select status into ls from public.outreach_leads where contact_id = new.id limit 1;
  if ls is null then return new; end if;

  new_contact_name := case when new.name is null or new.name = coalesce(new.business_name,'') then null else new.name end;
  update public.outreach_leads set
      email = nullif(lower(new.email::text),''),
      domain = public.outreach_domain_of(new.email::text),
      phone = new.phone,
      city = new.city,
      website = new.website,
      contact_name = new_contact_name,
      church_name = coalesce(nullif(new.business_name,''), church_name),
      updated_at = now()
   where contact_id = new.id
     and (email is distinct from nullif(lower(new.email::text),'')
       or phone is distinct from new.phone
       or city is distinct from new.city
       or website is distinct from new.website
       or contact_name is distinct from new_contact_name
       or church_name is distinct from coalesce(nullif(new.business_name,''), church_name));

  if public.outreach_contact_status(ls) <> new.status then
    update public.outreach_leads set updated_at = now(), status = case new.status
        when 'prospect' then 'engaged' when 'customer' then 'customer' when 'lost' then 'do_not_contact'
        else case when first_emailed_at is null then 'new' else 'emailed' end end
     where contact_id = new.id;
    if new.status = 'lost' and new.email is not null then
      insert into public.outreach_suppressions(email, reason) values (lower(new.email::text), 'marked lost in pipeline') on conflict do nothing;
    end if;
  end if;
  return new;
end $$;

-- Outreach edit -> Pipeline contact
create or replace function public.outreach_lead_after_update() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare want_name text := coalesce(nullif(new.contact_name,''), new.church_name);
begin
  if new.contact_id is not null then
    update public.contacts set status = public.outreach_contact_status(new.status),
           next_follow_up = case when new.status='follow_up_later' then new.follow_up_on else next_follow_up end
     where id = new.contact_id
       and (status is distinct from public.outreach_contact_status(new.status)
            or (new.status='follow_up_later' and next_follow_up is distinct from new.follow_up_on))
       and status not in ('past');
    begin
      update public.contacts set
          email = new.email, phone = new.phone, city = new.city, website = new.website,
          business_name = new.church_name, name = want_name
       where id = new.contact_id
         and (email::text is distinct from new.email
           or phone is distinct from new.phone
           or city is distinct from new.city
           or website is distinct from new.website
           or business_name is distinct from new.church_name
           or name is distinct from want_name);
    exception when unique_violation then
      null; -- another contact already uses this email; leave the contact as is
    end;
  end if;
  return new;
end $$;

-- fix title field name in new-lead notification
create or replace function public.notify_new_contact() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); who text;
begin
  if coalesce(j->>'source','') = 'outreach' then return new; end if;
  who := coalesce(nullif(j->>'name',''), nullif(j->>'business_name',''), nullif(j->>'email',''), 'Someone');
  insert into public.notifications(type, title, body, link)
  values ('new_lead', 'New lead: ' || who, 'Source: ' || coalesce(j->>'source','unknown') || coalesce(' · ' || nullif(j->>'email',''), ''), '/contacts/' || (j->>'id'));
  return new;
end $$;
