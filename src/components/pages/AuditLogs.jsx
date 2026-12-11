import React, { useMemo, useState } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { downloadCsv, formatDateTime, matches, paginate } from '../../utils/helpers.js';
import { Badge, Button, Card, EmptyState, PageHeader, Pagination, SearchInput, Select } from '../ui/index.jsx';

const ENTITY_LABELS = {
  student: 'Talabalar',
  supervisor: 'Ilmiy rahbarlar',
  teacher: 'O‘qituvchilar',
  group: 'Guruhlar',
  attendance: 'Davomat',
  topic: 'Mavzular',
  application: 'Arizalar',
  document: 'Hujjatlar',
  assignment: 'Taqsimot va tarix',
  user: 'Foydalanuvchilar',
  admin: 'Administratorlar',
  settings: 'Sozlamalar',
  system: 'Tizim',
};

const ROLE_LABELS = {
  super_admin: { label: 'Super Admin', tone: 'indigo' },
  admin: { label: 'Admin', tone: 'indigo' },
  supervisor: { label: 'Rahbar', tone: 'amber' },
  student: { label: 'Talaba', tone: 'emerald' },
};

export default function AuditLogs() {
  const { data, toast } = useApp();
  const [query, setQuery] = useState('');
  const [entityType, setEntityType] = useState('all');
  const [actorRole, setActorRole] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const filtered = useMemo(() => data.auditLogs.filter((l) =>
    matches(query, l.action, l.summary, l.actorName, l.entityId)
    && (entityType === 'all' || l.entityType === entityType)
    && (actorRole === 'all' || l.actorRole === actorRole)
  ), [data.auditLogs, query, entityType, actorRole]);

  const paged = useMemo(() => paginate(filtered, page, pageSize), [filtered, page, pageSize]);

  const exportLogs = () => {
    const rows = filtered.map((l, idx) => ({
      '№': idx + 1,
      'Vaqt': formatDateTime(l.at),
      'Amal': l.action,
      'Bo‘lim': ENTITY_LABELS[l.entityType] || l.entityType,
      'Obyekt ID': l.entityId,
      'Bajaruvchi': l.actorName,
      'Rol': ROLE_LABELS[l.actorRole]?.label || l.actorRole,
      'Tavsif': l.summary,
    }));
    downloadCsv(rows, `unithesis-audit-${new Date().toISOString().slice(0, 10)}.csv`);
    toast(`Audit jurnali eksport qilindi: ${rows.length} ta yozuv.`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit jurnali"
        text="Tizimdagi barcha muhim o‘zgarishlarning o‘zgartirib bo‘lmaydigan (immutable) xavfsizlik jurnali."
      >
        <Button icon={Download} disabled={!filtered.length} onClick={exportLogs}>
          CSV eksport
        </Button>
      </PageHeader>

      <Card className="grid gap-3 p-4 sm:grid-cols-3">
        <SearchInput value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder="Amal, ijrochi yoki tavsif bo‘yicha…" />
        <Select
          label="Bo‘lim"
          value={entityType}
          onChange={(e) => { setEntityType(e.target.value); setPage(1); }}
          options={[['all', 'Barcha bo‘limlar'], ...Object.entries(ENTITY_LABELS)]}
        />
        <Select
          label="Rol"
          value={actorRole}
          onChange={(e) => { setActorRole(e.target.value); setPage(1); }}
          options={[
            ['all', 'Barcha rollar'],
            ['super_admin', 'Super Admin'],
            ['admin', 'Admin'],
            ['supervisor', 'Ilmiy rahbar'],
            ['student', 'Talaba'],
          ]}
        />
      </Card>

      {!filtered.length ? (
        <Card>
          <EmptyState icon={ShieldCheck} title="Audit yozuvlari topilmadi" text="Amallar bajarilganda barcha o‘zgarishlar shu yerda qayd etiladi." />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  {['Sana va vaqt', 'Bo‘lim / Amal', 'Tavsif', 'Ijrochi', 'Obyekt ID'].map((h) => (
                    <th key={h} className="px-4 py-3 font-bold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paged.items.map((l) => {
                  const r = ROLE_LABELS[l.actorRole] || { label: l.actorRole, tone: 'slate' };
                  return (
                    <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDateTime(l.at)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <span className="font-bold">{ENTITY_LABELS[l.entityType] || l.entityType}</span>
                          <code className="text-[11px] text-slate-500">{l.action}</code>
                        </div>
                      </td>
                      <td className="max-w-md px-4 py-3 text-slate-700 dark:text-slate-200">{l.summary}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{l.actorName}</p>
                        <Badge tone={r.tone}>{r.label}</Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{l.entityId}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={paged.page}
            pageSize={paged.pageSize}
            total={paged.total}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[20, 40, 80]}
          />
        </Card>
      )}
    </div>
  );
}
