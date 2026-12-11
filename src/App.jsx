import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, LogOut, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { useApp } from './store/AppContext.jsx';
import Header from './components/layout/Header.jsx';
import Sidebar, { navItems } from './components/layout/Sidebar.jsx';
import { Toaster } from './components/ui/Overlay.jsx';
import { Button, Card, Input } from './components/ui/index.jsx';
import Dashboard from './components/pages/Dashboard.jsx';
import Topics from './components/pages/Topics.jsx';
import Applications from './components/pages/Applications.jsx';
import Monitoring from './components/pages/Monitoring.jsx';
import DocumentsCenter from './components/pages/DocumentsCenter.jsx';
import Students from './components/pages/Students.jsx';
import Supervisors from './components/pages/Supervisors.jsx';
import Reports from './components/pages/Reports.jsx';
import AuditLogs from './components/pages/AuditLogs.jsx';
import Settings from './components/pages/Settings.jsx';
import StudentDrawer from './components/pages/StudentDrawer.jsx';
import Login from './components/pages/Login.jsx';
import ForcePasswordChange from './components/pages/ForcePasswordChange.jsx';

const PAGES = {
  dashboard: Dashboard,
  topics: Topics,
  applications: Applications,
  monitoring: Monitoring,
  documents: DocumentsCenter,
  students: Students,
  supervisors: Supervisors,
  reports: Reports,
  audit: AuditLogs,
  settings: Settings,
};

const fromHash = () => {
  const key = window.location.hash.replace('#/', '');
  return PAGES[key] ? key : 'dashboard';
};

export default function App() {
  const {
    isConfigured,
    systemInitialized,
    loading,
    dataLoading,
    syncError,
    isOnline,
    retrySync,
    session,
    profile,
    authError,
    role,
    bootstrapFirstSuperAdmin,
    signOut,
  } = useApp();
  const [route, setRoute] = useState(() => ({ page: fromHash(), params: {}, nonce: 0 }));
  const [menu, setMenu] = useState(false);
  const [studentId, setStudentId] = useState(null);
  const [bootstrapKey, setBootstrapKey] = useState('');
  const [bootstrapUniversity, setBootstrapUniversity] = useState('TATU');
  const [bootstrapping, setBootstrapping] = useState(false);

  const allowed = navItems(role).some((n) => n.key === route.page);
  const page = allowed ? route.page : 'dashboard';
  const Page = PAGES[page];

  const go = useCallback((next, params = {}) => {
    setRoute((r) => ({ page: next, params, nonce: r.nonce + 1 }));
    setMenu(false);
    window.location.hash = `/${next}`;
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const onHash = () => setRoute((r) => (r.page === fromHash() ? r : { page: fromHash(), params: {}, nonce: r.nonce + 1 }));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (!isConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
        <Card className="w-full max-w-lg space-y-3 p-7 text-center shadow-xl">
          <span className="mx-auto inline-flex rounded-full bg-amber-500/15 p-3 text-amber-600 dark:text-amber-400">
            <ShieldAlert size={28} />
          </span>
          <h1 className="text-lg font-extrabold">Firebase sozlamalari topilmadi</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Ilovani ishga tushirish uchun <code className="font-mono font-bold">.env</code> faylini yoki <code className="font-mono font-bold">firebase-applet-config.json</code> konfiguratsiyasini sozlang (<code className="font-mono">.env.example</code> namunasiga qarang).
          </p>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        <p className="text-sm font-semibold">Yuklanmoqda…</p>
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <Login />
        <Toaster />
      </>
    );
  }

  if (!profile) {
    const onBootstrap = async (e) => {
      e.preventDefault();
      setBootstrapping(true);
      try {
        await bootstrapFirstSuperAdmin({
          bootstrapKey,
          fullName: session.displayName || 'Super Admin',
          university: bootstrapUniversity,
        });
      } finally {
        setBootstrapping(false);
      }
    };

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
        <Card className="w-full max-w-md space-y-4 p-7 text-center shadow-xl">
          <span className="mx-auto inline-flex rounded-full bg-amber-500/15 p-3 text-amber-600 dark:text-amber-400">
            <ShieldAlert size={28} />
          </span>
          <h1 className="text-lg font-extrabold">Administrator ruxsati berilmagan</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {authError || 'Sizning Google hisobingiz tizimda administrator yoki ilmiy rahbar sifatida ro‘yxatga olinmagan. Super Admin sizni taklif qilishi lozim.'}
          </p>
          <p className="rounded-lg bg-slate-100 px-3 py-1.5 font-mono text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {session.email}
          </p>

          {!systemInitialized && (
            <form onSubmit={onBootstrap} className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-left dark:border-indigo-900 dark:bg-indigo-950/40">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                <KeyRound size={14} /> Birinchi Super Adminni faollashtirish
              </div>
              <Input
                label="Server bootstrap kaliti (ADMIN_BOOTSTRAP_KEY)"
                type="password"
                value={bootstrapKey}
                onChange={(e) => setBootstrapKey(e.target.value)}
                placeholder="Cloud Function maxfiy kaliti…"
              />
              <Input
                label="Asosiy OTM nomi"
                value={bootstrapUniversity}
                onChange={(e) => setBootstrapUniversity(e.target.value)}
              />
              <Button type="submit" disabled={!bootstrapKey.trim() || bootstrapping} className="w-full">
                {bootstrapping ? 'Tekshirilmoqda…' : 'Super Admin sifatida faollashtirish'}
              </Button>
            </form>
          )}

          <Button icon={LogOut} variant="secondary" onClick={signOut} className="w-full">
            Boshqa Google hisob bilan kirish
          </Button>
        </Card>
        <Toaster />
      </div>
    );
  }

  if (profile.role === 'student') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
        <Card className="w-full max-w-md space-y-4 p-7 text-center shadow-xl">
          <span className="mx-auto inline-flex rounded-full bg-amber-500/15 p-3 text-amber-600 dark:text-amber-400">
            <ShieldAlert size={28} />
          </span>
          <h1 className="text-lg font-extrabold">Bu bo‘lim xodimlar uchun</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Siz talaba hisobi bilan kirdingiz. Bitiruv malakaviy ishingizni boshqarish uchun alohida <b>Talabalar portali</b> ilovasidan foydalaning.
          </p>
          <Button icon={LogOut} onClick={signOut} className="w-full">
            Chiqish
          </Button>
        </Card>
        <Toaster />
      </div>
    );
  }

  if (profile.mustChangePassword) {
    return (
      <>
        <ForcePasswordChange />
        <Toaster />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar page={page} go={go} open={menu} onClose={() => setMenu(false)} />
      <div className="app-main min-w-0 lg:pl-64">
        <Header onMenu={() => setMenu(true)} go={go} openStudent={setStudentId} />
        <main className="anim-fade mx-auto max-w-[1600px] space-y-4 p-3 sm:p-6" key={`${page}-${route.nonce}-${role}-${profile.uid}`}>
          {!isOnline && (
            <div role="status" className="no-print flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              <WifiOff size={18} className="shrink-0" />
              <span>Internet aloqasi uzildi. Aloqa tiklanganda ma’lumotlar avtomatik sinxronlanadi.</span>
            </div>
          )}
          {syncError && (
            <div role="alert" className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
              <span>{syncError}</span>
              <Button size="sm" variant="secondary" icon={RefreshCw} onClick={retrySync}>Qayta urinish</Button>
            </div>
          )}
          {dataLoading && (
            <div role="status" className="no-print rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2 text-xs font-semibold text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300">
              Firebase ma’lumotlari yuklanmoqda…
            </div>
          )}
          <Page go={go} params={route.params} openStudent={setStudentId} />
        </main>
      </div>
      {studentId && <StudentDrawer key={studentId} studentId={studentId} onClose={() => setStudentId(null)} />}
      <Toaster />
    </div>
  );
}
