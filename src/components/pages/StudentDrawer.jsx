import React, { useState } from 'react';
import { Check, FolderArchive, History } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { STAGES, DEGREE_TYPES, MIN_ORIGINALITY } from '../../constants/thesis.js';
import { currentStageIndex, formatDate, formatDateTime, isCompleted, STAGE_STATUS, STUDENT_STATUS, studentStatus } from '../../utils/helpers.js';
import { Badge, EmptyState, ProgressBar, StatusBadge, Tabs, cx, progressColor } from '../ui/index.jsx';
import { Drawer } from '../ui/Overlay.jsx';
import Documents from './Documents.jsx';
import ReviewPanel from './ReviewPanel.jsx';

function Timeline({ student }) {
  const current = isCompleted(student) ? -1 : currentStageIndex(student);
  return (
    <ol>
      {student.stages.map((s, i) => (
        <li key={s.key} className="relative flex gap-3 pb-5 last:pb-0">
          {i < STAGES.length - 1 && <span className={cx('absolute bottom-0 left-4 top-8 w-0.5', s.status === 'approved' ? 'bg-emerald-400' : 'bg-slate-200 dark:bg-slate-700')} />}
          <span className={cx('relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold', s.status === 'approved' ? 'bg-emerald-500 text-white' : i === current ? 'bg-indigo-600 text-white ring-4 ring-indigo-100 dark:ring-indigo-950' : 'bg-slate-100 text-slate-500 dark:bg-slate-800')}>
            {s.status === 'approved' ? <Check size={16} /> : i + 1}
          </span>
          <div className="flex flex-1 flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-semibold">{STAGES[i].title}</p>
              <p className="text-xs text-slate-500">{s.approvedAt ? `Tasdiqlangan sana: ${formatDate(s.approvedAt)}` : `Muddat: ${formatDate(s.deadline)}`}</p>
            </div>
            <StatusBadge map={STAGE_STATUS} value={s.status} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function StudentHistory({ student, assignmentHistory }) {
  const archivedDocs = student.archivedDocuments || [];
  const archivedComments = student.archivedComments || [];
  const items = assignmentHistory.filter((h) => h.studentId === student.id);

  if (!items.length && !archivedDocs.length && !archivedComments.length) {
    return (
      <EmptyState
        icon={History}
        title="Talaba tarixi bo‘sh"
        text="Mavzu biriktirish, bekor qilish va arxivlangan hujjat hamda izohlar shu yerda saqlanadi."
      />
    );
  }

  return (
    <div className="space-y-5 text-sm">
      {items.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="font-bold">Mavzu taqsimoti tarixi ({items.length})</h3>
          <ul className="space-y-2">
            {items.map((h) => (
              <li key={h.id} className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{h.topicTitle}</p>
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
              </li>
            ))}
          </ul>
        </div>
      )}

      {archivedDocs.length > 0 && (
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 font-bold"><FolderArchive size={16} /> Arxivlangan hujjatlar ({archivedDocs.length})</h3>
          <ul className="space-y-1.5">
            {archivedDocs.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-700">
                <span className="truncate font-semibold">{d.fileName}</span>
                <span className="shrink-0 text-slate-500">{formatDateTime(d.uploadedAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {archivedComments.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-bold">Arxivlangan rahbar izohlari ({archivedComments.length})</h3>
          <ul className="space-y-2">
            {archivedComments.map((c) => (
              <li key={c.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
                <p className="font-bold">{c.author} · <span className="font-normal text-slate-500">{formatDateTime(c.at)}</span></p>
                <p className="mt-1 text-sm">{c.text}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function StudentDrawer({ studentId, onClose }) {
  const { data, role, supervisor } = useApp();
  const [tab, setTab] = useState('stages');
  const student = data.students.find((s) => s.id === studentId);
  if (!student) return null;
  const topic = data.topics.find((t) => t.id === student.topicId);
  const sv = data.supervisors.find((s) => s.id === student.supervisorId);
  const canReview = role === 'admin' || role === 'super_admin' || (role === 'supervisor' && student.supervisorId === supervisor?.id);
  const min = MIN_ORIGINALITY[student.type];

  return (
    <Drawer title={student.name} subtitle={`${DEGREE_TYPES[student.type]} · ${student.university} · ${student.group}`} onClose={onClose}>
      <div className="space-y-5">
        <div className="space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
          <div className="flex flex-wrap gap-2">
            <StatusBadge map={STUDENT_STATUS} value={studentStatus(student)} />
            {!student.isActive && <Badge tone="red">Hisob bloklangan</Badge>}
            {student.originality !== null && <Badge tone={student.originality >= min ? 'emerald' : 'red'}>Originallik: {student.originality}%</Badge>}
          </div>
          <p className="font-bold">{topic?.title || 'Mavzu hali tanlanmagan'}</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">Ilmiy rahbar: {sv?.name || 'biriktirilmagan'}</p>
          <div className="flex items-center gap-3"><ProgressBar value={student.progress} color={progressColor(student.progress)} /><b className="text-sm tabular-nums">{student.progress}%</b></div>
        </div>
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            ['stages', 'Bosqichlar'],
            ['documents', `Hujjatlar (${student.documents.length})`],
            ['review', canReview ? 'Rahbar paneli' : `Rahbar xulosalari (${student.comments.length})`],
            ['history', 'Tarix'],
          ]}
        />
        {tab === 'stages' && <Timeline student={student} />}
        {tab === 'documents' && <Documents student={student} canManage={canReview} />}
        {tab === 'review' && <ReviewPanel student={student} canReview={canReview} />}
        {tab === 'history' && <StudentHistory student={student} assignmentHistory={data.assignmentHistory} />}
      </div>
    </Drawer>
  );
}
