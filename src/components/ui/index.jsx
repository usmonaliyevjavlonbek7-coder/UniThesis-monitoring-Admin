import React from 'react';
import { ChevronLeft, ChevronRight, Inbox, Search } from 'lucide-react';
import { initials } from '../../utils/helpers.js';

export const cx = (...list) => list.filter(Boolean).join(' ');

const BUTTONS = {
  primary: 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm',
  secondary: 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm',
  warning: 'bg-amber-500 text-slate-950 hover:bg-amber-400',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  ghost: 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
};

export function Button({ variant = 'primary', size = 'md', icon: Icon, className, children, type = 'button', ...props }) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm',
        BUTTONS[variant], className,
      )}
      {...props}
    >
      {Icon && <Icon size={size === 'sm' ? 14 : 16} aria-hidden="true" />}
      {children}
    </button>
  );
}

export const Card = ({ className, children, ...props }) => (
  <div className={cx('rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900', className)} {...props}>{children}</div>
);

const TONES = {
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  indigo: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
  emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  orange: 'bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-300',
  red: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300',
};

export const Badge = ({ tone = 'slate', children }) => (
  <span className={cx('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[tone] || TONES.slate)}>{children}</span>
);

export const StatusBadge = ({ map, value }) => {
  const entry = map?.[value] || { label: value || '—', tone: 'slate' };
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
};

export const ProgressBar = ({ value, color = 'bg-indigo-600', label = 'Bajarilish darajasi' }) => (
  <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
    <div className={cx('h-full rounded-full transition-all duration-500', color)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
  </div>
);

export const progressColor = (value) => (value >= 90 ? 'bg-emerald-500' : value >= 35 ? 'bg-indigo-600' : 'bg-amber-500');

export function Capacity({ load, quota }) {
  const full = load >= quota;
  return (
    <div className="flex items-center gap-2" title={full ? 'Kvota to‘lgan' : `Bo‘sh o‘rinlar: ${quota - load}`}>
      <div className="w-full min-w-[3rem]">
        <ProgressBar label="Kvota bandligi" value={(load / Math.max(1, quota)) * 100} color={full ? 'bg-red-500' : load / Math.max(1, quota) >= 0.8 ? 'bg-amber-500' : 'bg-emerald-500'} />
      </div>
      <span className="text-xs font-bold tabular-nums">{load}/{quota}</span>
    </div>
  );
}

export const Avatar = ({ name, size = 'md' }) => (
  <span aria-hidden="true" className={cx('inline-flex shrink-0 items-center justify-center rounded-full bg-indigo-100 font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300', size === 'lg' ? 'h-12 w-12 text-sm' : 'h-9 w-9 text-xs')}>
    {initials(name)}
  </span>
);

const CONTROL = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

export const Input = ({ className, ...props }) => <input className={cx(CONTROL, className)} {...props} />;
export const Textarea = ({ className, ...props }) => <textarea className={cx(CONTROL, 'resize-y', className)} {...props} />;

export const Select = ({ options, className, label, ...props }) => (
  <select aria-label={label} className={cx(CONTROL, className)} {...props}>
    {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
  </select>
);

export const Field = ({ label, hint, children }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{label}</span>
    {children}
    {hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
  </label>
);

export const SearchInput = ({ value, onChange, placeholder }) => (
  <div className="relative">
    <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
    <Input type="search" aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9" />
  </div>
);

export function Tabs({ items, value, onChange }) {
  return (
    <div role="tablist" className="inline-flex max-w-full gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
      {items.map(([key, text]) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} onClick={() => onChange(key)}
          className={cx('whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition', value === key ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200')}>
          {text}
        </button>
      ))}
    </div>
  );
}

export const EmptyState = ({ title, text, action, icon: Icon = Inbox }) => (
  <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
    <span className="rounded-full bg-slate-100 p-3 text-slate-400 dark:bg-slate-800"><Icon size={24} aria-hidden="true" /></span>
    <p className="font-semibold">{title}</p>
    {text && <p className="max-w-sm text-sm text-slate-500 dark:text-slate-400">{text}</p>}
    {action}
  </div>
);

export const PageHeader = ({ title, text, children }) => (
  <div className="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{title}</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{text}</p>
    </div>
    <div className="no-print flex flex-wrap gap-2">{children}</div>
  </div>
);

export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, pageSizeOptions = [10, 20, 50] }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= Math.min(...pageSizeOptions) && page === 1) return null;
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
      <p>Jami <b>{total}</b> ta yozuvdan <b>{from}–{to}</b> ko‘rsatilmoqda</p>
      <div className="flex flex-wrap items-center gap-2">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5">
            <span>Sahifada:</span>
            <select
              aria-label="Sahifadagi yozuvlar soni"
              value={pageSize}
              onChange={(e) => { onPageSizeChange(Number(e.target.value)); onPageChange(1); }}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {pageSizeOptions.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        )}
        <div className="flex items-center gap-1">
          <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
            Oldingi
          </Button>
          <span className="px-2 font-bold tabular-nums">{page} / {totalPages}</span>
          <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
            Keyingi <ChevronRight size={14} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
