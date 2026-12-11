import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, ChevronDown, LogOut, Menu, Moon, Sun, UserRound } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { markNotifications } from '../../store/actions.js';
import { Avatar, Button, EmptyState, SearchInput, cx } from '../ui/index.jsx';
import { formatDateTime, matches, shortName } from '../../utils/helpers.js';

function useDismiss(close) {
  const ref = useRef(null);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);
  useEffect(() => {
    const down = (e) => ref.current && !ref.current.contains(e.target) && closeRef.current();
    const key = (e) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, []);
  return ref;
}

const PANEL = 'anim-pop absolute z-30 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900';

function GlobalSearch({ go, openStudent }) {
  const { data, visibleStudents } = useApp();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useDismiss(() => setOpen(false));

  const groups = !query.trim() ? [] : [
    ['Talabalar', visibleStudents.filter((s) => matches(query, s.name, s.group)).slice(0, 5)
      .map((s) => ({ id: s.id, title: s.name, text: s.group, act: () => openStudent(s.id) }))],
    ['Mavzular', data.topics.filter((t) => matches(query, t.title, t.category)).slice(0, 5)
      .map((t) => ({ id: t.id, title: t.title, text: t.category, act: () => go('topics', { query: t.title }) }))],
    ['Ilmiy rahbarlar', data.supervisors.filter((s) => matches(query, s.name, s.specialization, s.university)).slice(0, 4)
      .map((s) => ({ id: s.id, title: s.name, text: `${s.title}, ${s.university}`, act: () => go('supervisors', { query: s.name }) }))],
  ].filter(([, list]) => list.length);

  return (
    <div ref={ref} className="relative w-full" onFocus={() => setOpen(true)}>
      <SearchInput value={query} onChange={(v) => { setQuery(v); setOpen(true); }} placeholder="Talaba, mavzu yoki rahbarni qidirish…" />
      {open && query.trim() && (
        <div className={cx(PANEL, 'left-0 right-0 p-2')}>
          {!groups.length && <p className="p-3 text-sm text-slate-500">“{query}” bo‘yicha hech narsa topilmadi.</p>}
          {groups.map(([title, list]) => (
            <div key={title}>
              <p className="px-2 py-1 text-xs font-bold text-slate-400">{title}</p>
              {list.map((item) => (
                <button key={item.id} type="button" className="block w-full rounded-lg px-2 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                  onClick={() => { item.act(); setQuery(''); setOpen(false); }}>
                  <span className="block text-sm font-semibold">{item.title}</span>
                  <span className="block text-xs text-slate-500">{item.text}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Notifications({ go, openStudent }) {
  const { data, me, isAdmin, role, supervisor, run } = useApp();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const ref = useDismiss(() => setOpen(false));
  const list = data.notifications;
  const unread = list.filter((n) => !n.read).length;
  const shown = filter === 'unread' ? list.filter((n) => !n.read) : list;

  const select = async (n) => {
    if (!n.read) await run(markNotifications, { to: me.key, id: n.id });
    setOpen(false);
    if (isAdmin && data.applications.some((a) => a.studentId === n.studentId && a.status === 'pending')) {
      go('applications');
    } else if (n.studentId && (role !== 'supervisor' || data.students.some((s) => s.id === n.studentId && s.supervisorId === supervisor?.id))) {
      openStudent(n.studentId);
    }
  };

  return (
    <div ref={ref} className="sm:relative">
      <Button variant="ghost" onClick={() => setOpen((v) => !v)} aria-label={`Bildirishnomalar, o‘qilmagan: ${unread}`} aria-expanded={open} className="relative !px-2">
        <Bell size={20} />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{unread}</span>}
      </Button>
      {open && (
        <div className={cx(PANEL, 'left-3 right-3 sm:left-auto sm:right-0 sm:w-96')}>
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
            <p className="font-bold">Bildirishnomalar ({list.length})</p>
            {unread > 0 && <Button variant="ghost" size="sm" icon={CheckCheck} onClick={() => run(markNotifications, { to: me.key })}>Barchasi o‘qildi</Button>}
          </div>
          {list.length > 0 && (
            <div className="flex gap-2 border-b border-slate-100 px-4 py-2 text-xs dark:border-slate-800">
              <button type="button" onClick={() => setFilter('all')} className={cx('rounded-md px-2.5 py-1 font-semibold', filter === 'all' ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' : 'text-slate-500')}>
                Barchasi ({list.length})
              </button>
              <button type="button" onClick={() => setFilter('unread')} className={cx('rounded-md px-2.5 py-1 font-semibold', filter === 'unread' ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' : 'text-slate-500')}>
                O‘qilmagan ({unread})
              </button>
            </div>
          )}
          {!shown.length && <EmptyState icon={Bell} title={filter === 'unread' ? 'O‘qilmagan bildirishnoma yo‘q' : 'Bildirishnomalar yo‘q'} />}
          {shown.slice(0, 30).map((n) => (
            <button key={n.id} type="button" onClick={() => select(n)} className="flex w-full gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800">
              <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-indigo-500')} />
              <span>
                <span className={cx('block text-sm', !n.read && 'font-semibold')}>{n.text}</span>
                <span className="text-xs text-slate-500">{formatDateTime(n.at)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ProfileMenu({ go }) {
  const { me, role, prefs, updatePrefs, signOut, toast } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(() => setOpen(false));
  const profile = () => {
    setOpen(false);
    if (role === 'supervisor') go('supervisors', { query: me.name });
    else go('dashboard');
  };
  return (
    <div ref={ref} className="sm:relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Foydalanuvchi menyusi" aria-expanded={open} className="flex items-center gap-2 rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
        <Avatar name={me.name} />
        <span className="hidden text-left xl:block">
          <span className="block text-sm font-bold leading-tight">{shortName(me.name)}</span>
          <span className="block text-xs text-slate-500">{me.subtitle}</span>
        </span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className={cx(PANEL, 'right-3 w-64 p-2 sm:right-0')}>
          <div className="border-b border-slate-200 px-2 pb-2 dark:border-slate-700">
            <p className="text-sm font-bold">{me.name}</p>
            <p className="text-xs text-slate-500">{me.subtitle}</p>
          </div>
          <Button variant="ghost" icon={UserRound} className="mt-2 w-full !justify-start" onClick={profile}>
            {role === 'supervisor' ? 'Mening yuklamam' : 'Kafedra ko‘rsatkichlari'}
          </Button>
          <Button variant="ghost" icon={prefs.dark ? Sun : Moon} className="w-full !justify-start"
            onClick={() => { updatePrefs({ dark: !prefs.dark }); toast(prefs.dark ? 'Yorug‘ mavzu yoqildi.' : 'Qorong‘i mavzu yoqildi.', 'info'); }}>
            {prefs.dark ? 'Yorug‘ mavzu' : 'Qorong‘i mavzu'}
          </Button>
          <Button variant="ghost" icon={LogOut} className="w-full !justify-start text-red-600 dark:text-red-400" onClick={() => { setOpen(false); signOut(); }}>
            Tizimdan chiqish
          </Button>
        </div>
      )}
    </div>
  );
}

export default function Header({ onMenu, go, openStudent }) {
  const { prefs, updatePrefs } = useApp();
  return (
    <header className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
      <div className="relative flex items-center gap-2 px-3 py-2.5 sm:px-6">
        <Button variant="ghost" className="!px-2 lg:hidden" onClick={onMenu} aria-label="Menyuni ochish"><Menu size={20} /></Button>
        <div className="min-w-0 max-w-xl flex-1"><GlobalSearch go={go} openStudent={openStudent} /></div>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" className="!hidden !px-2 sm:!inline-flex" onClick={() => updatePrefs({ dark: !prefs.dark })} aria-label={prefs.dark ? 'Yorug‘ mavzuga o‘tish' : 'Qorong‘i mavzuga o‘tish'}>
            {prefs.dark ? <Sun size={20} /> : <Moon size={20} />}
          </Button>
          <Notifications go={go} openStudent={openStudent} />
          <ProfileMenu go={go} />
        </div>
      </div>
    </header>
  );
}
