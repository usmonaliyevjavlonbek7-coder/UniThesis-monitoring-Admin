import React, { useState } from 'react';
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { Button, Card, Field, Input } from '../ui/index.jsx';

export default function ForcePasswordChange() {
  const { profile, completePasswordChange, signOut, toast } = useApp();
  const [tempCode, setTempCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (profile?.inviteId && !tempCode.trim()) {
      toast('Administrator bergan vaqtinchalik parolni kiriting.', 'error');
      return;
    }
    if (password.length < 8) {
      toast('Yangi parol kamida 8 ta belgidan iborat bo‘lishi kerak.', 'error');
      return;
    }
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      toast('Parolda kamida bitta harf va bitta raqam bo‘lishi kerak.', 'error');
      return;
    }
    if (password !== confirm) {
      toast('Parollar mos kelmadi.', 'error');
      return;
    }
    setBusy(true);
    await completePasswordChange(tempCode.trim(), password);
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Card className="w-full max-w-md space-y-5 p-7 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-amber-500/15 p-2.5 text-amber-600 dark:text-amber-400">
            <ShieldCheck size={24} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-lg font-extrabold">Portal xavfsizlik kodi (PIN) o‘rnating</h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Assalomu alaykum, {profile?.fullName}. Administrator bergan bir martalik taklif kodini tasdiqlab, portal uchun xavfsizlik PIN kodini o‘rnating (bu Google parolingizni o‘zgartirmaydi).
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {profile?.inviteId && (
            <Field label="Administrator bergan taklif kodi">
              <Input
                type="password"
                autoComplete="one-time-code"
                required
                value={tempCode}
                onChange={(e) => setTempCode(e.target.value)}
                placeholder="Vaqtinchalik taklif kodini kiriting"
              />
            </Field>
          )}
          <Field label="Yangi portal xavfsizlik kodi (PIN)" hint="Kamida 8 ta belgi, harf va raqam qatnashishi shart">
            <Input
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Yangi portal kodini kiriting"
            />
          </Field>
          <Field label="Portal kodini tasdiqlang">
            <Input
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Kodni qayta kiriting"
            />
          </Field>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" icon={LogOut} onClick={signOut}>
              Chiqish
            </Button>
            <Button type="submit" icon={KeyRound} disabled={busy} className="flex-1">
              {busy ? 'Saqlanmoqda…' : 'Kodni saqlash'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
