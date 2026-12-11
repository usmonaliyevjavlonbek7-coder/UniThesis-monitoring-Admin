import React, { useMemo, useState } from 'react';
import { Columns3, Table2 } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { STAGES, DEGREE_TYPES } from '../../constants/thesis.js';
import { currentStageIndex, daysUntil, isCompleted, matches, paginate, shortName, STAGE_STATUS, STUDENT_STATUS, studentStatus } from '../../utils/helpers.js';
import { Avatar, Badge, Button, Card, EmptyState, PageHeader, Pagination, ProgressBar, SearchInput, Select, StatusBadge, Tabs, cx, progressColor } from '../ui/index.jsx';
import { deadlineBadge } from './Dashboard.jsx';

const DOT = { approved: 'bg-emerald-500', active: 'bg-indigo-500', review: 'bg-amber-400', revision: 'bg-orange-500', pending: 'bg-slate-200 dark:bg-slate-700' };

export const StageChecklist = ({ student }) => (
  <div className="flex gap-1">
    {student.stages.map((s, i) => {
      const label = `${STAGES[i].title}: ${STAGE_STATUS[s.status].label}`;
      return <span key={s.key} role="img" aria-label={label} title={label} className={cx('h-2.5 w-4 rounded-sm', DOT[s.status])} />;
    })}
  </div>
);

export default function Monitoring({ params, openStudent }) {
  const { data, role, visibleStudents } = useApp();
  const empty = { query: '', type: 'all', status: 'all', stage: 'all', supervisor: 'all' };
  const [filters, setFilters] = useState({ ...empty, type: params.type || 'all', status: params.status || 'all', stage: params.stage || 'all' });
  const [view, setView] = useState('table');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const set = (key) => (v) => {
    setFilters((f) => ({ ...f, [key]: v?.target ? v.target.value : v }));
    setPage(1);
  };

  const topicOf = React.useCallback(
    (s) => data.topics.find((t) => t.id === s.topicId)?.title || 'Mavzu hali tanlanmagan',
    [data.topics],
  );
  const supervisorOf = (s) => data.supervisors.find((x) => x.id === s.supervisorId);
  const stageKey = (s) => (isCompleted(s) ? 'done' : STAGES[currentStageIndex(s)].key);

  const list = useMemo(() => visibleStudents.filter((s) =>
    matches(filters.query, s.name, s.group, topicOf(s))
    && (filters.type === 'all' || s.type === filters.type)
    && (filters.status === 'all' || studentStatus(s) === filters.status)
    && (filters.stage === 'all' || stageKey(s) === filters.stage)
    && (filters.supervisor === 'all' || s.supervisorId === filters.supervisor)
  ), [visibleStudents, filters, topicOf]);

  const paged = useMemo(() => paginate(list, page, pageSize), [list, page, pageSize]);

  const columns = [...STAGES.map((s) => [s.key, s.title]), ['done', 'Yakunlangan']];
  const due = (s) => (isCompleted(s) ? <Badge tone="emerald">Yakunlangan</Badge> : deadlineBadge(daysUntil(s.stages[currentStageIndex(s)].deadline)));

  return (
    <div className="space-y-5">
      <PageHeader title={role === 'student' ? 'Mening ishim' : 'Bosqichma-bosqich monitoring'} text="Batafsil ma’lumot, hujjatlar va rahbar xulosasi uchun talaba ustiga bosing.">
        <Tabs value={view} onChange={setView} items={[
          ['table', <span key="t" className="flex items-center gap-1.5"><Table2 size={15} />Jadval</span>],
          ['kanban', <span key="k" className="flex items-center gap-1.5"><Columns3 size={15} />Bosqichlar doskasi</span>],
        ]} />
      </PageHeader>

      {role !== 'student' && (
        <Card className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
          <SearchInput value={filters.query} onChange={set('query')} placeholder="Talaba, guruh yoki mavzu" />
          <Select label="Daraja" value={filters.type} onChange={set('type')} options={[['all', 'Barcha darajalar'], ...Object.entries(DEGREE_TYPES)]} />
          <Select label="Holat" value={filters.status} onChange={set('status')} options={[['all', 'Barcha holatlar'], ...Object.entries(STUDENT_STATUS).map(([k, v]) => [k, v.label])]} />
          <Select label="Bosqich" value={filters.stage} onChange={set('stage')} options={[['all', 'Barcha bosqichlar'], ...columns]} />
          {(role === 'admin' || role === 'super_admin') && <Select label="Ilmiy rahbar" value={filters.supervisor} onChange={set('supervisor')} options={[['all', 'Barcha rahbarlar'], ...data.supervisors.map((s) => [s.id, shortName(s.name)])]} />}
        </Card>
      )}

      {!list.length ? (
        <Card><EmptyState title="Mos ish topilmadi" text="Filtrlarni o‘zgartirib ko‘ring." action={<Button variant="secondary" onClick={() => { setFilters(empty); setPage(1); }}>Filtrlarni tozalash</Button>} /></Card>
      ) : view === 'table' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>{['Talaba', 'Mavzu va rahbar', 'Daraja', 'Bajarilish', 'Bosqichlar', 'Holat', 'Muddat'].map((h) => <th key={h} className="px-4 py-3 font-bold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paged.items.map((s) => (
                  <tr key={s.id} onClick={() => openStudent(s.id)} className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-3">
                      <button type="button" className="flex items-center gap-3 text-left" onClick={(e) => { e.stopPropagation(); openStudent(s.id); }}>
                        <Avatar name={s.name} />
                        <span><span className="block whitespace-nowrap font-bold">{shortName(s.name)}</span><span className="text-xs text-slate-500">{s.university} · {s.group}</span></span>
                      </button>
                    </td>
                    <td className="max-w-xs px-4 py-3"><p className="line-clamp-2">{topicOf(s)}</p><p className="text-xs text-slate-500">{supervisorOf(s) ? shortName(supervisorOf(s).name) : 'Rahbar biriktirilmagan'}</p></td>
                    <td className="px-4 py-3"><Badge>{DEGREE_TYPES[s.type]}</Badge></td>
                    <td className="w-36 px-4 py-3"><p className="mb-1 text-xs font-bold tabular-nums">{s.progress}%</p><ProgressBar value={s.progress} color={progressColor(s.progress)} /></td>
                    <td className="px-4 py-3"><StageChecklist student={s} /><p className="mt-1 text-xs text-slate-500">{isCompleted(s) ? 'Yakunlangan' : STAGES[currentStageIndex(s)].title}</p></td>
                    <td className="px-4 py-3"><StatusBadge map={STUDENT_STATUS} value={studentStatus(s)} /></td>
                    <td className="px-4 py-3">{due(s)}</td>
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
      ) : (
        <div className="flex items-start gap-3 overflow-x-auto pb-3">
          {columns.map(([key, title]) => {
            const items = list.filter((s) => stageKey(s) === key);
            return (
              <section key={key} className="w-64 shrink-0 rounded-xl bg-slate-100 p-2 dark:bg-slate-900">
                <h2 className="flex justify-between px-2 py-1.5 text-sm font-bold"><span>{title}</span><span className="text-slate-400">{items.length}</span></h2>
                <div className="space-y-2">
                  {!items.length && <p className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-400 dark:border-slate-700">Bu bosqichda ish yo‘q</p>}
                  {items.map((s) => (
                    <button key={s.id} type="button" onClick={() => openStudent(s.id)} className="block w-full space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950">
                      <span className="block text-sm font-bold">{shortName(s.name)}</span>
                      <span className="line-clamp-3 text-xs text-slate-500">{topicOf(s)}</span>
                      <ProgressBar value={s.progress} color={progressColor(s.progress)} />
                      <span className="flex items-center justify-between text-xs"><b>{s.progress}%</b><StatusBadge map={STUDENT_STATUS} value={studentStatus(s)} /></span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
