
drop trigger if exists outreach_contact_au on public.contacts;
create trigger outreach_contact_au after update of status, email, phone, city, website, name, business_name on public.contacts for each row execute function public.outreach_contact_after_update();
drop trigger if exists outreach_lead_au on public.outreach_leads;
create trigger outreach_lead_au after update of status, follow_up_on, email, phone, city, website, contact_name, church_name on public.outreach_leads for each row execute function public.outreach_lead_after_update();
