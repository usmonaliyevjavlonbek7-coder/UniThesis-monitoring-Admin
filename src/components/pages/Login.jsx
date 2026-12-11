import React, { useState } from 'react';
import { GraduationCap, KeyRound, LogIn, Mail } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { Button, Card, Field, Input } from '../ui/index.jsx';
import { Modal } from '../ui/Overlay.jsx';

export default function Login() {
  const { signIn, signInWithEmail, sendPasswordReset } = useApp();
  const [busy, setBusy] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [resetModal, setResetModal] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');

  const handleGoogleSignIn = async () => {
    setBusy(true);
    await signIn();
    setBusy(false);
  };

  const handleEmailSignIn = async (e) => {
    e.preventDefault();
    setBusy(true);
    await signInWithEmail(email, password);
    setBusy(false);
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await sendPasswordReset(resetEmail);
    setBusy(false);
    if (ok) {
      setResetModal(false);
      setResetEmail('');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Card className="w-full max-w-md space-y-6 p-7 shadow-xl">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-indigo-600 p-2.5 text-white">
            <GraduationCap size={26} aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">UniThesis</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">Kafedra va ilmiy rahbarlar boshqaruv paneli</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
            Tizimga kirish Google hisobingiz orqali amalga oshiriladi. Ilmiy rahbarlar avval kafedra mudiri tomonidan ro‘yxatga qo‘shilgan bo‘lishi kerak.
          </div>

          <Button type="button" icon={LogIn} disabled={busy} onClick={handleGoogleSignIn} className="w-full">
            {busy ? 'Ulanmoqda…' : 'Google orqali kirish'}
          </Button>

          <button
            type="button"
            onClick={() => setShowEmailForm((v) => !v)}
            className="flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-600 dark:text-slate-400"
          >
            <Mail size={14} aria-hidden="true" />
            {showEmailForm ? 'Email/parol shaklini yopish' : 'Email va parol orqali kirish'}
          </button>

          {showEmailForm && (
            <form onSubmit={handleEmailSignIn} className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <Field label="Elektron pochta">
                <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="rahbar@university.uz" />
              </Field>
              <Field label="Parol">
                <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
              </Field>
              <div className="flex items-center justify-between gap-2">
                <button type="button" onClick={() => setResetModal(true)} className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
                  Parolni unutdingizmi?
                </button>
                <Button type="submit" size="sm" disabled={busy}>Kirish</Button>
              </div>
            </form>
          )}
        </div>

        <p className="border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
          Ushbu panel kafedra mudiri (administrator) va ilmiy rahbarlar uchun mo‘ljallangan. Talabalar o‘z shaxsiy portali orqali kirishlari kerak.
        </p>
      </Card>

      {resetModal && (
        <Modal title="Firebase parolini tiklash" subtitle="Email/parol orqali ro‘yxatdan o‘tgan hisoblar uchun" onClose={() => setResetModal(false)}>
          <form onSubmit={handleReset} className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Elektron pochta manzilingizni kiriting. Agar hisobingiz Email/parol provayderi orqali yaratilgan bo‘lsa, parolni tiklash havolasi yuboriladi. Google hisoblar uchun Google parol tiklash xizmatidan foydalaning.
            </p>
            <Field label="Elektron pochta">
              <Input type="email" required value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} placeholder="rahbar@university.uz" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setResetModal(false)}>Bekor qilish</Button>
              <Button type="submit" icon={KeyRound} disabled={busy}>{busy ? 'Yuborilmoqda…' : 'Havolani yuborish'}</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
