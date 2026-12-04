import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CalendarCheck, Eye, Mail, MessageSquareReply, UserPlus } from 'lucide-react';
import clsx from 'clsx';
import { supabase } from '@/lib/supabase';

const ICON = { new_lead: UserPlus, new_email: Mail, reply: MessageSquareReply, call_scheduled: CalendarCheck, email_opened: Eye, demo_viewed: Eye };
const stamp = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function NotificationBell({ email, dark }) {
  const [items, setItems] = useState([]);
  const [seen, setSeen] = useState(null);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const nav = useNavigate();

  const load = useCallback(async () => {
    const [n, s] = await Promise.all([
      supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(30),
      supabase.from('notification_state').select('last_seen_at').eq('email', email).maybeSingle(),
    ]);
    setItems(n.data ?? []);
    setSeen(s.data?.last_seen_at ?? '1970-01-01T00:00:00Z');
  }, [email]);

  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close);
  }, []);

  const unread = items.filter((i) => seen && i.created_at > seen).length;
  const markAllSeen = async () => {
    const now = new Date().toISOString();
    setSeen(now);
    await supabase.from('notification_state').upsert({ email, last_seen_at: now });
  };
  const toggle = () => { setOpen((o) => !o); if (open) markAllSeen(); };
  const go = (n) => { setOpen(false); markAllSeen(); if (n.link) nav(n.link); };

  return (
    <div className="relative" ref={ref}>
      <button onClick={toggle} aria-label={`Notifications${unread ? `, ${unread} new` : ''}`}
        className={clsx('relative rounded-lg p-2 transition-colors', dark ? 'text-white/80 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-100')}>
        <Bell className="w-5 h-5" />
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-500 text-white text-[11px] font-semibold flex items-center justify-center">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-[22rem] max-w-[92vw] rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
            <p className="font-semibold text-sm">What's new</p>
            {unread > 0 && <button className="text-xs text-blue-700 hover:underline" onClick={markAllSeen}>Mark all as seen</button>}
          </div>
          <ul className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 && <li className="px-4 py-6 text-sm text-slate-500 text-center">Nothing yet. New leads, replies and booked calls show up here.</li>}
            {items.map((n) => {
              const Icon = ICON[n.type] ?? Bell; const isNew = seen && n.created_at > seen;
              return (
                <li key={n.id}>
                  <button className={clsx('w-full text-left px-4 py-3 flex gap-3 hover:bg-slate-50', isNew && 'bg-orange-50/50')} onClick={() => go(n)}>
                    <Icon className="w-4 h-4 mt-0.5 shrink-0 text-navy-900" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium truncate">{n.title}</span>
                      {n.body && <span className="block text-xs text-slate-500 line-clamp-2">{n.body}</span>}
                      <span className="block text-[11px] text-slate-400 mt-0.5">{stamp(n.created_at)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
