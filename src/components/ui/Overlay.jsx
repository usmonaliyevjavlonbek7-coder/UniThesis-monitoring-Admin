import React, { useEffect, useId, useRef } from 'react';
import { CircleCheck, Info, X, CircleX } from 'lucide-react';
import { Button, cx } from './index.jsx';
import { useApp } from '../../store/AppContext.jsx';

// Ochiq oynalar navbati: Escape tugmasi faqat eng ustki oynani yopadi.
const stack = [];

function Overlay({ title, subtitle, onClose, children, footer, drawer, wide }) {
  const titleId = useId();
  const panel = useRef(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const token = {};
    stack.push(token);
    const previous = document.activeElement;
    panel.current?.focus();
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (stack[stack.length - 1] !== token) return;
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab') {
        const items = [...panel.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select, textarea, a[href]')].filter((el) => el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(token), 1);
      if (!stack.length) document.body.style.overflow = '';
      previous?.focus?.();
    };
  }, []);

  return (
    <div className={cx('no-print anim-fade fixed inset-0 z-50 flex bg-slate-950/50', drawer ? 'justify-end' : 'items-center justify-center p-3')}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={cx('flex flex-col bg-white shadow-2xl outline-none dark:bg-slate-900', drawer ? 'anim-slide h-full w-full max-w-2xl' : cx('anim-pop max-h-full w-full rounded-2xl', wide ? 'max-w-2xl' : 'max-w-lg'))}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Yopish"><X size={18} /></Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-4 dark:border-slate-800">{footer}</div>}
      </div>
    </div>
  );
}

export const Modal = (props) => <Overlay {...props} />;
export const Drawer = (props) => <Overlay drawer {...props} />;

export const ConfirmDialog = ({ title, text, confirmText, variant = 'danger', onConfirm, onClose }) => (
  <Modal title={title} onClose={onClose}
    footer={<>
      <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
      <Button variant={variant} onClick={() => { onConfirm(); onClose(); }}>{confirmText}</Button>
    </>}>
    <p className="text-sm text-slate-600 dark:text-slate-300">{text}</p>
  </Modal>
);

const TOASTS = { success: [CircleCheck, 'text-emerald-500'], error: [CircleX, 'text-red-500'], info: [Info, 'text-indigo-500'] };

export function Toaster() {
  const { toasts, dismissToast } = useApp();
  return (
    <div aria-live="polite" className="no-print pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
      {toasts.map((t) => {
        const [Icon, color] = TOASTS[t.tone];
        return (
          <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className="anim-pop pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-800">
            <Icon size={20} className={cx('mt-0.5 shrink-0', color)} />
            <p className="flex-1 text-sm font-medium">{t.message}</p>
            <button type="button" onClick={() => dismissToast(t.id)} aria-label="Bildirishnomani yopish" className="text-slate-400 hover:text-slate-600"><X size={16} /></button>
          </div>
        );
      })}
    </div>
  );
}
