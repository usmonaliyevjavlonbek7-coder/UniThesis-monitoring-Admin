import React, { useMemo, useState } from 'react';
import { Copy, LayoutGrid, Mail, Pencil, Plus, Settings2, Table2 } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { createSupervisorAccount, setQuota, updateSupervisorProfile } from '../../store/actions.js';
import { average, matches, paginate, shortName, supervisorLoad } from '../../utils/helpers.js';
import { Avatar, Badge, Button, Capacity, Card, EmptyState, Field, Input, PageHeader, Pagination, ProgressBar, SearchInput, Select, Tabs } from '../ui/index.jsx';
import { Modal } from '../ui/Overlay.jsx';

function SupervisorModal({ sv, onClose, openStudent, onEdit }) {
  const { data, isAdmin, role, supervisor, run } = useApp();
  const [quota, setValue] = useState(sv.quota);
  const [busy, setBusy] = useState(false);
  const students = data.students.filter((s) => s.supervisorId === sv.id);
  const canSee = isAdmin || (role === 'supervisor' && sv.id === supervisor?.id);
  const free = data.topics.filter((t) => t.supervisorId === sv.id && t.status === 'free');
  const assignedTopics = data.topics.filter((t) => t.supervisorId === sv.id && t.status === 'approved');
  return (
    <Modal
      wide
      title={sv.name}
      subtitle={`${sv.degree} · ${sv.title} · ${sv.university}, ${sv.department}`}
      onClose={onClose}
      footer={isAdmin ? (
        <Button variant="secondary" icon={Pencil} onClick={() => { onClose(); onEdit(sv); }}>
          Profilni tahrirlash
        </Button>
      ) : null}
    >
      <div className="space-y-4 text-sm">
        {sv.email && <p className="flex items-center gap-2"><Mail size={15} />{sv.email}</p>}
        <Capacity load={students.length} quota={sv.quota} />
        {isAdmin && (
          <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await run(setQuota, { supervisorId: sv.id, quota }); setBusy(false); }}>
            <div className="flex-1"><Field label="Talabalar kvotasi (1–15)"><Input type="number" min="1" max="15" value={quota} onChange={(e) => setValue(e.target.value)} /></Field></div>
            <Button type="submit" disabled={busy}>Saqlash</Button>
          </form>
        )}
        {canSee && (
          <div>
            <h3 className="mb-2 font-bold">Biriktirilgan talabalar ({students.length})</h3>
            {!students.length && <p className="text-slate-500">Hozircha talaba biriktirilmagan.</p>}
            {students.map((s) => (
              <button key={s.id} type="button" onClick={() => { onClose(); openStudent(s.id); }} className="flex w-full justify-between rounded-lg px-2 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
                <span>{s.name} ({s.group})</span><b>{s.progress}%</b>
              </button>
            ))}
          </div>
        )}
        <div>
          <h3 className="mb-2 font-bold">Tasdiqlangan mavzular ({assignedTopics.length})</h3>
          {!assignedTopics.length ? <p className="text-slate-500">Tasdiqlangan mavzu yo‘q.</p> : (
            <ul className="list-disc space-y-1 pl-5">{assignedTopics.map((t) => <li key={t.id}>{t.title}</li>)}</ul>
          )}
        </div>
        <div>
          <h3 className="mb-2 font-bold">Bo‘sh mavzular ({free.length})</h3>
          {!free.length ? <p className="text-slate-500">Bo‘sh mavzu yo‘q.</p> : (
            <ul className="list-disc space-y-1 pl-5">{free.map((t) => <li key={t.id}>{t.title}</li>)}</ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

function SupervisorFormModal({ supervisor, onClose, onCreated }) {
  const { run } = useApp();
  const isEdit = Boolean(supervisor);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    fullName: supervisor?.name || '',
    email: supervisor?.email || '',
    degree: supervisor?.degree || 'PhD',
    title: supervisor?.title || 'Dotsent',
    university: supervisor?.university || 'TATU',
    department: supervisor?.department || '',
    specialization: supervisor?.specialization || '',
    quota: supervisor?.quota || 5,
    tempPassword: '',
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    if (isEdit) {
      const ok = await run(updateSupervisorProfile, { supervisorId: supervisor.id, form });
      setBusy(false);
      if (ok) onClose();
      return;
    }
    const res = await run(createSupervisorAccount, form);
    setBusy(false);
    if (res) {
      onCreated({ name: form.fullName, email: form.email, temporaryPassword: res.temporaryPassword });
      onClose();
    }
  };

  return (
    <Modal
      wide
      title={isEdit ? 'Ilmiy rahbarni tahrirlash' : 'Yangi ilmiy rahbar qo‘shish'}
      subtitle={isEdit ? supervisor.email || supervisor.department : 'Rahbar hisobi vaqtinchalik parol bilan yaratiladi'}
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" form="sv-form" disabled={busy}>
            {busy ? 'Saqlanmoqda…' : isEdit ? 'O‘zgarishlarni saqlash' : 'Hisob yaratish'}
          </Button>
        </>
      )}
    >
      <form id="sv-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="F.I.Sh."><Input required value={form.fullName} onChange={set('fullName')} placeholder="Karimov Alisher Baxtiyorovich" /></Field>
        <Field label="Elektron pochta"><Input type="email" required disabled={isEdit} value={form.email} onChange={set('email')} placeholder="a.karimov@university.uz" /></Field>
        <Field label="Ilmiy daraja"><Select value={form.degree} onChange={set('degree')} options={[['PhD', 'PhD'], ['DSc', 'DSc'], ['Magistr', 'Magistr']]} /></Field>
        <Field label="Ilmiy unvon"><Select value={form.title} onChange={set('title')} options={[['Professor', 'Professor'], ['Dotsent', 'Dotsent'], ['Katta o‘qituvchi', 'Katta o‘qituvchi'], ['Assistent', 'Assistent']]} /></Field>
        <Field label="OTM"><Input required value={form.university} onChange={set('university')} placeholder="TATU" /></Field>
        <Field label="Kvota (1–15)"><Input type="number" min="1" max="15" required value={form.quota} onChange={set('quota')} /></Field>
        <div className="sm:col-span-2"><Field label="Kafedra"><Input required value={form.department} onChange={set('department')} placeholder="Dasturiy injiniring kafedrasi" /></Field></div>
        <div className="sm:col-span-2"><Field label="Mutaxassislik"><Input value={form.specialization} onChange={set('specialization')} placeholder="Veb tizimlar, mashinaviy o‘qitish" /></Field></div>
        {!isEdit && (
          <div className="sm:col-span-2"><Field label="Vaqtinchalik parol (ixtiyoriy)" hint="Bo‘sh qoldirilsa, xavfsiz tasodifiy parol avtomatik yaratiladi"><Input value={form.tempPassword} onChange={set('tempPassword')} placeholder="Avtomatik yaratish" /></Field></div>
        )}
      </form>
    </Modal>
  );
}

export default function Supervisors({ params, openStudent }) {
  const { data, isAdmin, toast } = useApp();
  const [query, setQuery] = useState(params.query || '');
  const [university, setUniversity] = useState('all');
  const [view, setView] = useState('cards');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [selected, setSelected] = useState(null);
  const [formTarget, setFormTarget] = useState(null);
  const [creds, setCreds] = useState(null);

  const rows = useMemo(() => data.supervisors
    .filter((s) => (university === 'all' || s.university === university) && matches(query, s.name, s.department, s.specialization, s.title, s.degree))
    .map((s) => {
      const students = data.students.filter((x) => x.supervisorId === s.id);
      return { ...s, load: supervisorLoad(data, s.id), avg: average(students.map((x) => x.progress)) };
    }), [data, university, query]);

  const paged = useMemo(() => paginate(rows, page, pageSize), [rows, page, pageSize]);

  const details = (s) => (
    <div className="flex flex-wrap gap-1.5">
      {isAdmin && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setFormTarget(s)}>Tahrirlash</Button>}
      <Button size="sm" variant="secondary" icon={Settings2} onClick={() => setSelected(s.id)}>Batafsil</Button>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Ilmiy rahbarlar yuklamasi" text="Rahbarlar ma’lumotnomasi, kvota bandligi va talabalarning o‘rtacha ko‘rsatkichi.">
        {isAdmin && <Button icon={Plus} onClick={() => setFormTarget({ mode: 'create' })}>Yangi rahbar qo‘shish</Button>}
        <Tabs value={view} onChange={setView} items={[
          ['cards', <span key="c" className="flex items-center gap-1.5"><LayoutGrid size={15} />Kartalar</span>],
          ['table', <span key="t" className="flex items-center gap-1.5"><Table2 size={15} />Jadval</span>],
        ]} />
      </PageHeader>
      <Card className="grid gap-3 p-4 sm:grid-cols-2">
        <SearchInput value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder="Ism, kafedra yoki mutaxassislik" />
        <Select label="OTM" value={university} onChange={(e) => { setUniversity(e.target.value); setPage(1); }} options={[['all', 'Barcha OTMlar'], ...[...new Set(data.supervisors.map((s) => s.university))].map((u) => [u, u])]} />
      </Card>
      {!rows.length ? <Card><EmptyState title="Rahbar topilmadi" action={<Button variant="secondary" onClick={() => { setQuery(''); setUniversity('all'); }}>Filtrlarni tozalash</Button>} /></Card>
        : view === 'cards' ? (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {paged.items.map((s) => (
                <Card key={s.id} className="flex flex-col gap-4 p-5 transition hover:shadow-md">
                  <div className="flex gap-3">
                    <Avatar name={s.name} size="lg" />
                    <div><h2 className="font-bold leading-snug">{s.name}</h2><div className="mt-1 flex flex-wrap gap-1.5"><Badge tone="indigo">{s.degree}</Badge><Badge>{s.title}</Badge><Badge>{s.university}</Badge></div></div>
                  </div>
                  <div className="text-sm"><p className="font-semibold">{s.department}</p><p className="text-slate-500">{s.specialization}</p></div>
                  <div className="mt-auto space-y-3">
                    <div><p className="mb-1 text-xs text-slate-500">Joriy yuklama</p><Capacity load={s.load} quota={s.quota} /></div>
                    <div><p className="mb-1 flex justify-between text-xs text-slate-500"><span>Talabalarning o‘rtacha ko‘rsatkichi</span><b>{s.load ? `${s.avg}%` : '—'}</b></p><ProgressBar value={s.avg} /></div>
                    <div className="flex justify-end">{details(s)}</div>
                  </div>
                </Card>
              ))}
            </div>
            <Card className="overflow-hidden">
              <Pagination
                page={paged.page}
                pageSize={paged.pageSize}
                total={paged.total}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                pageSizeOptions={[12, 24, 48]}
              />
            </Card>
          </div>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60"><tr>{['Ilmiy rahbar', 'Daraja va unvon', 'Kafedra', 'Yuklama', 'O‘rtacha', ''].map((h, i) => <th key={i} className="px-4 py-3">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paged.items.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-bold">{shortName(s.name)}</td>
                      <td className="px-4 py-3">{s.degree}, {s.title}</td>
                      <td className="px-4 py-3">{s.university}, {s.department}</td>
                      <td className="w-40 px-4 py-3"><Capacity load={s.load} quota={s.quota} /></td>
                      <td className="px-4 py-3 font-bold">{s.load ? `${s.avg}%` : '—'}</td>
                      <td className="px-4 py-3">{details(s)}</td>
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
              pageSizeOptions={[12, 24, 48]}
            />
          </Card>
        )}
      {selected && data.supervisors.find((s) => s.id === selected) && (
        <SupervisorModal
          sv={data.supervisors.find((s) => s.id === selected)}
          openStudent={openStudent}
          onEdit={(sv) => setFormTarget(sv)}
          onClose={() => setSelected(null)}
        />
      )}
      {formTarget && (
        <SupervisorFormModal
          supervisor={formTarget.mode === 'create' ? null : formTarget}
          onClose={() => setFormTarget(null)}
          onCreated={setCreds}
        />
      )}
      {creds && (
        <Modal title="Rahbar hisobi yaratildi" onClose={() => setCreds(null)} footer={<Button onClick={() => setCreds(null)}>Yopish</Button>}>
          <div className="space-y-3 text-sm">
            <p>Ushbu kirish ma’lumotlarini ilmiy rahbarga yetkazing. Birinchi kirishda parolni yangilash talab etiladi.</p>
            <div className="space-y-1 rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
              <p><b>F.I.Sh.:</b> {creds.name}</p>
              <p><b>Email:</b> {creds.email}</p>
              <p><b>Vaqtinchalik parol:</b> <code className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{creds.temporaryPassword}</code></p>
            </div>
            <Button variant="secondary" icon={Copy} onClick={() => { navigator.clipboard.writeText(`Email: ${creds.email}\nParol: ${creds.temporaryPassword}`); toast('Ma’lumotlar nusxalandi.', 'info'); }}>
              Nusxa olish
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
