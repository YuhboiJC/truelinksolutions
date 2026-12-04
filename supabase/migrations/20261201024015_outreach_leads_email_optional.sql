alter table public.outreach_leads alter column email drop not null;
alter table public.outreach_leads add constraint outreach_leads_contactable check (email is not null or phone is not null);
