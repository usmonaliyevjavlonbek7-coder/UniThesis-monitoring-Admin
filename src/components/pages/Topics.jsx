import React, { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Check, History, Lightbulb, Pencil, Plus, Send, Trash2, Unlink, UserPlus, X } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { CATEGORIES, DEGREE_TYPES } from '../../constants/thesis.js';
import {
  applyForTopic,
  archiveTopic,
  assignTopic,
  decideApplication,
  deleteTopic,
  restoreTopic,
  unassignTopic,
  withdrawApplication,
} from '../../store/actions.js';
import { formatDateTime, matches, paginate, shortName, supervisorLoad, TOPIC_STATUS } from '../../utils/helpers.js';
import { Badge, Button, Capacity, Card, EmptyState, Field, PageHeader, Pagination, SearchInput, Select, StatusBadge, Tabs, Textarea } from '../ui/index.jsx';
import { ConfirmDialog, Modal } from '../ui/Overlay.jsx';
import { ProposalModal, TopicFormModal } from './TopicModals.jsx';

const EMPTY = { query: '', type: 'all', category: 'all', status: 'all', supervisor: 'all' };

function ApplyModal({ topic, onClose }) {
  const { data, student, run } = useApp();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const sv = data.supervisors.find((s) => s.id === topic.supervisorId);
  return (
    <Modal title="Mavzuni tanlash" subtitle={`Ilmiy rahbar: ${sv?.name || '—'}`} onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
          <Button icon={Send} disabled={busy} onClick={async () => {
            setBusy(true);
            const ok = await run(applyForTopic, { studentId: student.id, topicId: topic.id, reason });
            setBusy(false);
            if (ok) onClose();
          }}>{busy ? 'Yuborilmoqda…' : 'Ariza yuborish'}</Button>
        </>
      )}>
      <div className="space-y-4">
        <p className="rounded-lg bg-slate-50 p-3 text-sm font-semibold dark:bg-slate-800">{topic.title}</p>
        <Field label="Ariza izohi (ixtiyoriy)"><Textarea rows={4} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Bu mavzuni nima uchun tanlayotganingizni qisqacha yozing." /></Field>
      </div>
    </Modal>
  );
}

function AssignModal({ topic, onClose }) {
  const { data, run } = useApp();
  const candidates = data.students.filter((s) => s.isActive && !s.topicId && s.type === topic.type && !data.applications.some((a) => a.studentId === s.id && a.status === 'pending'));
  const [studentId, setStudentId] = useState(candidates[0]?.id || '');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Mavzuni talabaga biriktirish" subtitle={topic.title} onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
          <Button disabled={!studentId || busy} onClick={async () => {
            setBusy(true);
            const ok = await run(assignTopic, { topicId: topic.id, studentId });
            setBusy(false);
            if (ok) onClose();
          }}>{busy ? 'Biriktirilmoqda…' : 'Biriktirish'}</Button>
        </>
      )}>
      {candidates.length
        ? <Field label="Talaba" hint="Ro‘yxatda darajasi mos, faol, mavzusi va kutilayotgan arizasi yo‘q talabalar ko‘rsatiladi."><Select value={studentId} onChange={(e) => setStudentId(e.target.value)} options={candidates.map((s) => [s.id, `${s.name} (${s.group})`])} /></Field>
        : <EmptyState title="Mos talaba topilmadi" text="Bu darajada faol, mavzusi va kutilayotgan arizasi yo‘q talaba qolmagan." />}
    </Modal>
  );
}

function UnassignModal({ topic, onClose }) {
  const { run } = useApp();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Biriktirishni bekor qilasizmi?"
      subtitle={topic.title}
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Orqaga</Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const ok = await run(unassignTopic, { id: topic.id, reason });
              setBusy(false);
              if (ok) onClose();
            }}
          >
            {busy ? 'Bekor qilinmoqda…' : 'Biriktirishni bekor qilish'}
          </Button>
        </>
      )}
    >
      <div className="space-y-3 text-sm">
        <p className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
          Talabaning barcha yuklangan hujjatlari, ilmiy rahbar izohlari va bosqich tarixi o‘chirilmaydi — arxiv va talaba tarixi bo‘limida to‘liq saqlanib qoladi. Mavzu esa yana bo‘sh holatga o‘tadi.
        </p>
        <Field label="Bekor qilish sababi (ixtiyoriy)">
          <Textarea rows={3} maxLength={450} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Masalan: talaba bilan kelishilgan holda mavzu almashtirildi." />
        </Field>
      </div>
    </Modal>
  );
}

function TopicHistoryModal({ topic, onClose }) {
  const { data } = useApp();
  const items = data.assignmentHistory.filter((h) => h.topicId === topic.id);
  return (
    <Modal wide title="Mavzu taqsimoti tarixi" subtitle={topic.title} onClose={onClose} footer={<Button onClick={onClose}>Yopish</Button>}>
      {!items.length ? (
        <EmptyState icon={History} title="Taqsimot tarixi yo‘q" text="Ushbu mavzu bo‘yicha biriktirish va bekor qilish yozuvlari shu yerda ko‘rinadi." />
      ) : (
        <ul className="space-y-3 text-sm">
          {items.map((h) => (
            <li key={h.id} className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">{h.studentName}</p>
                <Badge tone={h.status === 'active' ? 'emerald' : h.status === 'completed' ? 'indigo' : 'amber'}>
                  {h.status === 'active' ? 'Faol' : h.status === 'completed' ? 'Yakunlangan' : 'Bekor qilingan'}
                </Badge>
              </div>
              <p className="text-xs text-slate-500">Rahbar: {h.supervisorName}</p>
              <p className="mt-1 text-xs text-slate-500">
                Biriktirilgan: {formatDateTime(h.assignedAt)}
                {h.unassignedAt ? ` · Bekor qilingan: ${formatDateTime(h.unassignedAt)}` : ''}
              </p>
              {h.cancelReason && <p className="mt-1.5 rounded bg-slate-50 p-2 text-xs dark:bg-slate-800">{h.cancelReason}</p>}
              {(h.documentsCount > 0 || h.commentsCount > 0 || h.finalProgress !== null) && (
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                  Arxivlangan yozuvlar: {h.documentsCount} ta hujjat · {h.commentsCount} ta izoh
                  {h.finalProgress !== null ? ` · Bajarilish: ${h.finalProgress}%` : ''}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function Applications() {
  const { data, run } = useApp();
  const [busyId, setBusyId] = useState(null);
  const pending = data.applications.filter((a) => a.status === 'pending');
  if (!pending.length) return <Card><EmptyState title="Ko‘rib chiqiladigan ariza yo‘q" text="Talabalardan yangi ariza yoki mavzu taklifi kelganda shu yerda ko‘rinadi." /></Card>;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {pending.map((a) => {
        const student = data.students.find((s) => s.id === a.studentId);
        const topic = data.topics.find((t) => t.id === a.topicId);
        const supervisorId = topic?.supervisorId || a.proposal?.supervisorId;
        const sv = data.supervisors.find((s) => s.id === supervisorId);
        if (!student || !sv) return null;
        return (
          <Card key={a.id} className="flex flex-col gap-3 p-5">
            <div className="flex flex-wrap justify-between gap-2">
              <div>
                <p className="font-bold">{student.name}</p>
                <p className="text-xs text-slate-500">{DEGREE_TYPES[student.type]} · {student.group} · {formatDateTime(a.createdAt)}</p>
              </div>
              <Badge tone={a.kind === 'proposal' ? 'indigo' : 'amber'}>{a.kind === 'proposal' ? 'O‘z mavzusi' : 'Katalogdan ariza'}</Badge>
            </div>
            <p className="text-sm font-semibold">{topic?.title || a.proposal?.title}</p>
            {a.reason && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">{a.reason}</p>}
            <div><p className="mb-1 text-xs text-slate-500">Rahbar: {sv.name}</p><Capacity load={supervisorLoad(data, sv.id)} quota={sv.quota} /></div>
            <div className="mt-auto flex justify-end gap-2">
              <Button variant="secondary" icon={X} disabled={busyId === a.id} onClick={async () => { setBusyId(a.id); await run(decideApplication, { id: a.id, approve: false }); setBusyId(null); }}>Rad etish</Button>
              <Button variant="success" icon={Check} disabled={busyId === a.id} onClick={async () => { setBusyId(a.id); await run(decideApplication, { id: a.id, approve: true }); setBusyId(null); }}>Tasdiqlash</Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export default function Topics({ params, openStudent }) {
  const { data, isAdmin, role, student, supervisor, run } = useApp();
  const [tab, setTab] = useState(params.tab === 'applications' && isAdmin ? 'applications' : 'catalog');
  const [filters, setFilters] = useState({ ...EMPTY, query: params.query || '' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [modal, setModal] = useState(null);
  const set = (key) => (value) => {
    setFilters((f) => ({ ...f, [key]: value?.target ? value.target.value : value }));
    setPage(1);
  };
  const close = () => setModal(null);

  const myApp = student ? data.applications.find((a) => a.studentId === student.id && a.status === 'pending') : null;
  const lastApp = student ? data.applications.find((a) => a.studentId === student.id) : null;
  const canApply = Boolean(student && !student.topicId && !myApp);
  const pendingCount = data.applications.filter((a) => a.status === 'pending').length;

  const topics = useMemo(() => data.topics.filter((t) => {
    const sv = data.supervisors.find((s) => s.id === t.supervisorId);
    if (filters.status === 'all' && t.status === 'archived') return false;
    return matches(filters.query, t.title, t.category, sv?.name || '')
      && (filters.type === 'all' || t.type === filters.type)
      && (filters.category === 'all' || t.category === filters.category)
      && (filters.status === 'all' || t.status === filters.status)
      && (filters.supervisor === 'all' || t.supervisorId === filters.supervisor);
  }), [data.topics, data.supervisors, filters]);

  const paged = useMemo(() => paginate(topics, page, pageSize), [topics, page, pageSize]);

  return (
    <div className="space-y-5">
      <PageHeader title="Mavzular bazasi va taqsimot" text="Bitiruv malakaviy ishlari va magistrlik dissertatsiyalari mavzulari katalogi.">
        {isAdmin && <Button icon={Plus} disabled={!data.supervisors.length} onClick={() => setModal({ kind: 'form' })}>Yangi mavzu qo‘shish</Button>}
        {role === 'student' && <Button icon={Lightbulb} disabled={!canApply} title={canApply ? undefined : 'Sizda tasdiqlangan mavzu yoki kutilayotgan ariza bor'} onClick={() => setModal({ kind: 'proposal' })}>O‘z mavzusini taklif qilish</Button>}
      </PageHeader>

      {role === 'student' && student && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-l-4 !border-l-indigo-600 p-4">
          <div>
            <p className="font-bold">{student.topicId ? 'Sizga mavzu biriktirilgan' : myApp ? 'Arizangiz ko‘rib chiqilmoqda' : 'Hali mavzu tanlamagansiz'}</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {student.topicId ? data.topics.find((t) => t.id === student.topicId)?.title
                : myApp ? (myApp.proposal?.title || data.topics.find((t) => t.id === myApp.topicId)?.title)
                  : lastApp?.status === 'rejected' ? 'Oxirgi arizangiz rad etilgan. Boshqa mavzu tanlashingiz mumkin.' : `Siz uchun ${DEGREE_TYPES[student.type].toLowerCase()} darajasidagi bo‘sh mavzular ochiq.`}
            </p>
          </div>
          {student.topicId ? <Button variant="secondary" onClick={() => openStudent(student.id)}>Ishimni ochish</Button>
            : myApp ? <Button variant="secondary" onClick={() => setModal({ kind: 'withdraw', id: myApp.id })}>Arizani qaytarib olish</Button>
              : <Button variant="secondary" onClick={() => { setFilters({ ...EMPTY, status: 'free', type: student.type }); setPage(1); }}>Menga mos bo‘sh mavzular</Button>}
        </Card>
      )}

      {isAdmin && <Tabs value={tab} onChange={setTab} items={[['catalog', `Katalog (${data.topics.length})`], ['applications', `Arizalar (${pendingCount})`]]} />}

      {tab === 'applications' && isAdmin ? <Applications /> : (
        <>
          <Card className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
            <SearchInput value={filters.query} onChange={set('query')} placeholder="Mavzu bo‘yicha qidirish" />
            <Select label="Daraja" value={filters.type} onChange={set('type')} options={[['all', 'Barcha darajalar'], ...Object.entries(DEGREE_TYPES)]} />
            <Select label="Yo‘nalish" value={filters.category} onChange={set('category')} options={[['all', 'Barcha yo‘nalishlar'], ...CATEGORIES.map((c) => [c, c])]} />
            <Select label="Holat" value={filters.status} onChange={set('status')} options={[['all', 'Faol katalog'], ...Object.entries(TOPIC_STATUS).map(([k, v]) => [k, v.label])]} />
            <Select label="Ilmiy rahbar" value={filters.supervisor} onChange={set('supervisor')} options={[['all', 'Barcha rahbarlar'], ...data.supervisors.map((s) => [s.id, shortName(s.name)])]} />
          </Card>
          <p className="text-sm text-slate-500">Topildi: <b>{topics.length}</b> ta mavzu</p>
          {!topics.length && <Card><EmptyState title="Mos mavzu topilmadi" text="Qidiruv so‘zini yoki filtrlarni o‘zgartirib ko‘ring." action={<Button variant="secondary" onClick={() => { setFilters(EMPTY); setPage(1); }}>Filtrlarni tozalash</Button>} /></Card>}
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {paged.items.map((t) => {
              const sv = data.supervisors.find((s) => s.id === t.supervisorId);
              if (!sv) return null;
              const owner = data.students.find((s) => s.id === t.studentId);
              const reservedBy = data.students.find((s) => s.id === data.applications.find((a) => a.topicId === t.id && a.status === 'pending')?.studentId);
              const load = supervisorLoad(data, sv.id);
              const full = load >= sv.quota;
              return (
                <Card key={t.id} className="flex flex-col gap-3 p-5 transition hover:shadow-md">
                  <div className="flex flex-wrap gap-2">
                    <StatusBadge map={TOPIC_STATUS} value={t.status} />
                    <Badge>{DEGREE_TYPES[t.type]}</Badge>
                    <Badge tone="indigo">{t.category}</Badge>
                  </div>
                  <h2 className="font-bold leading-snug">{t.title}</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">{t.description}</p>
                  <div className="mt-auto space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <p className="text-sm font-semibold">{shortName(sv.name)} <span className="font-normal text-slate-500">· {sv.title}, {sv.university}</span></p>
                    <Capacity load={load} quota={sv.quota} />
                    {role !== 'student' && (owner || reservedBy) && <p className="text-xs text-slate-500">{owner ? `Biriktirilgan: ${owner.name}` : `Ariza bergan: ${reservedBy.name}`}</p>}
                  </div>
                  {isAdmin && (
                    <div className="flex flex-wrap gap-2">
                      {t.status === 'free' && <Button size="sm" icon={UserPlus} disabled={full} title={full ? 'Rahbar kvotasi to‘lgan' : undefined} onClick={() => setModal({ kind: 'assign', topic: t })}>Biriktirish</Button>}
                      {t.status === 'reserved' && <Button size="sm" onClick={() => setTab('applications')}>Arizani ko‘rish</Button>}
                      {t.status === 'approved' && <Button size="sm" variant="secondary" icon={Unlink} onClick={() => setModal({ kind: 'unassign', topic: t })}>Bekor qilish</Button>}
                      {t.status === 'archived' && <Button size="sm" variant="success" icon={ArchiveRestore} onClick={() => run(restoreTopic, { id: t.id })}>Tiklash</Button>}
                      {t.status !== 'archived' && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setModal({ kind: 'form', topic: t })}>Tahrirlash</Button>}
                      {t.status === 'free' && <Button size="sm" variant="ghost" icon={Archive} onClick={() => run(archiveTopic, { id: t.id })}>Arxivlash</Button>}
                      <Button size="sm" variant="ghost" icon={History} onClick={() => setModal({ kind: 'history', topic: t })}>Tarix</Button>
                      <Button size="sm" variant="ghost" icon={Trash2} disabled={t.status === 'approved'} title={t.status === 'approved' ? 'Avval biriktirishni bekor qiling' : undefined} onClick={() => setModal({ kind: 'delete', topic: t })}>O‘chirish</Button>
                    </div>
                  )}
                  {role === 'supervisor' && owner?.supervisorId === supervisor?.id && <Button size="sm" variant="secondary" onClick={() => openStudent(owner.id)}>Ishni ko‘rish</Button>}
                  {role === 'student' && t.status === 'free' && (
                    <Button disabled={!canApply || full || t.type !== student.type} onClick={() => setModal({ kind: 'apply', topic: t })}>
                      {full ? 'Rahbar kvotasi to‘lgan' : t.type !== student.type ? 'Darajangizga mos emas' : 'Mavzuni tanlash / Ariza yuborish'}
                    </Button>
                  )}
                </Card>
              );
            })}
          </div>
          {topics.length > 0 && (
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
          )}
        </>
      )}

      {modal?.kind === 'form' && <TopicFormModal topic={modal.topic} onClose={close} />}
      {modal?.kind === 'proposal' && <ProposalModal onClose={close} />}
      {modal?.kind === 'apply' && <ApplyModal topic={modal.topic} onClose={close} />}
      {modal?.kind === 'assign' && <AssignModal topic={modal.topic} onClose={close} />}
      {modal?.kind === 'unassign' && <UnassignModal topic={modal.topic} onClose={close} />}
      {modal?.kind === 'history' && <TopicHistoryModal topic={modal.topic} onClose={close} />}
      {modal?.kind === 'delete' && <ConfirmDialog title="Mavzuni o‘chirasizmi?" text={`“${modal.topic.title}” bazadan o‘chiriladi. Unga yuborilgan ariza rad etiladi.`} confirmText="O‘chirish" onConfirm={() => run(deleteTopic, { id: modal.topic.id })} onClose={close} />}
      {modal?.kind === 'withdraw' && <ConfirmDialog title="Arizani qaytarib olasizmi?" text="Ariza bekor qilinadi va boshqa mavzu tanlashingiz mumkin bo‘ladi." confirmText="Qaytarib olish" onConfirm={() => run(withdrawApplication, { id: modal.id })} onClose={close} />}
    </div>
  );
}
