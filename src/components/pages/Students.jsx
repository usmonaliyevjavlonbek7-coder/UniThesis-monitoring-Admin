import React, { useMemo, useRef, useState } from 'react';
import { Copy, Download, FileSpreadsheet, KeyRound, Lock, Mail, Pencil, Plus, ShieldAlert, Trash2, Unlock, Upload, UserCheck } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { DEGREE_TYPES } from '../../constants/thesis.js';
import {
  bulkImportStudents,
  createStudentAccount,
  deleteStudentAccount,
  resetStudentPassword,
  toggleStudentActive,
  updateStudentProfile,
} from '../../store/actions.js';
import { downloadCsv, matches, paginate, parseCsvText, reportRows, shortName, STUDENT_STATUS, studentStatus } from '../../utils/helpers.js';
import { Avatar, Badge, Button, Card, EmptyState, Field, Input, PageHeader, Pagination, SearchInput, Select, StatusBadge } from '../ui/index.jsx';
import { ConfirmDialog, Modal } from '../ui/Overlay.jsx';

function StudentFormModal({ student, onClose, onCreated }) {
  const { run } = useApp();
  const [busy, setBusy] = useState(false);
  const isEdit = Boolean(student);
  const [form, setForm] = useState({
    fullName: student?.name || '',
    email: student?.email || '',
    type: student?.type || 'bachelor',
    group: student?.group || '',
    university: student?.university || 'TATU',
    phone: student?.phone || '',
    tempPassword: '',
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    if (isEdit) {
      const ok = await run(updateStudentProfile, { studentId: student.id, form });
      setBusy(false);
      if (ok) onClose();
      return;
    }
    const res = await run(createStudentAccount, form);
    setBusy(false);
    if (res) {
      onCreated({
        title: 'Talaba hisobi yaratildi',
        name: form.fullName,
        email: form.email,
        temporaryPassword: res.temporaryPassword,
      });
      onClose();
    }
  };

  return (
    <Modal
      wide
      title={isEdit ? 'Talaba ma’lumotlarini tahrirlash' : 'Yangi talaba hisobini yaratish'}
      subtitle={isEdit ? student.email || student.group : 'Talaba birinchi kirishda vaqtinchalik kirish kodini yangilashi shart bo‘ladi'}
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" form="student-form" disabled={busy}>
            {busy ? 'Saqlanmoqda…' : isEdit ? 'O‘zgarishlarni saqlash' : 'Hisob yaratish'}
          </Button>
        </>
      )}
    >
      <form id="student-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Talaba F.I.Sh."><Input required value={form.fullName} onChange={set('fullName')} placeholder="Aliyev Bekzod Farhodovich" /></Field>
        </div>
        <Field label="Elektron pochta (login)">
          <Input type="email" required disabled={isEdit} value={form.email} onChange={set('email')} placeholder="b.aliyev@student.uz" />
        </Field>
        <Field label="Telefon raqam (ixtiyoriy)">
          <Input value={form.phone} onChange={set('phone')} placeholder="+998 90 123 45 67" />
        </Field>
        <Field label="Ta’lim darajasi">
          <Select value={form.type} disabled={Boolean(isEdit && student?.topicId)} onChange={set('type')} options={Object.entries(DEGREE_TYPES)} />
        </Field>
        <Field label="Akademik guruh">
          <Input required value={form.group} onChange={set('group')} placeholder="941-22" />
        </Field>
        <Field label="OTM">
          <Input required value={form.university} onChange={set('university')} placeholder="TATU" />
        </Field>
        {!isEdit && (
          <Field label="Vaqtinchalik kirish kodi (ixtiyoriy)" hint="Bo‘sh qoldirilsa, xavfsiz kod avtomatik yaratiladi">
            <Input value={form.tempPassword} onChange={set('tempPassword')} placeholder="Avtomatik yaratish" />
          </Field>
        )}
      </form>
    </Modal>
  );
}

function BulkImportModal({ onClose, onResult }) {
  const { run, toast } = useApp();
  const [rows, setRows] = useState([]);
  const [rawText, setRawText] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const handleText = (text) => {
    setRawText(text);
    setRows(parseCsvText(text));
  };

  const handleFile = async (file) => {
    if (!file) return;
    const text = await file.text();
    handleText(text);
  };

  const downloadTemplate = () => {
    downloadCsv([
      {
        'F.I.Sh.': 'Karimov Jasur Alisherovich',
        'Email': 'j.karimov@student.uz',
        'Guruh': '941-22',
        'OTM': 'TATU',
        'Daraja': 'bachelor',
        'Telefon': '+998901234567',
      },
    ], 'talabalar-import-shablon.csv');
    toast('Import shabloni yuklab olindi.', 'info');
  };

  const submit = async () => {
    if (!rows.length) {
      toast('Avval yaroqli CSV fayl yuklang yoki matn kiriting.', 'error');
      return;
    }
    setBusy(true);
    const res = await run(bulkImportStudents, { rows });
    setBusy(false);
    if (res) {
      onResult(res);
      onClose();
    }
  };

  return (
    <Modal
      wide
      title="Talabalarni CSV orqali ommaviy import qilish"
      subtitle="Ustunlar: F.I.Sh., Email, Guruh, OTM, Daraja (bachelor/master), Telefon"
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" icon={Download} onClick={downloadTemplate}>Shablonni yuklab olish</Button>
          <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
          <Button icon={Upload} disabled={!rows.length || busy} onClick={submit}>
            {busy ? 'Import qilinmoqda…' : `${rows.length} ta talabani import qilish`}
          </Button>
        </>
      )}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon={FileSpreadsheet} onClick={() => fileRef.current?.click()}>
            CSV faylni tanlash
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          <span className="text-xs text-slate-500">Topilgan qatorlar: <b>{rows.length}</b> ta</span>
        </div>

        <Field label="Yoki CSV matnini shu yerga qo‘ying">
          <textarea
            rows={6}
            value={rawText}
            onChange={(e) => handleText(e.target.value)}
            placeholder={'F.I.Sh.;Email;Guruh;OTM;Daraja;Telefon\nAliyev Bekzod;b.aliyev@student.uz;941-22;TATU;bachelor;+998901234567'}
            className="w-full rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </Field>
      </div>
    </Modal>
  );
}

function RecoveryModal({ student, onClose, onCodeRotated }) {
  const { run } = useApp();
  const [busy, setBusy] = useState(false);

  const runRecovery = async (mode) => {
    setBusy(true);
    const res = await run(resetStudentPassword, { profileId: student.profileId, studentId: student.id, mode });
    setBusy(false);
    if (res) {
      if (res.mode === 'pin_rotate') {
        onCodeRotated({
          title: 'Portal tasdiqlash kodi yangilandi',
          name: student.name,
          email: student.email,
          temporaryPassword: res.temporaryPassword,
        });
      }
      onClose();
    }
  };

  return (
    <Modal
      wide
      title="Talaba kirishi va parolini tiklash"
      subtitle={`${student.name} (${student.email || 'Email biriktirilmagan'})`}
      onClose={onClose}
      footer={<Button variant="secondary" onClick={onClose}>Yopish</Button>}
    >
      <div className="space-y-4 text-sm">
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <p className="font-bold">1. Portal xavfsizlik kodi / birinchi kirish taklifnomasini yangilash</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Google orqali kiradigan talabalar uchun yangi vaqtinchalik tasdiqlash kodi yaratiladi va oldingi portal PIN kodi bekor qilinadi. Google akkaunt parolining o‘zi o‘zgartirilmaydi.
          </p>
          <Button size="sm" variant="warning" icon={KeyRound} className="mt-3" disabled={busy} onClick={() => runRecovery('pin_rotate')}>
            Portal kodini yangilash
          </Button>
        </div>

        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <p className="font-bold">2. Firebase Email/Parol tiklash havolasini yuborish</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Faqat Firebase Email/Parol provayderi bilan ro‘yxatdan o‘tgan hisoblar uchun autentifikatsiya serveridan haqiqiy parol tiklash xati yuboradi.
          </p>
          <Button size="sm" variant="secondary" icon={Mail} className="mt-3" disabled={busy} onClick={() => runRecovery('firebase_reset')}>
            Parol tiklash xatini yuborish
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export default function Students({ openStudent }) {
  const { data, run, toast } = useApp();
  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [formTarget, setFormTarget] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [creds, setCreds] = useState(null);
  const [confirmToggle, setConfirmToggle] = useState(null);
  const [recoveryTarget, setRecoveryTarget] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const rows = useMemo(() => data.students.filter((s) =>
    matches(query, s.name, s.email, s.group, s.university)
    && (type === 'all' || s.type === type)
    && (stateFilter === 'all'
      || (stateFilter === 'pending_pw' && s.mustChangePassword)
      || (stateFilter === 'active' && s.isActive && !s.mustChangePassword)
      || (stateFilter === 'blocked' && !s.isActive))
  ), [data.students, query, type, stateFilter]);

  const paged = useMemo(() => paginate(rows, page, pageSize), [rows, page, pageSize]);

  const exportStudents = () => {
    const base = reportRows(data, rows).map((r, i) => ({
      ...r,
      'Hisob holati': rows[i]?.isActive ? 'Faol' : 'Bloklangan',
      'Email': rows[i]?.email || '—',
    }));
    downloadCsv(base, `unithesis-talabalar-${new Date().toISOString().slice(0, 10)}.csv`);
    toast(`Talabalar ro‘yxati eksport qilindi: ${base.length} ta yozuv.`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Talaba hisoblari"
        text="Administrator tomonidan talaba hisoblarini yaratish, tahrirlash, CSV import/eksport va kirish holatini boshqarish."
      >
        <Button variant="secondary" icon={Download} disabled={!rows.length} onClick={exportStudents}>
          CSV eksport
        </Button>
        <Button variant="secondary" icon={Upload} onClick={() => setImporting(true)}>
          CSV import
        </Button>
        <Button icon={Plus} onClick={() => setFormTarget({ mode: 'create' })}>
          Yangi talaba qo‘shish
        </Button>
      </PageHeader>

      <Card className="grid gap-3 p-4 sm:grid-cols-3">
        <SearchInput value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder="Ism, email, guruh yoki OTM" />
        <Select label="Daraja" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} options={[['all', 'Barcha darajalar'], ...Object.entries(DEGREE_TYPES)]} />
        <Select label="Hisob holati" value={stateFilter} onChange={(e) => { setStateFilter(e.target.value); setPage(1); }} options={[
          ['all', 'Barcha holatlar'],
          ['active', 'Faol'],
          ['pending_pw', 'Kod yangilash kutilmoqda'],
          ['blocked', 'Bloklangan'],
        ]} />
      </Card>

      {!rows.length ? (
        <Card>
          <EmptyState
            icon={UserCheck}
            title="Talabalar topilmadi"
            text="Yangi talaba hisobini qo‘shing yoki filtrlarni tozalang."
            action={<Button onClick={() => setFormTarget({ mode: 'create' })}>Yangi talaba qo‘shish</Button>}
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  {['Talaba', 'Email', 'Daraja va guruh', 'Ish holati', 'Kirish xavfsizligi', 'Amallar'].map((h) => (
                    <th key={h} className="px-4 py-3 font-bold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paged.items.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => openStudent(s.id)} className="flex items-center gap-3 text-left">
                        <Avatar name={s.name} />
                        <span>
                          <span className="block font-bold">{shortName(s.name)}</span>
                          <span className="text-xs text-slate-500">{s.university}</span>
                        </span>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{s.email || '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Badge>{DEGREE_TYPES[s.type]}</Badge>
                        <span className="text-xs font-semibold text-slate-500">{s.group}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge map={STUDENT_STATUS} value={studentStatus(s)} />
                    </td>
                    <td className="px-4 py-3">
                      {!s.isActive ? (
                        <Badge tone="red">Bloklangan</Badge>
                      ) : !s.profileId ? (
                        <Badge tone="indigo">1-kirish kutilmoqda</Badge>
                      ) : s.mustChangePassword ? (
                        <Badge tone="amber">Kod o‘rnatish kutilmoqda</Badge>
                      ) : (
                        <Badge tone="emerald">Faol</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setFormTarget({ mode: 'edit', student: s })}>
                          Tahrirlash
                        </Button>
                        <Button size="sm" variant="secondary" icon={KeyRound} onClick={() => setRecoveryTarget(s)}>
                          Kirishni tiklash
                        </Button>
                        <Button size="sm" variant="ghost" icon={s.isActive ? Lock : Unlock} onClick={() => setConfirmToggle(s)}>
                          {s.isActive ? 'Bloklash' : 'Faollashtirish'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Trash2}
                          disabled={Boolean(s.topicId)}
                          title={s.topicId ? 'Avval mavzu biriktirishni bekor qiling' : 'Talaba hisobini o‘chirish'}
                          onClick={() => setConfirmDelete(s)}
                        >
                          O‘chirish
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={paged.page}
            pageSize={paged.pageSize}
            total={paged.total}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[15, 30, 50]}
          />
        </Card>
      )}

      {formTarget && (
        <StudentFormModal
          student={formTarget.student}
          onClose={() => setFormTarget(null)}
          onCreated={setCreds}
        />
      )}
      {importing && <BulkImportModal onClose={() => setImporting(false)} onResult={setImportResult} />}
      {recoveryTarget && (
        <RecoveryModal
          student={recoveryTarget}
          onClose={() => setRecoveryTarget(null)}
          onCodeRotated={setCreds}
        />
      )}

      {confirmToggle && (
        <ConfirmDialog
          title={confirmToggle.isActive ? 'Talaba hisobini bloklaysizmi?' : 'Talaba hisobini faollashtirasizmi?'}
          text={confirmToggle.isActive
            ? `${confirmToggle.name} talaba portaliga kira olmaydi va barcha yozuv ruxsatlari server qoidalari orqali cheklanadi.`
            : `${confirmToggle.name} hisobi va barcha talaba portal ruxsatlari qayta faollashtiriladi.`}
          confirmText={confirmToggle.isActive ? 'Bloklash' : 'Faollashtirish'}
          variant={confirmToggle.isActive ? 'danger' : 'success'}
          onConfirm={() => run(toggleStudentActive, { studentId: confirmToggle.id, profileId: confirmToggle.profileId, isActive: !confirmToggle.isActive })}
          onClose={() => setConfirmToggle(null)}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Talaba hisobini o‘chirasizmi?"
          text={`${confirmDelete.name} hisobi, taklifnomasi va kutilayotgan arizalari o‘chiriladi.`}
          confirmText="O‘chirish"
          onConfirm={() => run(deleteStudentAccount, { studentId: confirmDelete.id })}
          onClose={() => setConfirmDelete(null)}
        />
      )}

      {importResult && (
        <Modal
          wide
          title="Ommaviy import natijasi"
          onClose={() => setImportResult(null)}
          footer={(
            <>
              {importResult.credentials?.length > 0 && (
                <Button
                  variant="secondary"
                  icon={Download}
                  onClick={() => downloadCsv(
                    importResult.credentials.map((c) => ({
                      'Talaba': c.name,
                      'Email': c.email,
                      'Guruh': c.group,
                      'Vaqtinchalik kod': c.temporaryPassword,
                    })),
                    `import-kirish-kodlari-${new Date().toISOString().slice(0, 10)}.csv`,
                  )}
                >
                  Kirish kodlarini CSV yuklab olish
                </Button>
              )}
              <Button onClick={() => setImportResult(null)}>Yopish</Button>
            </>
          )}
        >
          <div className="space-y-3 text-sm">
            <p className="font-semibold text-emerald-700 dark:text-emerald-400">
              Yaratilgan hisoblar: {importResult.credentials?.length || 0} ta
            </p>
            {importResult.skipped?.length > 0 && (
              <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <p className="font-bold">O‘tkazib yuborilgan qatorlar ({importResult.skipped.length}):</p>
                <ul className="mt-1 list-disc pl-4">
                  {importResult.skipped.slice(0, 10).map((s, idx) => (
                    <li key={`${s.email}-${idx}`}>{s.email} — {s.reason}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Modal>
      )}

      {creds && (
        <Modal title={creds.title} onClose={() => setCreds(null)} footer={<Button onClick={() => setCreds(null)}>Yopish</Button>}>
          <div className="space-y-3 text-sm">
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <ShieldAlert size={18} className="mt-0.5 shrink-0" />
              <p>Vaqtinchalik tasdiqlash kodi faqat bir marta ko‘rsatiladi. Uni talabaga xavfsiz tarzda yetkazing.</p>
            </div>
            <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
              <p><b>Talaba:</b> {creds.name}</p>
              <p><b>Email (login):</b> {creds.email}</p>
              <p><b>Vaqtinchalik kirish kodi:</b> <code className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{creds.temporaryPassword}</code></p>
            </div>
            <Button variant="secondary" icon={Copy} onClick={() => {
              navigator.clipboard.writeText(`Portal: Talabalar portali\nLogin: ${creds.email}\nVaqtinchalik kirish kodi: ${creds.temporaryPassword}`);
              toast('Kirish ma’lumotlari nusxalandi.', 'info');
            }}>
              Ma’lumotlarni nusxalash
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
