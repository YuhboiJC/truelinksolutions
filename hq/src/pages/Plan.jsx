import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, ChevronDown, Clock, Target } from 'lucide-react';
import clsx from 'clsx';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { PageHeader, Spinner } from '@/components/ui';

// ---- The weekly system -------------------------------------------------------
// Built on three ideas: Hormozi (fixed daily volume, "reach out to people every single day"),
// Golden (serve first, follow up until they say yes or no), Martell (one theme per day + a weekly scorecard).
// Daily volume targets (change here if you ever want to raise them):
const T = { leads: 5, emails: 5, calls: 5 };

// auto: the task checks itself from real activity in HQ (counts that day). owner: W = wife, J = Josh. mins = rough time.
const DAYS = [
  {
    key: 'mon', label: 'Mon', name: 'Monday', theme: 'Fill the pipeline',
    goal: `Add ${T.leads} new churches that have an email or phone, and have their contact info checked.`,
    tasks: [
      { key: 'mon_leads', owner: 'W', mins: 40, title: `Find and add ${T.leads} new churches`, auto: 'leads', target: T.leads, how: 'Church Outreach > Add churches > copy the request into Claude. Claude finds churches in Southwest Florida and adds them. Pick churches with a pastor name, and an email or phone number.' },
      { key: 'mon_verify', owner: 'W', mins: 20, title: 'Add any missing emails or phone numbers', how: 'Open churches marked "Add email". Check their website contact page or Facebook, then use Edit details. It also updates Contacts and Pipeline.' },
      { key: 'mon_emails', owner: 'W', mins: 25, title: `Send ${T.emails} intro emails`, auto: 'emails', target: T.emails, how: 'Click "Start with the next church", read the preview, press Send. Takes about 5 minutes each. Never more than the daily limit.' },
      { key: 'mon_josh', owner: 'J', mins: 10, title: 'Josh: look at the numbers and answer any replies in Inbox', how: 'Inbox shows replies to info@. Reply to the warm ones the same day.' },
    ],
  },
  {
    key: 'tue', label: 'Tue', name: 'Tuesday', theme: 'Call day',
    goal: `Make ${T.calls} calls and send ${T.emails} intro emails. Phone calls turn a cold lead into a conversation.`,
    tasks: [
      { key: 'tue_calls', owner: 'W', mins: 45, title: `Call ${T.calls} churches`, auto: 'calls', target: T.calls, how: 'Call churches that were emailed, or have no email. Say who you are, ask: "What takes your team the most time each week?" Log every call, even voicemails.' },
      { key: 'tue_emails', owner: 'W', mins: 25, title: `Send ${T.emails} intro emails`, auto: 'emails', target: T.emails, how: 'Same as Monday.' },
      { key: 'tue_opened', owner: 'W', mins: 15, title: 'Call anyone who opened your email (green "Opened" tab)', how: 'These are the warmest leads. An open is a hint, so open with "I sent you a short note..." rather than "I saw you opened it".' },
      { key: 'tue_demo_req', owner: 'W', mins: 10, title: 'Request demos for churches that replied or showed interest', how: 'Open the church > Copy request for Claude > paste into Claude. Josh approves before it is sent.' },
    ],
  },
  {
    key: 'wed', label: 'Wed', name: 'Wednesday', theme: 'Demo and follow-up day',
    goal: 'Get demos in front of interested churches and follow up with everyone who is due.',
    tasks: [
      { key: 'wed_demos', owner: 'W', mins: 25, title: 'Email demos to churches that are ready', auto: 'demos', target: 1, how: 'Open the church, check the demo link works, press "Email the demo".' },
      { key: 'wed_followups', owner: 'W', mins: 30, title: 'Work every "Follow-up due" church', how: 'To do tab shows what is due. Call first, email second. Always set the next follow-up date before leaving the church.' },
      { key: 'wed_calls', owner: 'W', mins: 35, title: `Call ${T.calls} churches`, auto: 'calls', target: T.calls, how: 'Start with churches that viewed their demo (shown as a "Viewed demo" badge).' },
      { key: 'wed_emails', owner: 'W', mins: 20, title: `Send ${T.emails} intro emails`, auto: 'emails', target: T.emails, how: 'Same as Monday.' },
      { key: 'wed_josh', owner: 'J', mins: 20, title: 'Josh: book calls and run trial walkthroughs', how: 'If a church wants to talk, Josh takes the call. Use the Calendly link.' },
    ],
  },
  {
    key: 'thu', label: 'Thu', name: 'Thursday', theme: 'Content day',
    goal: 'Publish helpful content so churches see TrueLink as a trusted name, not a stranger.',
    tasks: [
      { key: 'thu_posts', owner: 'J', mins: 40, title: 'Josh: write 3 social posts', how: 'One tip for church admin, one behind-the-scenes (what you build), one story from your own church. Helpful first, selling second.' },
      { key: 'thu_post_out', owner: 'W', mins: 20, title: 'Schedule or post them (Facebook, Instagram)', how: 'Post at the same time each day. Reply to every comment within 24 hours.' },
      { key: 'thu_newsletter', owner: 'J', mins: 30, title: 'Draft or send this week\'s newsletter', how: 'Newsletter page. One useful tip, one example, one clear next step.' },
      { key: 'thu_proof', owner: 'W', mins: 15, title: 'Collect one proof item: testimonial, screenshot or result', how: 'Testimonials page. Ask a happy customer for two sentences. Proof beats promises.' },
      { key: 'thu_emails', owner: 'W', mins: 20, title: `Send ${T.emails} intro emails`, auto: 'emails', target: T.emails, how: 'Same as Monday.' },
      { key: 'thu_calls', owner: 'W', mins: 30, title: `Call ${T.calls} churches`, auto: 'calls', target: T.calls, how: 'Same as Tuesday.' },
    ],
  },
  {
    key: 'fri', label: 'Fri', name: 'Friday', theme: 'Customers and review day',
    goal: 'Take care of the people who already said yes, then review the week and set next week\'s targets.',
    tasks: [
      { key: 'fri_checkin', owner: 'W', mins: 30, title: 'Check in with every customer and trial', how: 'A short call or text: "How is it going? Anything confusing?" Fix small problems fast. Happy customers refer others.' },
      { key: 'fri_ask', owner: 'W', mins: 15, title: 'Ask one happy customer for a referral or a testimonial', how: '"Who else at another church deals with the same headaches?" Then thank them.' },
      { key: 'fri_invoices', owner: 'J', mins: 15, title: 'Josh: check invoices and services', how: 'Invoices and Services pages. Anything overdue or expiring soon gets a friendly nudge.' },
      { key: 'fri_calls', owner: 'W', mins: 30, title: `Call ${T.calls} churches`, auto: 'calls', target: T.calls, how: 'Pick the churches that are Engaged or viewed their demo and not yet booked.' },
      { key: 'fri_emails', owner: 'W', mins: 15, title: `Send ${T.emails} intro emails`, auto: 'emails', target: T.emails, how: 'Same as Monday.' },
      { key: 'fri_review', owner: 'J', mins: 20, title: 'Josh and wife: review the scorecard below and write one lesson', how: 'Look at the scorecard. What worked? What do we change next week? Type one sentence in the box.' },
    ],
  },
  {
    key: 'sat', label: 'Sat', name: 'Saturday', theme: 'Rest',
    goal: 'Rest. Nothing is required. Family and church come first.',
    tasks: [
      { key: 'sat_optional', owner: 'W', mins: 10, title: 'Optional: reply to anything urgent in Inbox', how: 'Only if a church wrote and is waiting.' },
    ],
  },
  {
    key: 'sun', label: 'Sun', name: 'Sunday', theme: 'Plan the week',
    goal: 'Ten minutes to get ready, so Monday starts easy.',
    tasks: [
      { key: 'sun_plan', owner: 'J', mins: 10, title: 'Josh: look at next week and pick this week\'s top priority', how: 'One sentence: the one thing that would make next week a win.' },
    ],
  },
];

const mondayOf = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const nice = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const dayIndexToday = () => (new Date().getDay() + 6) % 7;

// Counts of real activity for a given local day
async function dayCounts(date) {
  const a = new Date(date); a.setHours(0, 0, 0, 0);
  const b = addDays(a, 1);
  const r = (q) => q.gte('created_at', a.toISOString()).lt('created_at', b.toISOString());
  const [leads, emails, calls, demos] = await Promise.all([
    r(supabase.from('outreach_leads').select('id', { count: 'exact', head: true })),
    supabase.from('outreach_sends').select('id', { count: 'exact', head: true }).eq('kind', 'cold').neq('status', 'failed').gte('sent_at', a.toISOString()).lt('sent_at', b.toISOString()),
    r(supabase.from('outreach_notes').select('id', { count: 'exact', head: true }).eq('type', 'call')),
    supabase.from('outreach_sends').select('id', { count: 'exact', head: true }).eq('kind', 'demo').neq('status', 'failed').gte('sent_at', a.toISOString()).lt('sent_at', b.toISOString()),
  ]);
  return { leads: leads.count ?? 0, emails: emails.count ?? 0, calls: calls.count ?? 0, demos: demos.count ?? 0 };
}

// Scorecard for a whole week
async function weekScore(monday) {
  const a = monday.toISOString(), b = addDays(monday, 7).toISOString();
  const rng = (q, col = 'created_at') => q.gte(col, a).lt(col, b);
  const [leads, sends, opens, calls, replies, views, won] = await Promise.all([
    rng(supabase.from('outreach_leads').select('id', { count: 'exact', head: true })),
    rng(supabase.from('outreach_sends').select('id,kind', { count: 'exact' }).neq('status', 'failed'), 'sent_at'),
    rng(supabase.from('outreach_sends').select('id', { count: 'exact', head: true }).gt('open_count', 0), 'opened_at'),
    rng(supabase.from('outreach_notes').select('id', { count: 'exact', head: true }).eq('type', 'call')),
    rng(supabase.from('outreach_notes').select('id', { count: 'exact', head: true }).eq('type', 'reply')),
    rng(supabase.from('demo_views').select('id', { count: 'exact', head: true }), 'viewed_at'),
    rng(supabase.from('outreach_leads').select('id', { count: 'exact', head: true }).eq('status', 'customer'), 'updated_at'),
  ]);
  const rows = sends.data ?? [];
  return {
    leads: leads.count ?? 0, emails: rows.filter((s) => s.kind === 'cold').length, demos: rows.filter((s) => s.kind === 'demo').length,
    opens: opens.count ?? 0, calls: calls.count ?? 0, replies: replies.count ?? 0, views: views.count ?? 0, won: won.count ?? 0,
  };
}

const ALL_TASKS = DAYS.flatMap((d) => d.tasks.map((t) => ({ ...t, day: d.key })));

export default function Plan() {
  const [monday, setMonday] = useState(() => mondayOf(new Date()));
  const [day, setDay] = useState(() => DAYS[dayIndexToday()].key);
  const [checks, setChecks] = useState({});
  const [counts, setCounts] = useState({ leads: 0, emails: 0, calls: 0, demos: 0 });
  const [score, setScore] = useState(null);
  const [history, setHistory] = useState(null);
  const [me, setMe] = useState('');
  const [open, setOpen] = useState({});
  const [note, setNote] = useState('');
  const week = ymd(monday);
  const isThisWeek = week === ymd(mondayOf(new Date()));

  useEffect(() => { supabase.auth.getUser().then(({ data }) => setMe(data.user?.email ?? '')); }, []);

  const loadChecks = useCallback(async () => {
    const { data } = await supabase.from('weekly_checks').select('*').eq('week_start', week);
    const m = {}; (data ?? []).forEach((r) => { m[r.task_key] = r; });
    setChecks(m); setNote(m.review_note?.note ?? '');
  }, [week]);
  useEffect(() => { loadChecks(); }, [loadChecks]);

  const dayDate = addDays(monday, DAYS.findIndex((d) => d.key === day));
  const loadCounts = useCallback(() => { dayCounts(dayDate).then(setCounts); }, [week, day]); // eslint-disable-line
  useEffect(() => { loadCounts(); const f = () => document.visibilityState === 'visible' && loadCounts(); document.addEventListener('visibilitychange', f); window.addEventListener('focus', f); return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('focus', f); }; }, [loadCounts]);
  useEffect(() => { setScore(null); weekScore(monday).then(setScore); }, [week]); // eslint-disable-line

  // History: last 8 weeks, completion from checks plus numbers
  useEffect(() => {
    (async () => {
      const weeks = Array.from({ length: 8 }, (_, i) => addDays(mondayOf(new Date()), -7 * i));
      const { data } = await supabase.from('weekly_checks').select('week_start,task_key,done').gte('week_start', ymd(weeks[7])).eq('done', true);
      const doneBy = {}; (data ?? []).forEach((r) => { if (r.task_key !== 'review_note') doneBy[r.week_start] = (doneBy[r.week_start] ?? 0) + 1; });
      const scores = await Promise.all(weeks.map(weekScore));
      setHistory(weeks.map((w, i) => ({ w, done: doneBy[ymd(w)] ?? 0, s: scores[i] })));
    })();
  }, [checks]);

  const isDone = (t) => {
    if (checks[t.key]?.done) return true;
    return t.auto && t.day === day && counts[t.auto] >= t.target;
  };
  const doneCount = (d) => d.tasks.filter((t) => checks[t.key]?.done || (t.auto && d.key === day && counts[t.auto] >= t.target)).length;
  const weekDone = ALL_TASKS.filter((t) => checks[t.key]?.done).length;

  async function toggle(t) {
    const cur = !!checks[t.key]?.done;
    const row = { week_start: week, task_key: t.key, done: !cur, done_by: !cur ? me : null, done_at: !cur ? new Date().toISOString() : null };
    setChecks((c) => ({ ...c, [t.key]: { ...(c[t.key] ?? {}), ...row } }));
    const { error } = await supabase.from('weekly_checks').upsert(row);
    if (error) { toast.error('Could not save that check'); loadChecks(); }
  }
  async function saveNote() {
    const { error } = await supabase.from('weekly_checks').upsert({ week_start: week, task_key: 'review_note', done: false, note, done_by: me });
    if (error) toast.error('Could not save'); else toast.success('Saved');
  }

  const d = DAYS.find((x) => x.key === day);
  const totalMins = d.tasks.reduce((n, t) => n + t.mins, 0);
  const pct = Math.round((weekDone / ALL_TASKS.length) * 100);

  const targets = [
    ['Churches added', score?.leads, T.leads * 5], ['Intro emails sent', score?.emails, T.emails * 5], ['Calls made', score?.calls, T.calls * 5],
    ['Demos emailed', score?.demos, 3], ['Emails opened', score?.opens, null], ['Demos viewed', score?.views, null],
    ['Replies', score?.replies, null], ['Customers won', score?.won, null],
  ];

  return (
    <div>
      <PageHeader title="Weekly plan" subtitle="One goal per day. Check things off as you go. The numbers fill in by themselves.">
        <div className="flex items-center gap-1">
          <button className="btn btn-secondary" onClick={() => setMonday(addDays(monday, -7))} aria-label="Previous week"><ChevronLeft className="w-4 h-4" /></button>
          <span className="px-2 text-sm font-medium whitespace-nowrap">{isThisWeek ? 'This week' : 'Week of'} · {nice(monday)} to {nice(addDays(monday, 6))}</span>
          <button className="btn btn-secondary" onClick={() => setMonday(addDays(monday, 7))} aria-label="Next week"><ChevronRight className="w-4 h-4" /></button>
        </div>
      </PageHeader>

      <div className="card p-4 mb-4">
        <div className="flex items-center justify-between text-sm mb-1.5"><span className="font-medium">Week progress</span><span className="text-slate-500">{weekDone} of {ALL_TASKS.length} tasks · {pct}%</span></div>
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-green-500 transition-all" style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="flex gap-1.5 mb-4 overflow-x-auto pb-1">
        {DAYS.map((x, i) => {
          const dt = addDays(monday, i); const today = isThisWeek && i === dayIndexToday();
          const n = x.tasks.filter((t) => checks[t.key]?.done).length;
          return (
            <button key={x.key} onClick={() => setDay(x.key)} className={clsx('rounded-xl border px-3 py-2 text-left min-w-[5.2rem] shrink-0', day === x.key ? 'bg-navy-900 text-white border-navy-900' : 'bg-white border-slate-200 hover:bg-slate-50')}>
              <span className="block text-xs font-semibold">{x.label}{today && <span className={clsx('ml-1 text-[10px] font-bold', day === x.key ? 'text-orange-300' : 'text-orange-600')}>TODAY</span>}</span>
              <span className={clsx('block text-[11px]', day === x.key ? 'text-white/70' : 'text-slate-400')}>{nice(dt)}</span>
              <span className={clsx('block text-[11px] mt-0.5', day === x.key ? 'text-white/80' : 'text-slate-500')}>{n}/{x.tasks.length} done</span>
            </button>
          );
        })}
      </div>

      <div className="card p-5 mb-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-orange-600 flex items-center gap-1.5"><Target className="w-3.5 h-3.5" /> {d.name}: {d.theme}</p>
        <p className="text-lg font-semibold mt-1">{d.goal}</p>
        <p className="text-xs text-slate-500 mt-1 flex items-center gap-1"><Clock className="w-3 h-3" /> About {Math.round(totalMins / 60 * 10) / 10} hours total. Wife tasks are the "W" ones, Josh's are "J".</p>
      </div>

      <div className="card divide-y divide-slate-100 mb-6">
        {d.tasks.map((t) => {
          const auto = t.auto && t.day === day ? { n: Math.min(counts[t.auto], 99), target: t.target } : null;
          const done = isDone(t);
          return (
            <div key={t.key} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <button onClick={() => toggle(t)} aria-label={done ? 'Mark not done' : 'Mark done'} className={clsx('mt-0.5 w-6 h-6 rounded-md border-2 flex items-center justify-center shrink-0', done ? 'bg-green-500 border-green-500 text-white' : 'border-slate-300 hover:border-slate-400')}>
                  {done && <Check className="w-4 h-4" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className={clsx('font-medium', done && 'line-through text-slate-400')}>{t.title}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs">
                    <span className={clsx('rounded-full px-2 py-0.5 font-semibold', t.owner === 'J' ? 'bg-violet-50 text-violet-700' : 'bg-blue-50 text-blue-700')}>{t.owner === 'J' ? 'Josh' : 'Wife'}</span>
                    <span className="text-slate-400">~{t.mins} min</span>
                    {auto && <span className={clsx('rounded-full px-2 py-0.5 font-medium', auto.n >= auto.target ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700')}>{auto.n} of {auto.target}{ymd(dayDate) === ymd(new Date()) ? ' so far today' : ' that day'}</span>}
                    {checks[t.key]?.done && checks[t.key]?.done_by && <span className="text-slate-400">checked by {checks[t.key].done_by.split('@')[0]}</span>}
                    <button className="text-slate-500 underline inline-flex items-center gap-0.5" onClick={() => setOpen((o) => ({ ...o, [t.key]: !o[t.key] }))}>How <ChevronDown className={clsx('w-3 h-3 transition-transform', open[t.key] && 'rotate-180')} /></button>
                  </div>
                  {open[t.key] && <p className="text-sm text-slate-600 mt-2 bg-slate-50 rounded-lg p-3">{t.how}</p>}
                </div>
              </div>
            </div>
          );
        })}
        <div className="px-4 py-3 text-xs text-slate-500 flex flex-wrap gap-3">
          <Link className="underline" to="/outreach">Church Outreach</Link><Link className="underline" to="/inbox">Inbox</Link><Link className="underline" to="/email-activity">Email activity</Link><Link className="underline" to="/newsletter">Newsletter</Link><Link className="underline" to="/testimonials">Testimonials</Link><Link className="underline" to="/contacts">Contacts</Link>
        </div>
      </div>

      <div className="card p-5 mb-6">
        <h2 className="font-semibold mb-0.5">Weekly scorecard</h2>
        <p className="text-xs text-slate-500 mb-3">Counted automatically from Church Outreach. Targets assume 5 working days.</p>
        {!score ? <Spinner /> : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {targets.map(([label, v, tgt]) => (
              <div key={label} className="rounded-lg border border-slate-200 p-3">
                <p className="text-2xl font-bold text-navy-900">{v}{tgt ? <span className="text-sm font-medium text-slate-400"> / {tgt}</span> : null}</p>
                <p className="text-xs text-slate-500">{label}</p>
                {tgt ? <div className="h-1 rounded-full bg-slate-100 mt-2"><div className={clsx('h-full rounded-full', v >= tgt ? 'bg-green-500' : 'bg-amber-400')} style={{ width: `${Math.min(100, (v / tgt) * 100)}%` }} /></div> : null}
              </div>
            ))}
          </div>
        )}
        <p className="text-sm font-medium mt-4 mb-1">What did we learn this week? What changes next week?</p>
        <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} placeholder="One or two sentences." />
        <button className="btn btn-secondary mt-2" onClick={saveNote}>Save note</button>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Past weeks</h2>
        {!history ? <Spinner /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-100"><th className="py-1.5 pr-3">Week of</th><th className="pr-3">Tasks done</th><th className="pr-3">Added</th><th className="pr-3">Emails</th><th className="pr-3">Opens</th><th className="pr-3">Calls</th><th className="pr-3">Demos</th><th>Won</th></tr></thead>
              <tbody>
                {history.map(({ w, done, s }) => (
                  <tr key={ymd(w)} className="border-b border-slate-50 cursor-pointer hover:bg-slate-50" onClick={() => setMonday(w)}>
                    <td className="py-1.5 pr-3 font-medium">{nice(w)}</td><td className="pr-3">{Math.round((done / ALL_TASKS.length) * 100)}%</td>
                    <td className="pr-3">{s.leads}</td><td className="pr-3">{s.emails}</td><td className="pr-3">{s.opens}</td><td className="pr-3">{s.calls}</td><td className="pr-3">{s.demos}</td><td>{s.won}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
