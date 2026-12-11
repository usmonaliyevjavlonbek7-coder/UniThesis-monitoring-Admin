import React, { useMemo, useState } from 'react';
import { Check, ClipboardList, X } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { decideApplication } from '../../store/actions.js';
import { formatDate, matches, paginate, shortName } from '../../utils/helpers.js';
import { Badge, Button, Card, EmptyState, PageHeader, Pagination, SearchInput, Select, Tabs } from '../ui/index.jsx';

const STATUS_BADGE = {
  pending: ['Kutilmoqda', 'amber'],
  approved: ['Tasdiqlangan', 'emerald'],
  rejected: ['Rad etilgan', 'red'],
  withdrawn: ['Bekor qilingan', 'slate'],
};

export default function Applications({ openStudent }) {
  const { data, isAdmin, role, supervisor, run } = useApp();
  const [statusFilter, setStatusFilter] = useState('pending');
  const [kindFilter, setKindFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [busyId, setBusyId] = useState('');

  const scoped = useMemo(() => {
    const base = isAdmin
      ? data.applications
      : role === 'supervisor' && supervisor
        ? data.applications.filter((a) => a.supervisorId === supervisor.id)
        : [];
    return base.filter((a) => {
      const student = data.students.find((s) => s.id === a.studentId);
      const topic = a.topicId ? data.topics.find((t) => t.id === a.topicId) : null;
      const sv = data.supervisors.find((s) => s.id === a.supervisorId);
      const title = topic?.title || a.proposal?.title || '';
      return (statusFilter === 'all' || a.status === statusFilter)
        && (kindFilter === 'all' || a.kind === kindFilter)
        && matches(query, student?.name, student?.group, title, sv?.name, a.reason);
    });
  }, [data.applications, data.students, data.topics, data.supervisors, isAdmin, role, supervisor, statusFilter, kindFilter, query]);

  const counts = useMemo(() => ({
    all: data.applications.length,
    pending: data.applications.filter((a) => a.status === 'pending').length,
    approved: data.applications.filter((a) => a.status === 'approved').length,
    rejected: data.applications.filter((a) => a.status === 'rejected').length,
  }), [data.applications]);

  const paged = useMemo(() => paginate(scoped, page, pageSize), [scoped, page, pageSize]);

  const handleDecision = async (id, approve) => {
    setBusyId(id);
    try {
      await run(decideApplication, { id, approve });
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Talaba arizalari"
        text="Katalog mavzulariga tanlovlar va talabalar taklif etgan yangi BMI mavzulari."
      />

      <Tabs
        value={statusFilter}
        onChange={(v) => { setStatusFilter(v); setPage(1); }}
        items={[
          ['pending', `Kutilmoqda (${counts.pending})`],
          ['approved', `Tasdiqlangan (${counts.approved})`],
          ['rejected', `Rad etilgan (${counts.rejected})`],
          ['all', `Barchasi (${counts.all})`],
        ]}
      />

      <Card className="grid gap-3 p-4 sm:grid-cols-2">
        <SearchInput
          value={query}
          onChange={(v) => { setQuery(v); setPage(1); }}
          placeholder="Talaba, guruh, mavzu yoki rahbar bo‘yicha qidirish…"
        />
        <Select
          label="Ariza turi"
          value={kindFilter}
          onChange={(e) => { setKindFilter(e.target.value); setPage(1); }}
          options={[
            ['all', 'Barcha turlar'],
            ['catalog', 'Katalogdan tanlangan'],
            ['proposal', 'Talaba taklifi'],
          ]}
        />
      </Card>

      {!scoped.length ? (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title="Arizalar topilmadi"
            text="Tanlangan filtr bo‘yicha hozircha arizalar yo‘q."
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {paged.items.map((a) => {
            const student = data.students.find((s) => s.id === a.studentId);
            const topic = a.topicId ? data.topics.find((t) => t.id === a.topicId) : null;
            const sv = data.supervisors.find((s) => s.id === a.supervisorId);
            const title = topic?.title || a.proposal?.title || 'Taklif qilingan mavzu';
            const [badgeLabel, badgeTone] = STATUS_BADGE[a.status] || ['Noma’lum', 'slate'];
            const blocked = student?.isActive === false;

            return (
              <Card key={a.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={a.kind === 'proposal' ? 'amber' : 'indigo'}>
                      {a.kind === 'proposal' ? 'Talaba taklifi' : 'Katalogdan tanlov'}
                    </Badge>
                    <Badge tone={badgeTone}>{badgeLabel}</Badge>
                    {blocked && <Badge tone="red">Bloklangan talaba</Badge>}
                    <span className="text-xs text-slate-400">{formatDate(a.createdAt)}</span>
                  </div>
                  <p className="font-bold text-slate-900 dark:text-white">{title}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Talaba:{' '}
                    {student ? (
                      <button
                        type="button"
                        onClick={() => openStudent?.(student.id)}
                        className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        {student.name}
                      </button>
                    ) : (
                      <b>—</b>
                    )}{' '}
                    ({student?.group || '—'}) · Rahbar: <b>{shortName(sv?.name)}</b>
                  </p>
                  {a.reason && (
                    <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                      {a.reason}
                    </p>
                  )}
                </div>

                {isAdmin && a.status === 'pending' && (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={X}
                      disabled={busyId === a.id}
                      onClick={() => handleDecision(a.id, false)}
                    >
                      Rad etish
                    </Button>
                    <Button
                      size="sm"
                      icon={Check}
                      disabled={busyId === a.id || blocked}
                      onClick={() => handleDecision(a.id, true)}
                    >
                      Tasdiqlash
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}

          <Card className="overflow-hidden">
            <Pagination
              page={paged.page}
              pageSize={paged.pageSize}
              total={paged.total}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[12, 24, 50]}
            />
          </Card>
        </div>
      )}
    </div>
  );
}
