import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox as InboxIcon, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase, callInbox } from '@/lib/supabase';
import { Empty, PageHeader, Spinner } from '@/components/ui';

const full = (d) => new Date(d).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
const short = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const KIND = { reply: ['Reply from a church', 'bg-green-50 text-green-700 ring-green-200'], calendly: ['Booked call', 'bg-blue-50 text-blue-700 ring-blue-200'], other: [null], system: ['From TrueLink', 'bg-slate-100 text-slate-600 ring-slate-200'] };

export default function Inbox() {
  const [rows, setRows] = useState(null);
  const [sel, setSel] = useState(null);
  const [filter, setFilter] = useState('all');
  const [syncing, setSyncing] = useState(false);
  const [lead, setLead] = useState(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('inbox_messages').select('*').order('received_at', { ascending: false }).limit(300);
    setRows(data ?? []);
  }, []);
  const sync = useCallback(async (quiet) => {
    setSyncing(true);
    try { const r = await callInbox('sync'); if (!quiet) toast.success(r.added ? `${r.added} new email${r.added > 1 ? 's' : ''}` : 'Inbox is up to date'); await load(); }
    catch (e) { if (!quiet) toast.error(e.message); }
    finally { setSyncing(false); }
  }, [load]);
  useEffect(() => { load().then(() => sync(true)); const t = setInterval(() => sync(true), 60000); return () => clearInterval(t); }, []); // eslint-disable-line

  const open = rows?.find((r) => r.id === sel) ?? null;
  useEffect(() => {
    setLead(null);
    if (!open?.lead_id) return;
    supabase.from('outreach_leads').select('id,church_name').eq('id', open.lead_id).maybeSingle().then(({ data }) => setLead(data));
  }, [sel]); // eslint-disable-line

  const pick = async (r) => {
    setSel(r.id);
    if (!r.read_at) {
      const now = new Date().toISOString();
      setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, read_at: now } : x)));
      await supabase.from('inbox_messages').update({ read_at: now }).eq('id', r.id);
    }
  };
  const shown = (rows ?? []).filter((r) => filter === 'all' ? r.kind !== 'system' : filter === 'unread' ? !r.read_at && r.kind !== 'system' : r.kind === filter);
  const unread = (rows ?? []).filter((r) => !r.read_at && r.kind !== 'system').length;

  return (
    <div>
      <PageHeader title="Inbox" subtitle="info@truelinksolutions.com. Replies from churches are matched to their record automatically.">
        <button className="btn btn-ghost" onClick={() => sync(false)} disabled={syncing}><RefreshCw className={clsx('w-4 h-4', syncing && 'animate-spin')} /> Check now</button>
      </PageHeader>
      <div className="flex gap-1.5 mb-3 text-sm">
        {[['all', 'All'], ['unread', `Unread${unread ? ` (${unread})` : ''}`], ['reply', 'Church replies'], ['calendly', 'Booked calls'], ['system', 'From TrueLink']].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} className={clsx('rounded-full px-3 py-1 border', filter === v ? 'bg-navy-900 text-white border-navy-900' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}>{l}</button>
        ))}
      </div>
      {!rows ? <Spinner /> : shown.length === 0 ? <Empty icon={InboxIcon} title="Nothing here">When someone emails info@truelinksolutions.com it shows up here within a minute.</Empty> : (
        <div className="grid lg:grid-cols-5 gap-4">
          <ul className="lg:col-span-2 card divide-y divide-slate-100 max-h-[70vh] overflow-y-auto">
            {shown.map((r) => (
              <li key={r.id}>
                <button onClick={() => pick(r)} className={clsx('w-full text-left px-4 py-3 hover:bg-slate-50', sel === r.id && 'bg-slate-50')}>
                  <span className="flex justify-between gap-2"><span className={clsx('text-sm truncate', !r.read_at ? 'font-semibold' : 'text-slate-700')}>{r.from_name || r.from_email}</span><span className="text-[11px] text-slate-400 shrink-0">{short(r.received_at)}</span></span>
                  <span className={clsx('block text-sm truncate', !r.read_at ? 'text-slate-900' : 'text-slate-500')}>{r.subject || '(no subject)'}</span>
                  {KIND[r.kind]?.[0] && <span className={clsx('inline-flex mt-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset', KIND[r.kind][1])}>{KIND[r.kind][0]}</span>}
                </button>
              </li>
            ))}
          </ul>
          <div className="lg:col-span-3 card p-5 min-h-[20rem]">
            {!open ? <p className="text-sm text-slate-500">Pick an email to read it.</p> : (
              <>
                <h2 className="font-heading font-bold text-lg">{open.subject || '(no subject)'}</h2>
                <p className="text-sm text-slate-600 mt-1">From {open.from_name ? `${open.from_name} ` : ''}&lt;{open.from_email}&gt;</p>
                <p className="text-xs text-slate-400">Received {full(open.received_at)}</p>
                <div className="flex flex-wrap gap-2 my-3">
                  <a className="btn btn-primary h-9" href={`mailto:${open.from_email}?subject=${encodeURIComponent(/^re:/i.test(open.subject ?? '') ? open.subject : `Re: ${open.subject ?? ''}`)}`}>Reply</a>
                  {lead && <Link className="btn btn-ghost h-9" to="/outreach">Church: {lead.church_name}</Link>}
                </div>
                <pre className="whitespace-pre-wrap break-words font-sans text-sm text-slate-800 border-t border-slate-100 pt-3">{open.body_text || '(No text content)'}</pre>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
