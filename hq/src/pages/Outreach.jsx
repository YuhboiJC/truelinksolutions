import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Eye, Mail, Phone, Play, Search, Settings2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase, outreachAction } from '@/lib/supabase';
import { Empty, Modal, PageHeader, Spinner } from '@/components/ui';
import { SendDetail, SendStatus, exact } from './EmailActivity';

const BOOK = 'https://calendly.com/truelinksolutions-info';
const ymd = (d) => d.toISOString().slice(0, 10);
const todayStr = () => ymd(new Date());
const inDays = (n) => ymd(new Date(Date.now() + n * 864e5));

// Same rule the demo skill uses for the folder name: /demo/<slug>/
export const demoSlug = (name) => name.toLowerCase().replace(/\(.*?\)/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const demoLink = (name) => `https://truelinksolutions.com/demo/${demoSlug(name)}/`;
async function demoExists(name) {
  try {
    const r = await fetch(`/demo/${demoSlug(name)}/index.html`, { cache: 'no-store' });
    if (!r.ok) return false;
    const t = await r.text();
    return t.length > 5000 && /<html/i.test(t) && !t.includes('id="root"');
  } catch { return false; }
}

const isDue = (l) => l.status === 'follow_up_later' && (!l.follow_up_on || l.follow_up_on <= todayStr());
const inTodo = (l) => l.status === 'new' || l.status === 'emailed' || isDue(l);

// What should happen next for this church? One plain sentence, same logic everywhere.
function nextAction(l) {
  if (l.status === 'customer') return { tone: 'green', text: 'Customer' };
  if (l.status === 'do_not_contact') return { tone: 'slate', text: 'Ended' };
  if (l.status === 'engaged') return { tone: 'amber', text: 'Engaged' };
  if (l.status === 'follow_up_later' && !isDue(l)) return { tone: 'violet', text: `Follow up ${l.follow_up_on}` };
  if (l.status === 'follow_up_later') return { tone: 'violet', text: 'Follow-up due' };
  if (l.demo_view_count > 0 && !l.last_called_at && l.status !== 'customer') return { tone: 'green', text: 'Viewed demo, call now' };
  if (l._opens > 0 && !l.last_called_at) return { tone: 'green', text: 'Opened your email, call now' };
  if (!l.first_emailed_at && l.email) return { tone: 'blue', text: 'Send intro email' };
  if (!l.demo_url) return { tone: 'blue', text: 'Make demo' };
  if (!l.demo_sent_at && l.email) return { tone: 'blue', text: 'Email demo' };
  if (!l.last_called_at && l.phone) return { tone: 'blue', text: 'Call them' };
  return { tone: 'amber', text: 'Decide next step' };
}
const TONE = {
  blue: 'bg-blue-50 text-blue-700 ring-blue-200', amber: 'bg-amber-50 text-amber-700 ring-amber-200', green: 'bg-green-50 text-green-700 ring-green-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200', slate: 'bg-slate-100 text-slate-500 ring-slate-200',
};
const Pill = ({ a }) => <span className={clsx('inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', TONE[a.tone])}>{a.text}</span>;

const TABS = [
  { v: 'todo', label: 'To do', f: inTodo },
  { v: 'opened', label: 'Opened or viewed', f: (l) => (l._opens > 0 || l.demo_view_count > 0) && l.status !== 'do_not_contact' && l.status !== 'customer' },
  { v: 'engaged', label: 'Engaged', f: (l) => l.status === 'engaged' },
  { v: 'waiting', label: 'Follow up later', f: (l) => l.status === 'follow_up_later' && !isDue(l) },
  { v: 'customer', label: 'Customers', f: (l) => l.status === 'customer' },
  { v: 'ended', label: 'Ended', f: (l) => l.status === 'do_not_contact' },
  { v: 'all', label: 'All', f: () => true },
];
const PRI = { A: 0, B: 1, C: 2 };

// CSV with a header row: church_name,contact_name,email,phone,city,county,website,priority,notes
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(Boolean)) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur); if (row.some(Boolean)) rows.push(row);
  const head = rows.shift()?.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_')) ?? [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]?.trim()])));
}

function Step({ n, title, done, current, children }) {
  return (
    <div className={clsx('rounded-xl border p-3', current ? 'border-orange-400 bg-orange-50/40 ring-1 ring-orange-200' : 'border-slate-200')}>
      <div className="flex items-center gap-2 mb-2">
        <span className={clsx('w-6 h-6 rounded-full grid place-items-center text-xs font-bold', done ? 'bg-green-500 text-white' : current ? 'bg-orange-500 text-white' : 'bg-slate-200 text-slate-500')}>
          {done ? <Check className="w-3.5 h-3.5" /> : n}
        </span>
        <p className="font-semibold text-sm">{title}</p>
        {current && <span className="text-xs text-orange-600 font-medium">← do this now</span>}
      </div>
      <div className="pl-8 space-y-2">{children}</div>
    </div>
  );
}

export default function Outreach() {
  const [leads, setLeads] = useState(null);
  const [sentRecent, setSentRecent] = useState(0);
  const [cap, setCap] = useState(25);
  const [tab, setTab] = useState('todo');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);
  const [notes, setNotes] = useState([]);
  const [sends, setSends] = useState([]);
  const [replies, setReplies] = useState([]);
  const [views, setViews] = useState([]);
  const [viewSend, setViewSend] = useState(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [importing, setImporting] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [callNote, setCallNote] = useState('');
  const [laterDate, setLaterDate] = useState(inDays(7));
  const [showLater, setShowLater] = useState(false);

  const load = useCallback(async () => {
    const [l, st, sd] = await Promise.all([
      supabase.from('outreach_leads').select('*').limit(2000),
      outreachAction('get_settings').catch(() => ({})),
      supabase.from('outreach_sends').select('lead_id,open_count,opened_at').gt('open_count', 0).limit(2000),
    ]);
    const opens = {};
    (sd.data ?? []).forEach((r) => { const o = opens[r.lead_id] ?? { n: 0, at: null }; o.n += r.open_count ?? 0; if (r.opened_at && (!o.at || r.opened_at > o.at)) o.at = r.opened_at; opens[r.lead_id] = o; });
    setLeads((l.data ?? []).map((x) => ({ ...x, _opens: opens[x.id]?.n ?? 0, _openedAt: opens[x.id]?.at ?? null })));
    setSentRecent(st.sent_recent ?? 0);
    if (st.outreach_daily_cap) setCap(Number(st.outreach_daily_cap));
  }, []);
  useEffect(() => { load(); const f = () => document.visibilityState === 'visible' && load(); document.addEventListener('visibilitychange', f); window.addEventListener('focus', f); return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('focus', f); }; }, [load]);

  const list = useMemo(() => {
    const t = TABS.find((x) => x.v === tab);
    const needle = q.toLowerCase();
    return (leads ?? [])
      .filter((l) => t.f(l) && (!needle || [l.church_name, l.email, l.city, l.contact_name].some((v) => v?.toLowerCase().includes(needle))))
      .sort((a, b) => (PRI[a.priority] ?? 9) - (PRI[b.priority] ?? 9) || a.church_name.localeCompare(b.church_name));
  }, [leads, tab, q]);
  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t.v, (leads ?? []).filter(t.f).length])), [leads]);

  const open = leads?.find((l) => l.id === openId) ?? null;
  const idx = open ? list.findIndex((l) => l.id === open.id) : -1;

  useEffect(() => {
    if (!open) { setNotes([]); setSends([]); setReplies([]); setViews([]); return; }
    supabase.from('outreach_notes').select('*').eq('lead_id', open.id).order('created_at', { ascending: false }).then(({ data }) => setNotes(data ?? []));
    supabase.from('outreach_sends').select('*').eq('lead_id', open.id).then(({ data }) => setSends(data ?? []));
    supabase.from('demo_views').select('id,viewed_at').eq('lead_id', open.id).then(({ data }) => setViews(data ?? []));
    supabase.from('inbox_messages').select('id,subject,from_email,received_at,body_text').eq('lead_id', open.id).then(({ data }) => setReplies(data ?? []));
  }, [openId, leads]); // eslint-disable-line

  // Auto-detect a demo that Claude has already published for this church.
  useEffect(() => {
    if (!open || open.demo_url) return;
    demoExists(open.church_name).then(async (ok) => {
      if (!ok) return;
      await supabase.from('outreach_leads').update({ demo_url: demoLink(open.church_name) }).eq('id', open.id);
      toast.success('Demo found and attached');
      load();
    });
  }, [openId]); // eslint-disable-line

  const run = async (fn, ok) => {
    setBusy(true);
    try { const r = await fn(); if (ok) toast.success(ok(r)); await load(); return { r }; }
    catch (e) { toast.error(e.message); return null; }
    finally { setBusy(false); }
  };
  const openLead = (l) => { setOpenId(l.id); setCallNote(''); setShowLater(false); setLaterDate(inDays(7)); };
  const go = (to) => { const t = list[to]; if (t) openLead(t); else { setOpenId(null); toast.success('That was the last one in this list. Nice work.'); } };

  const onImport = async (rows) => {
    if (!rows.length) return toast.error('No rows found. Check the header row.');
    const res = await run(() => outreachAction('import', { rows }), (r) => `Added ${r.added}. Skipped ${r.dupes} duplicates, ${r.blocked} suppressed, ${r.invalid} invalid.`);
    if (res) setImporting(false);
  };

  const showPreview = async (l, kind) => {
    const res = await run(() => outreachAction('preview', { id: l.id, kind }), null);
    if (res) {
      const full = res.r.body; const i = full.indexOf('TrueLink Solutions, 3404 Lucerne');
      setPreview({ lead: l, kind, subject: res.r.subject, text: (i > 0 ? full.slice(0, i) : full).trimEnd(), footer: i > 0 ? full.slice(i) : '', orig: full, origSubject: res.r.subject });
    }
  };
  const sendEmail = async () => {
    const { lead, kind } = preview;
    const body = preview.footer ? `${preview.text.trimEnd()}\n\n${preview.footer}` : preview.text;
    const edited = body !== preview.orig || preview.subject !== preview.origSubject;
    const res = await run(() => outreachAction('send_lead', edited ? { id: lead.id, kind, subject: preview.subject, body } : { id: lead.id, kind }), () => `Email sent to ${lead.church_name}`);
    if (res) setPreview(null);
  };
  const logCall = (l, outcome) => run(() => outreachAction('log_call', { id: l.id, outcome, note: callNote }), () => `Logged: ${outcome}`).then(() => setCallNote(''));
  const saveDemo = async (l, url) => {
    const { error } = await supabase.from('outreach_leads').update({ demo_url: url.trim() || null }).eq('id', l.id);
    if (error) return toast.error(error.message);
    toast.success('Demo link saved'); load();
  };
  const checkDemo = async (l) => {
    if (await demoExists(l.church_name)) { await saveDemo(l, demoLink(l.church_name)); }
    else toast('Not ready yet. Ask Claude to make it (button above), then check again.');
  };
  const copy = async (text, msg) => { try { await navigator.clipboard.writeText(text); toast.success(msg); } catch { toast.error('Could not copy'); } };
  const claudeRequest = (l) =>
    `Use the church-demo-dashboard skill to build and publish a demo dashboard for "${l.church_name}"${l.city ? ` in ${l.city}, FL` : ''}${l.website ? ` (website: ${l.website})` : ''}. ` +
    `Publish it to truelinksolutions.com/demo/${demoSlug(l.church_name)}/ and save the link on this lead in TrueLink HQ (outreach_leads id ${l.id}). Do not send any emails.`;

  const decide = async (l, status, extra = {}) => {
    const label = { engaged: 'Engaged', customer: 'Customer', follow_up_later: 'Follow up later', do_not_contact: 'Ended' }[status];
    if (status === 'do_not_contact' && !confirm(`End outreach to ${l.church_name}? They will never be emailed again.`)) return;
    const nextTarget = list[idx + 1] ?? list[idx - 1] ?? null;
    const res = await run(() => outreachAction('set_status', { id: l.id, status, ...extra }), () => `${l.church_name}: ${label}`);
    if (res) { setShowLater(false); if (nextTarget && tab === 'todo') openLead(nextTarget); else if (tab === 'todo') setOpenId(null); }
  };
  const addNote = async (l, body) => {
    await supabase.from('outreach_notes').insert({ lead_id: l.id, type: 'note', body });
    load();
  };

  if (!leads) return <Spinner />;
  const todoCount = counts.todo;
  const step = open ? (() => {
    if (!open.first_emailed_at && open.email) return 1;
    if (!open.demo_url) return 2;
    if (!open.last_called_at && open.phone) return 3;
    if (!open.demo_sent_at && open.email) return 4;
    return 5;
  })() : 0;

  return (
    <div>
      <PageHeader title="Church Outreach" subtitle="Work through the churches one at a time. Everything you do here also updates the Pipeline.">
        <button className="btn btn-ghost" onClick={() => setImporting(true)}><Upload className="w-4 h-4" /> Add churches</button>
        <button className="btn btn-ghost" onClick={() => setShowSettings((s) => !s)} aria-label="Settings"><Settings2 className="w-4 h-4" /></button>
      </PageHeader>

      {showSettings && (
        <div className="card p-4 mb-4 text-sm flex flex-wrap gap-4 items-center">
          <label className="flex items-center gap-2">Max intro emails per day
            <input type="number" min="1" max="100" className="input w-20" defaultValue={cap} onBlur={(e) => run(() => outreachAction('settings', { outreach_daily_cap: e.target.value }), () => 'Saved')} /></label>
          <button className="btn btn-ghost" onClick={() => { const to = prompt('Send a test of the intro email to:'); to && run(() => outreachAction('send_test', { to }), () => 'Test sent'); }}><Mail className="w-4 h-4" /> Send me a test email</button>
          <span className="text-slate-500">Nothing is ever sent automatically. Emails only go out when someone clicks Send.</span>
        </div>
      )}

      <details className="card p-4 mb-4 text-sm">
        <summary className="cursor-pointer font-medium">New here? How this works (30 seconds)</summary>
        <ol className="list-decimal pl-5 mt-2 space-y-1 text-slate-700">
          <li><b>Need more churches?</b> Click <b>Add churches</b>, copy the request, paste it into Claude. Claude finds them and adds them here.</li>
          <li><b>Click "Start with the next church"</b> and follow the four steps. The orange step is always the one to do now.</li>
          <li><b>Demo:</b> click <b>Copy request for Claude</b>, paste it into Claude, and come back in a few minutes. The demo attaches itself.</li>
          <li><b>After the call</b>, tap what happened, then pick <b>How did it go?</b> and click <b>Next church</b>.</li>
          <li><b>Green "Email opened" badge</b> means that church opened your email. Good moment to call. It is a hint, not proof: some email apps load messages automatically, so an open can be a false alarm. Only emails sent from now on can show opens. You also get a bell notification.</li>
          <li><b>Orange "Clicked demo" badge</b> means that church opened its demo dashboard link. That is a stronger signal than an email open. Your own previews are not counted.</li>
          <li><b>Weekly plan</b> (left menu) is the daily checklist: one goal per day, with a weekly scorecard.</li>
          <li><b>Email activity</b> shows exactly what was sent and when. <b>Inbox</b> shows replies to info@. The <b>bell</b> at the top tells you about new leads, new emails, opens and booked calls.</li>
          <li><b>Edit details</b> on any church (or in Contacts/Pipeline) updates both places, so a missing email added in one shows in the other.</li>
          <li>Everything you do here also updates the Pipeline automatically. Nothing is ever emailed unless you click Send.</li>
        </ol>
      </details>

      <div className="card p-4 mb-4 flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-48">
          <p className="text-lg font-semibold">{todoCount} {todoCount === 1 ? 'church' : 'churches'} to work on</p>
          <p className="text-xs text-slate-500">Intro emails sent today: <b>{sentRecent}</b> of {cap} (we warm up slowly to stay out of spam)</p>
        </div>
        <button className="btn btn-primary" disabled={!todoCount} onClick={() => { setTab('todo'); const first = (leads ?? []).filter(inTodo).sort((a, b) => (PRI[a.priority] ?? 9) - (PRI[b.priority] ?? 9) || a.church_name.localeCompare(b.church_name))[0]; first && openLead(first); }}>
          <Play className="w-4 h-4" /> Start with the next church
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-3">
        {TABS.map((t) => (
          <button key={t.v} onClick={() => setTab(t.v)} className={clsx('rounded-full px-3 py-1 text-sm border', tab === t.v ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50')}>
            {t.label} <span className={clsx('ml-1 text-xs', tab === t.v ? 'text-white/70' : 'text-slate-400')}>{counts[t.v]}</span>
          </button>
        ))}
      </div>
      <div className="relative mb-3 max-w-sm"><Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
        <input className="input pl-9" placeholder="Search churches…" value={q} onChange={(e) => setQ(e.target.value)} /></div>

      {list.length === 0 ? (
        <div className="card"><Empty icon={Mail} title={tab === 'todo' ? 'Nothing to do right now' : 'Nothing here yet'}>{tab === 'todo' ? 'Add more churches, or check back when follow-ups come due.' : 'Churches show up here as you move them along.'}</Empty></div>
      ) : (
        <div className="card divide-y divide-slate-100">
          {list.map((l) => (
            <button key={l.id} className="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-slate-50" onClick={() => openLead(l)}>
              <span className="w-6 text-xs font-bold text-slate-400">{l.priority ?? ''}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium truncate">{l.church_name}</p>
                <p className="text-xs text-slate-500 truncate">{[l.city, l.contact_name].filter(Boolean).join(' · ')}</p>
              </div>
              {l._opens > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-green-50 text-green-700 ring-1 ring-inset ring-green-200 px-2 py-0.5 text-xs font-medium whitespace-nowrap" title={l._openedAt ? `Last opened ${exact(l._openedAt)}` : ''}><Eye className="w-3 h-3" /> Email opened{l._opens > 1 ? ` ×${l._opens}` : ''}</span>}
              {l.demo_view_count > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200 px-2 py-0.5 text-xs font-medium whitespace-nowrap" title={l.demo_last_viewed_at ? `Last viewed ${exact(l.demo_last_viewed_at)}` : ''}><Eye className="w-3 h-3" /> Clicked demo</span>}
              <span className="hidden sm:flex gap-2 text-slate-300">
                <Mail className={clsx('w-4 h-4', l.email && 'text-slate-500')} /><Phone className={clsx('w-4 h-4', l.phone && 'text-slate-500')} />
              </span>
              <Pill a={nextAction(l)} />
            </button>
          ))}
        </div>
      )}

      {importing && <ImportModal onClose={() => setImporting(false)} onImport={onImport} busy={busy} />}

      {preview && (
        <Modal title={preview.kind === 'demo' ? `Demo email to ${preview.lead.church_name}` : `Intro email to ${preview.lead.church_name}`} onClose={() => setPreview(null)} wide>
          <p className="text-xs text-slate-500 mb-1">To: {preview.lead.email}</p>
          <label className="text-xs text-slate-500">Subject (you can edit)</label>
          <input className="input mb-2 font-medium" value={preview.subject} onChange={(e) => setPreview((p) => ({ ...p, subject: e.target.value }))} />
          <label className="text-xs text-slate-500">Message (you can edit anything here)</label>
          <textarea className="input mb-1 text-sm leading-relaxed" style={{ minHeight: '22rem' }} value={preview.text} onChange={(e) => setPreview((p) => ({ ...p, text: e.target.value }))} />
          {preview.footer && <pre className="whitespace-pre-wrap text-xs text-slate-500 bg-slate-50 rounded-lg p-2 mb-3 font-sans">{preview.footer}<span className="block mt-1 italic">This address and opt-out line are added to every email automatically (required by law).</span></pre>}
          {(preview.text !== preview.orig.slice(0, preview.text.length) || preview.subject !== preview.origSubject) && <button className="text-xs underline text-slate-600 mb-3 mr-3" onClick={() => showPreview(preview.lead, preview.kind)}>Reset to the original</button>}
          <button className="btn btn-primary" disabled={busy} onClick={sendEmail}><Mail className="w-4 h-4" /> Send this email</button>
        </Modal>
      )}

      {open && !preview && (
        <Modal title={open.church_name} onClose={() => setOpenId(null)} wide>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm mb-1">
            {open.contact_name && <span className="font-medium">{open.contact_name}</span>}
            {open.email && <span className="text-slate-600">{open.email}</span>}
            {open.phone && <a className="text-blue-700 underline" href={`tel:${open.phone.replace(/[^0-9+]/g, '')}`}>{open.phone}</a>}
            {open.website && <a className="text-blue-700 underline inline-flex items-center gap-1" href={open.website} target="_blank" rel="noreferrer">website <ExternalLink className="w-3 h-3" /></a>}
          </div>
          <p className="text-xs text-slate-500 mb-3">{[open.city, open.county && `${open.county} County`].filter(Boolean).join(', ')}{open.notes ? ` · ${open.notes}` : ''}
            {open.contact_id && <> · <Link className="underline" to={`/contacts/${open.contact_id}`}>Open in Pipeline</Link></>}</p>
          {open.first_emailed_at && (
            <div className="mb-3 grid grid-cols-3 gap-2 text-xs">
              {[['Email sent', true, exact(open.first_emailed_at)], ['Email opened', open._opens > 0, open._openedAt ? exact(open._openedAt) : 'Not yet'], ['Opened demo link', open.demo_view_count > 0, open.demo_last_viewed_at ? exact(open.demo_last_viewed_at) : (open.demo_url ? 'Not yet' : 'No demo yet')]].map(([k, ok, when]) => (
                <div key={k} className={clsx('rounded-lg border px-2.5 py-2', ok ? 'border-green-200 bg-green-50 text-green-800' : 'border-slate-200 bg-slate-50 text-slate-500')}>
                  <p className="font-semibold flex items-center gap-1">{ok ? <Check className="w-3.5 h-3.5" /> : <span className="w-3.5 text-center">·</span>} {k}</p><p className="mt-0.5 opacity-80">{when}</p>
                </div>
              ))}
            </div>
          )}
          {open.demo_view_count > 0 && <p className="mb-2 text-sm text-orange-700 inline-flex items-center gap-1.5"><Eye className="w-4 h-4" /> Viewed their demo dashboard {open.demo_view_count > 1 ? `${open.demo_view_count} times` : 'once'}{open.demo_last_viewed_at ? `, last on ${exact(open.demo_last_viewed_at)}` : ''}.</p>}
          {open._opens > 0 && <p className="mb-2 text-sm text-green-700 inline-flex items-center gap-1.5"><Eye className="w-4 h-4" /> Opened your email {open._opens > 1 ? `${open._opens} times` : 'once'}{open._openedAt ? `, last on ${exact(open._openedAt)}` : ''}. <span className="text-slate-500">(Not always exact: some email apps pre-load messages.)</span></p>}
          <div className="mb-3 flex items-center gap-3"><Pill a={nextAction(open)} /><button className="text-xs underline text-slate-600" onClick={() => setEditing((e) => !e)}>{editing ? 'Close details' : (open.email ? 'Edit details' : 'Add email / edit details')}</button></div>
          {editing && (
            <form className="grid sm:grid-cols-2 gap-2 rounded-xl border border-slate-200 p-3 mb-3 text-sm" onSubmit={async (e) => {
              e.preventDefault(); const f = new FormData(e.target); const v = (k) => (f.get(k) || '').toString().trim() || null;
              const email = v('email')?.toLowerCase() ?? null;
              if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast.error('That email does not look right.');
              const { error } = await supabase.from('outreach_leads').update({ church_name: v('church_name') || open.church_name, contact_name: v('contact_name'), email, phone: v('phone'), city: v('city'), website: v('website') }).eq('id', open.id);
              if (error) return toast.error(error.message.includes('duplicate') ? 'Another record already uses that email.' : error.message);
              toast.success('Saved. Pipeline and Contacts are updated too.'); setEditing(false); load();
            }}>
              {[['church_name', 'Church name'], ['contact_name', 'Contact person'], ['email', 'Email'], ['phone', 'Phone'], ['city', 'City'], ['website', 'Website']].map(([k, l]) => (
                <label key={k} className="block"><span className="text-xs text-slate-500">{l}</span><input name={k} defaultValue={open[k] ?? ''} className="input h-9 w-full" /></label>
              ))}
              <div className="sm:col-span-2 flex items-center gap-2"><button className="btn btn-primary h-9">Save</button><span className="text-xs text-slate-500">Changes here also update the Pipeline and Contacts, and the other way around.</span></div>
            </form>
          )}

          {['engaged', 'customer', 'do_not_contact', 'follow_up_later'].includes(open.status) && !isDue(open) ? (
            <div className="rounded-xl bg-slate-50 p-3 text-sm mb-4">
              This church is marked <b>{nextAction(open).text}</b>.{' '}
              <button className="underline" onClick={() => decide(open, 'engaged')}>Move back to Engaged</button>
              {open.status !== 'customer' && <> · <button className="underline" onClick={() => decide(open, 'customer')}>Mark as Customer</button></>}
            </div>
          ) : (
            <div className="space-y-2 mb-4">
              <Step n={1} title="Send the intro email" done={!!open.first_emailed_at} current={step === 1}>
                {open.first_emailed_at ? <p className="text-xs text-slate-500">Sent {new Date(open.first_emailed_at).toLocaleDateString()}.</p>
                  : open.email ? <button className="btn btn-primary h-9" disabled={busy} onClick={() => showPreview(open, 'cold')}><Mail className="w-4 h-4" /> Preview & send</button>
                  : <p className="text-xs text-slate-500">No email on file. Go straight to the call.</p>}
              </Step>
              <Step n={2} title="Make the demo dashboard" done={!!open.demo_url} current={step === 2}>
                {open.demo_url ? <a className="text-sm text-blue-700 underline inline-flex items-center gap-1" href={open.demo_url} target="_blank" rel="noreferrer">View demo <ExternalLink className="w-3 h-3" /></a> : (
                  <>
                    <p className="text-xs text-slate-600">In Claude, paste the request below. It builds the demo and attaches it here automatically.</p>
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-primary h-9" onClick={() => copy(claudeRequest(open), 'Copied. Paste it into Claude.')}><Copy className="w-4 h-4" /> Copy request for Claude</button>
                      <button className="btn btn-ghost h-9" onClick={() => checkDemo(open)}>Check if it's ready</button>
                    </div>
                    <form onSubmit={(e) => { e.preventDefault(); saveDemo(open, e.target.demo.value); }} className="flex gap-2">
                      <input name="demo" className="input flex-1 h-8 text-xs" placeholder="Or paste a demo link" /><button className="btn btn-ghost h-8 text-xs">Save</button>
                    </form>
                  </>
                )}
              </Step>
              <Step n={3} title="Call the church" done={!!open.last_called_at} current={step === 3}>
                {open.phone ? <a className="btn btn-primary h-9 inline-flex" href={`tel:${open.phone.replace(/[^0-9+]/g, '')}`}><Phone className="w-4 h-4" /> Call {open.phone}</a> : <p className="text-xs text-slate-500">No phone on file.</p>}
                <input className="input h-8 text-xs" placeholder="Quick note about the call (optional)" value={callNote} onChange={(e) => setCallNote(e.target.value)} />
                <div className="flex flex-wrap gap-1.5">
                  <span className="text-xs text-slate-500 self-center">After the call, tap one:</span>
                  {['Spoke with them', 'Left voicemail', 'No answer', 'Wrong number'].map((o) => <button key={o} className="btn btn-ghost h-8 text-xs" disabled={busy} onClick={() => logCall(open, o)}>{o}</button>)}
                </div>
                <CallScript lead={open} onCopy={copy} />
              </Step>
              <Step n={4} title="Email them the demo" done={!!open.demo_sent_at} current={step === 4}>
                {open.demo_sent_at ? <p className="text-xs text-slate-500">Sent {new Date(open.demo_sent_at).toLocaleDateString()}.</p>
                  : !open.demo_url ? <p className="text-xs text-slate-500">Make the demo first (step 2).</p>
                  : !open.email ? <p className="text-xs text-slate-500">No email on file. Ask for one on the call.</p>
                  : <button className="btn btn-primary h-9" disabled={busy} onClick={() => showPreview(open, 'demo')}><Mail className="w-4 h-4" /> Preview & send demo email</button>}
              </Step>
            </div>
          )}

          {!(['engaged', 'customer', 'do_not_contact'].includes(open.status)) && (
            <div className={clsx('rounded-xl border p-3 mb-4', step === 5 ? 'border-orange-400 bg-orange-50/40' : 'border-slate-200')}>
              <p className="font-semibold text-sm mb-2">How did it go?</p>
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-primary h-9" disabled={busy} onClick={() => decide(open, 'engaged')}>Interested (Engaged)</button>
                <button className="btn btn-ghost h-9" disabled={busy} onClick={() => decide(open, 'customer')}>Became a customer</button>
                <button className="btn btn-ghost h-9" disabled={busy} onClick={() => setShowLater((s) => !s)}>Follow up later</button>
                <button className="btn btn-ghost h-9 text-red-600" disabled={busy} onClick={() => decide(open, 'do_not_contact')}>Not interested (End)</button>
              </div>
              {showLater && (
                <div className="flex items-center gap-2 mt-2 text-sm">Remind me on
                  <input type="date" className="input w-40 h-8" value={laterDate} onChange={(e) => setLaterDate(e.target.value)} />
                  <button className="btn btn-primary h-8" disabled={busy} onClick={() => decide(open, 'follow_up_later', { follow_up_on: laterDate })}>Save</button>
                </div>
              )}
              <p className="text-xs text-slate-500 mt-2">"End" means this church is never emailed again.</p>
            </div>
          )}

          <form onSubmit={(e) => { e.preventDefault(); const b = e.target.note.value.trim(); if (b) { addNote(open, b); e.target.reset(); } }} className="flex gap-2 mb-3">
            <input name="note" className="input flex-1" placeholder="Add a note (what they said, who to ask for…)" /><button className="btn btn-ghost">Add</button>
          </form>
          <p className="font-semibold text-sm mb-1">Timeline <span className="font-normal text-xs text-slate-400">(exact times, newest first)</span></p>
          <ul className="text-sm space-y-2 mb-4 max-h-64 overflow-y-auto">
            {[
              ...sends.map((x) => ({ k: 's' + x.id, at: x.sent_at, el: <button className="text-left w-full" onClick={() => setViewSend(x)}><b>{x.kind === 'demo' ? 'Demo email sent' : 'Intro email sent'}</b> to {x.to_email} <SendStatus s={x} /><br /><span className="text-xs text-blue-700 underline">View exactly what was sent</span></button> })),
              ...replies.map((x) => ({ k: 'r' + x.id, at: x.received_at, el: <span><b>Reply received</b>: {x.subject}<br /><span className="text-xs text-slate-500">{(x.body_text || '').slice(0, 200)}</span> <Link className="text-xs text-blue-700 underline" to="/inbox">Open inbox</Link></span> })),
              ...sends.filter((x) => x.opened_at).map((x) => ({ k: 'o' + x.id, at: x.opened_at, el: <span className="text-green-700"><b>Email opened</b> ({x.kind === 'demo' ? 'demo email' : 'intro email'}{x.open_count > 1 ? `, ${x.open_count} times in total` : ''})</span> })),
              ...views.map((x) => ({ k: 'v' + x.id, at: x.viewed_at, el: <span className="text-orange-700"><b>Opened the demo dashboard</b> (clicked the link)</span> })),
              ...notes.filter((n) => n.created_by !== 'tracking').map((n) => ({ k: 'n' + n.id, at: n.created_at, el: <span>{n.body}{n.created_by ? <span className="text-xs text-slate-400"> · {n.created_by}</span> : null}</span> })),
            ].sort((a, b) => new Date(b.at) - new Date(a.at)).map((it) => <li key={it.k}><span className="text-xs text-slate-400">{exact(it.at)}</span><br />{it.el}</li>)}
          </ul>
          {viewSend && <SendDetail send={viewSend} onClose={() => setViewSend(null)} />}

          <div className="flex justify-between items-center pt-3 border-t border-slate-100">
            <button className="btn btn-ghost h-9" disabled={idx <= 0} onClick={() => go(idx - 1)}><ChevronLeft className="w-4 h-4" /> Previous</button>
            <span className="text-xs text-slate-400">{idx >= 0 ? `${idx + 1} of ${list.length}` : ''}</span>
            <button className="btn btn-primary h-9" disabled={idx < 0 || idx >= list.length - 1} onClick={() => go(idx + 1)}>Next church <ChevronRight className="w-4 h-4" /></button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ImportModal({ onClose, onImport, busy }) {
  const [text, setText] = useState('');
  return (
    <Modal title="Add churches" onClose={onClose} wide>
      <p className="text-sm text-slate-600 mb-2">Ask Claude: <i>"Find 25 new churches near Port Charlotte for TrueLink outreach and give me the import list."</i> Paste what it gives you here, or upload the file. Churches already in HQ are skipped automatically, so nobody is added or emailed twice. Churches with only a phone number are fine; they go on your call list.</p>
      <p className="text-xs text-slate-500 mb-2">Columns: <code>church_name, contact_name, email, phone, city, county, website, priority, notes</code></p>
      <button className="btn btn-ghost h-9 mb-2" onClick={() => { navigator.clipboard.writeText('Use the church-outreach-daily skill to find 25 new churches near Port Charlotte, FL that are not already in TrueLink HQ, and add them to HQ. Do not send any emails.'); toast.success('Copied. Paste it into Claude.'); }}><Copy className="w-4 h-4" /> Copy request for Claude (finds 25 new churches)</button>
      <textarea className="input w-full h-40 font-mono text-xs" placeholder="Or paste a list here" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap items-center gap-3 mt-3">
        <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={() => onImport(parseCsv(text))}>Add these churches</button>
        <label className="text-sm text-slate-500">or upload a file <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onImport(parseCsv(await f.text())); }} /></label>
      </div>
    </Modal>
  );
}

const Say = ({ children }) => <p className="pl-3 border-l-2 border-orange-300 italic text-slate-800">{children}</p>;
const H = ({ children }) => <p className="font-semibold text-navy-900 mt-3 first:mt-0">{children}</p>;

// A conversation, not a pitch: ask permission, find the pain, put a number on it, then offer one easy next step.
function CallScript({ lead, onCopy }) {
  const first = (lead.contact_name || '').trim().split(/\s+/)[0] || '';
  const hi = first ? `Hi ${first}` : 'Hi';
  return (
    <details className="text-sm bg-white rounded-lg border border-slate-200 p-2">
      <summary className="cursor-pointer font-medium text-xs">Call script (a conversation, not a pitch)</summary>
      <div className="mt-2 space-y-1.5 text-slate-700 text-xs">
        <p className="text-slate-500">Goal: find out what is costing this church time and people, and see if we can genuinely help. If we can't, say so and move on. Listen more than you talk.</p>

        <H>1. Ask permission</H>
        <Say>"{hi}, this is [name] with TrueLink Solutions. I know I'm calling out of the blue. Can I take 30 seconds to say why I'm calling, and you can tell me if it's worth continuing?"</Say>
        <Say>"We help churches take the admin off their staff and volunteers so more time goes to ministry. I sent you an email about it. Did you get a chance to see it?"</Say>

        <H>2. Find the pain (ask, then stay quiet)</H>
        <Say>"Who ends up handling the scheduling, giving reports and guest follow-up there?"</Say>
        <Say>"Roughly how many hours a week does that take?"</Say>
        <Say>"What happens when that person is out or burned out?"</Say>
        <Say>"If you got a chunk of those hours back, what would you spend them on?"</Say>
        <p className="text-slate-500">Write down their exact words in the note box. Repeat the number back: "So about [X] hours a week, mostly from [person]. Did I get that right?"</p>

        <H>3. Streaming (only if they livestream)</H>
        <Say>"Do you livestream services? What do you run it on today, and how long does it take to train a new volunteer on it?"</Say>
        <Say>"We're beta testing TrueLink Live, a ProPresenter alternative that any volunteer can pick up without training. Churches that join TrueLink this holiday season are the first to get access, before it's released to the public."</Say>

        <H>4. Connect it to what they said</H>
        <Say>"Based on what you told me, [their pain] is the thing TrueLink is built to fix. Members, scheduling, giving, communications and events in one place, so you don't need more staff or more volunteers just to keep things running."</Say>

        <H>5. Offer two easy next steps (both are a yes)</H>
        <Say>"The easiest next step is a 20-minute call with Josh, who can show it working for [church name]. Or I can email the sample dashboard we built for you right now. Which is easier?"</Say>
        <p>If they pick the call, book it while you're on the phone: ask for a day, then use the booking link <button className="underline" onClick={() => onCopy('https://calendly.com/truelinksolutions-info', 'Booking link copied')}>(copy it)</button> or put it on the calendar yourself. If they pick the email, tap Step 4 straight after.</p>

        <H>If they say...</H>
        <div><b>"Not interested."</b> <Say>"Totally fair. Just so I don't waste anyone's time, what are you using today? ... Would it be okay if I check back after the holidays?"</Say></div>
        <div><b>"We don't have the budget."</b> <Say>"Understood. The question I'd ask is what those admin hours already cost you. If it freed up [their number] hours a week, would it be worth a 20-minute look?"</Say></div>
        <div><b>"Just send me information."</b> <Say>"Happy to. So I send the right thing: is the biggest headache scheduling, giving, follow-up, or streaming?" Then send the demo.</Say></div>
        <div><b>"I need to talk to the pastor / board."</b> <Say>"Of course. Who else should see it? I'll send a short demo you can forward, and I'm glad to join a call with them."</Say></div>
        <div><b>"We already have a system."</b> <Say>"Great. What do you like about it, and what do you wish it did?" (Listen for gaps. Don't badmouth anything.)</Say></div>

        <H>Voicemail (under 20 seconds)</H>
        <Say>"{hi}, this is [name] with TrueLink Solutions. I'm reaching out about taking admin off your team so you can spend more time in ministry. I'll send a short email with a sample dashboard we made for your church. You can reach us at info@truelinksolutions.com. Blessings."</Say>

        <H>Afterward</H>
        <p>Tap the call result, then <b>How did it go?</b>: Interested if they want a call, demo or trial; Follow up later with a date if they said "after the holidays"; End only if they clearly say no or ask not to be contacted.</p>
      </div>
    </details>
  );
}
