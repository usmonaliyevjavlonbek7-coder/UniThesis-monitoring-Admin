import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { DEGREE_TYPES } from '../../constants/thesis.js';
import { average, downloadCsv, formatDate, isCompleted, isOverdue, paginate, reportRows, STUDENT_STATUS, studentStatus } from '../../utils/helpers.js';
import { Button, Card, EmptyState, PageHeader, Pagination, Select } from '../ui/index.jsx';

export default function Reports() {
  const { visibleStudents, data, me, toast } = useApp();
  const [type, setType] = useState('all');
  const [status, setStatus] = useState('all');
  const [university, setUniversity] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const list = useMemo(() => visibleStudents.filter((s) =>
    (type === 'all' || s.type === type)
    && (status === 'all' || studentStatus(s) === status)
    && (university === 'all' || s.university === university)
  ), [visibleStudents, type, status, university]);

  const rows = useMemo(() => reportRows(data, list), [data, list]);
  const paged = useMemo(() => paginate(rows, page, pageSize), [rows, page, pageSize]);
  const columns = rows.length ? Object.keys(rows[0]) : [];
  const today = new Date().toISOString();

  const download = () => {
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    downloadCsv(rows, `unithesis-hisobot-${stamp}.csv`);
    toast(`CSV hisobot tayyorlandi: ${rows.length} ta qator.`);
  };
  const print = () => { toast('Chop etish oynasi ochilmoqda.', 'info'); setTimeout(() => window.print(), 150); };

  const summary = [['Ishlar soni', list.length], ['O‘rtacha bajarilish', `${average(list.map((s) => s.progress))}%`], ['Himoyaga tayyor', list.filter(isCompleted).length], ['Muddati o‘tgan', list.filter(isOverdue).length]];

  return (
    <div className="print-area space-y-5">
      <PageHeader title="Hisobotlar va eksport" text="Dekanat va kafedra uchun yig‘ma hisobot.">
        <Button variant="secondary" icon={Printer} disabled={!rows.length} onClick={print}>Chop etish</Button>
        <Button icon={Download} disabled={!rows.length} onClick={download}>CSV / Excel hisobotni yuklab olish</Button>
      </PageHeader>
      <div className="print-only hidden text-sm">
        <p>Sana: {formatDate(today)}. Tuzuvchi: {me.name}. Daraja: {type === 'all' ? 'barchasi' : DEGREE_TYPES[type]}. Holat: {status === 'all' ? 'barchasi' : STUDENT_STATUS[status].label}. OTM: {university === 'all' ? 'barchasi' : university}.</p>
      </div>
      <Card className="no-print grid gap-3 p-4 sm:grid-cols-3">
        <Select label="Ta’lim darajasi" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} options={[['all', 'Barcha darajalar'], ...Object.entries(DEGREE_TYPES)]} />
        <Select label="Holat" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={[['all', 'Barcha holatlar'], ...Object.entries(STUDENT_STATUS).map(([k, v]) => [k, v.label])]} />
        <Select label="OTM" value={university} onChange={(e) => { setUniversity(e.target.value); setPage(1); }} options={[['all', 'Barcha OTMlar'], ...[...new Set(visibleStudents.map((s) => s.university))].map((u) => [u, u])]} />
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summary.map(([label, value]) => <Card key={label} className="p-4"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="text-2xl font-extrabold">{value}</p></Card>)}
      </div>
      <Card className="overflow-hidden">
        {!rows.length ? <EmptyState title="Hisobot uchun ma’lumot yo‘q" text="Tanlangan filtrlarga mos ish topilmadi." /> : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1200px] text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/60"><tr>{columns.map((c) => <th key={c} className="border-b border-slate-200 px-3 py-2.5 dark:border-slate-700">{c}</th>)}</tr></thead>
                <tbody>
                  {paged.items.map((r) => <tr key={r['№']}>{columns.map((c) => <td key={c} className={`border-b border-slate-100 px-3 py-2 align-top dark:border-slate-800 ${c === 'Mavzu' ? 'min-w-[16rem]' : ''}`}>{r[c]}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
            <Pagination
              page={paged.page}
              pageSize={paged.pageSize}
              total={paged.total}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[20, 40, 100]}
            />
          </>
        )}
      </Card>
    </div>
  );
}
