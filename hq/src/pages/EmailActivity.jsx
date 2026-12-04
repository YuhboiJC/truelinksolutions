import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail } from 'lucide-react';
import clsx from 'clsx';
import { supabase } from '@/lib/supabase';
import { Empty, Modal, PageHeader, Spinner } from '@/components/ui';

export const exact = (d) => new Date(d).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
export function SendStatus({ s }) {
  const e = s.status === 'failed' ? 'failed' : s.click_count ? 'clicked' : s.open_count ? 'opened' : s.last_event || 'sent';
  const tone = { opened: 'bg-green-50 text-green-700 ring-green-200', clicked: 'bg-green-50 text-green-700 ring-green-200', delivered: 'bg-blue-50 text-blue-700 ring-blue-200', sent: 'bg-slate-100 text-slate-600 ring-slate-200', bounced: 'bg-red-50 text-red-700 ring-red-200', complained: 'bg-red-50 text-red-700 ring-red-200', failed: 'bg-red-50 text-red-700 ring-red-200', delivery_delayed: 'bg-amber-50 text-amber-700 ring-amber-200' }[e] ?? 'bg-slate-100 text-slate-600 ring-slate-200';
  const label = { opened: `Opened${s.open_count > 1 ? ` ×${s.open_count}` : ''}`, clicked: 'Clicked', delivery_delayed: 'Delayed' }[e] ?? e[0].toUpperCase() + e.slice(1);
  return <span className={clsx('inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', tone)}>{label}</span>;
}

export function SendDetail({ send, onClose }) {
  const [events, setEvents] = useState(null);
  useEffect(() => { supabase.from('outreach_email_events').select('*').eq('send_id', send.id).order('occurred_at').then(({ data }) => setEvents(data ?? [])); }, [send.id]);
  return (
    <Modal title={send.subject} onClose={onClose} wide>
      <dl className="text-sm grid grid-cols-[7rem_1fr] gap-y-1 mb-3">
        <dt className="text-slate-500">To</dt><dd>{send.to_email}</dd>
        <dt className="text-slate-500">Sent</dt><dd>{exact(send.sent_at)}</dd>
        <dt className="text-slate-500">Type</dt><dd>{send.kind === 'demo' ? 'Demo email' : 'Intro email'}</dd>
        <dt className="text-slate-500">Status</dt><dd><SendStatus s={send} /></dd>
        {send.resend_id && <><dt className="text-slate-500">Resend ID</dt><dd className="text-xs text-slate-500 break-all">{send.resend_id}</dd></>}
        {send.error && <><dt className="text-slate-500">Error</dt><dd className="text-red-600">{send.error}</dd></>}
      </dl>
      <p className="font-semibold text-sm mb-1">What happened</p>
      <ul className="text-sm mb-3 space-y-0.5">
        <li><span className="text-slate-500">{exact(send.sent_at)}</span> · Sent from HQ</li>
        {(events ?? []).filter((e) => e.type !== 'sent').map((e) => <li key={e.id}><span className="text-slate-500">{exact(e.occurred_at)}</span> · {e.type.replace('_', ' ')}{e.data?.link ? `: ${e.data.link}` : ''}{e.data?.message ? `: ${e.data.message}` : ''}</li>)}
      </ul>
      <p className="text-xs text-slate-500 mb-3">Opens are a hint, not proof: some email apps load messages automatically, and some people block images. Emails sent before open tracking was turned on cannot show opens. Replies show in the Inbox.</p>
      <p className="font-semibold text-sm mb-1">Exact email that was sent</p>
      <pre className="whitespace-pre-wrap break-words font-sans text-sm bg-slate-50 rounded-lg p-3 max-h-80 overflow-y-auto">{send.body}</pre>
    </Modal>
  );
}

export default function EmailActivity() {
  const [rows, setRows] = useState(null);
  const [leads, setLeads] = useState({});
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    Promise.all([
      supabase.from('outreach_sends').select('*').order('sent_at', { ascending: false }).limit(500),
      supabase.from('outreach_leads').select('id,church_name'),
    ]).then(([s, l]) => { setRows(s.data ?? []); setLeads(Object.fromEntries((l.data ?? []).map((x) => [x.id, x.church_name]))); });
  }, []);
  const shown = useMemo(() => (rows ?? []).filter((r) => !q || [r.to_email, r.subject, leads[r.lead_id]].some((v) => v?.toLowerCase().includes(q.toLowerCase()))), [rows, q, leads]);
  const stats = useMemo(() => ({ total: rows?.length ?? 0, delivered: (rows ?? []).filter((r) => ['delivered', 'opened', 'clicked'].includes(r.last_event)).length, opened: (rows ?? []).filter((r) => r.open_count > 0).length, bounced: (rows ?? []).filter((r) => r.last_event === 'bounced').length }), [rows]);
  return (
    <div>
      <PageHeader title="Email activity" subtitle="Every email sent from HQ, with the exact time, the exact text, and what happened to it." />
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty icon={Mail} title="No emails sent yet">Emails you send from Church Outreach are logged here.</Empty> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-sm">
            {[['Sent', stats.total], ['Delivered', stats.delivered], ['Opened', stats.opened], ['Bounced', stats.bounced]].map(([l, v]) => <div key={l} className="card p-3"><p className="text-xs text-slate-500">{l}</p><p className="text-xl font-heading font-bold">{v}</p></div>)}
          </div>
          <input className="input mb-3 max-w-sm" placeholder="Search church, email or subject" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-100"><th className="px-4 py-2">Sent (exact time)</th><th className="px-4 py-2">Church</th><th className="px-4 py-2">To</th><th className="px-4 py-2">Email</th><th className="px-4 py-2">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => setOpen(r)}>
                    <td className="px-4 py-2 whitespace-nowrap">{exact(r.sent_at)}</td>
                    <td className="px-4 py-2">{leads[r.lead_id] ?? 'Test'}</td>
                    <td className="px-4 py-2 text-slate-600">{r.to_email}</td>
                    <td className="px-4 py-2">{r.kind === 'demo' ? 'Demo' : 'Intro'}</td>
                    <td className="px-4 py-2"><SendStatus s={r} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {open && <SendDetail send={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
