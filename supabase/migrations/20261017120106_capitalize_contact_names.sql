
-- Names typed all lowercase or ALL CAPS get proper capitals ("shelby" -> "Shelby").
-- Mixed-case names are left exactly as typed, so "McLaughlin" or "DeShawn" stay correct.
create or replace function public.tidy_contact_name() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.name is not null then
    new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
    if new.name = lower(new.name) or new.name = upper(new.name) then
      new.name := initcap(new.name);
    end if;
    if new.name = '' then new.name := null; end if;
  end if;
  return new;
end $$;
create or replace trigger contacts_tidy_name before insert or update of name on public.contacts
  for each row execute function public.tidy_contact_name();
update public.contacts set name = name where name is not null;
