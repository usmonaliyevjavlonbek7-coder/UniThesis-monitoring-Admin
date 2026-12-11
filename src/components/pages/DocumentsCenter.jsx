import React, { useMemo, useRef, useState } from 'react';
import { CloudUpload, Download, Eye, FileText, FolderArchive, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { STAGES } from '../../constants/thesis.js';
import { deleteStudentDocument, getDocumentDownloadUrl, migrateDocumentToStorage, uploadStudentDocument } from '../../store/actions.js';
import { validateDocumentFile } from '../../lib/firebase.js';
import { formatDateTime, formatSize, matches, paginate, shortName } from '../../utils/helpers.js';
import { Badge, Button, Card, EmptyState, Field, PageHeader, Pagination, ProgressBar, SearchInput, Select, Textarea } from '../ui/index.jsx';
import { ConfirmDialog, Modal } from '../ui/Overlay.jsx';

export function DocumentPreviewModal({ docItem, url, onClose, onDownload }) {
  const isPdf = /\.pdf$/i.test(docItem?.fileName || '') || docItem?.mimeType === 'application/pdf';
  return (
    <Modal
      wide
      title={docItem.fileName}
      subtitle={`${formatSize(docItem.size)} · ${docItem.version}-versiya · ${formatDateTime(docItem.uploadedAt)}`}
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Yopish</Button>
          <Button icon={Download} onClick={() => onDownload(docItem)}>Yuklab olish</Button>
        </>
      )}
    >
      {isPdf ? (
        <div className="h-[65vh] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
          <iframe title={docItem.fileName} src={url} className="h-full w-full" />
        </div>
      ) : (
        <div className="space-y-3 rounded-xl bg-slate-50 p-5 text-sm dark:bg-slate-800">
          <p className="font-semibold">Word hujjatlari (.doc / .docx) brauzerda bevosita ko‘rsatilmaydi.</p>
          <p className="text-slate-600 dark:text-slate-300">
            Faylni kompyuteringizga yuklab olib Microsoft Word yoki LibreOffice orqali ochishingiz mumkin.
          </p>
        </div>
      )}
    </Modal>
  );
}

function UploadDocumentModal({ students, onClose }) {
  const { run, toast } = useApp();
  const eligible = students.filter((s) => s.isActive && s.topicId);
  const [studentId, setStudentId] = useState(eligible[0]?.id || '');
  const [stageKey, setStageKey] = useState(STAGES[0].key);
  const [note, setNote] = useState('');
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  const pick = (selected) => {
    if (!selected) return;
    const err = validateDocumentFile(selected);
    if (err) {
      toast(err, 'error');
      return;
    }
    setFile(selected);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!studentId || !file) return;
    setBusy(true);
    setProgress(0);
    const res = await run(uploadStudentDocument, {
      studentId,
      stageKey,
      file,
      note,
      onProgress: (p) => setProgress(p),
    });
    setBusy(false);
    if (res) onClose();
  };

  return (
    <Modal
      wide
      title="Yangi hujjat yuklash (Firebase Storage)"
      subtitle="Ruxsat etilgan formatlar: .pdf, .doc, .docx (maksimal 15 MB)"
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" form="doc-upload-form" icon={Upload} disabled={!studentId || !file || busy}>
            {busy ? `Yuklanmoqda (${progress}%)…` : 'Storage’ga yuklash'}
          </Button>
        </>
      )}
    >
      {!eligible.length ? (
        <EmptyState title="Faol mavzuli talaba yo‘q" text="Hujjat yuklash uchun talaba hisobi faol va unga mavzu biriktirilgan bo‘lishi kerak." />
      ) : (
        <form id="doc-upload-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Talaba">
              <Select value={studentId} onChange={(e) => setStudentId(e.target.value)} options={eligible.map((s) => [s.id, `${s.name} (${s.group})`])} />
            </Field>
            <Field label="Bosqich">
              <Select value={stageKey} onChange={(e) => setStageKey(e.target.value)} options={STAGES.map((st) => [st.key, st.title])} />
            </Field>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 p-6 text-center transition hover:border-indigo-400 dark:border-slate-700"
          >
            <CloudUpload size={26} className="text-indigo-600 dark:text-indigo-400" />
            <span className="break-all text-sm font-semibold">
              {file ? `${file.name} (${formatSize(file.size)})` : 'Faylni tanlash uchun bosing (.pdf, .doc, .docx)'}
            </span>
            <span className="text-xs text-slate-500">Maksimal hajm: 15 MB</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.doc,.docx"
            className="hidden"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }}
          />

          {busy && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-semibold">
                <span>Yuklash jarayoni</span>
                <span>{progress}%</span>
              </div>
              <ProgressBar value={progress} />
            </div>
          )}

          <Field label="Izoh (ixtiyoriy)">
            <Textarea rows={2} maxLength={500} disabled={busy} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Hujjat bo‘yicha qisqacha izoh…" />
          </Field>
        </form>
      )}
    </Modal>
  );
}

export default function DocumentsCenter({ openStudent }) {
  const { data, role, visibleStudents, run, toast } = useApp();
  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [archiveFilter, setArchiveFilter] = useState('active');
  const [storageFilter, setStorageFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [uploading, setUploading] = useState(false);
  const [previewState, setPreviewState] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const visibleIds = useMemo(() => new Set(visibleStudents.map((s) => s.id)), [visibleStudents]);
  const studentMap = useMemo(() => new Map(data.students.map((s) => [s.id, s])), [data.students]);

  const filtered = useMemo(() => data.documents.filter((d) => {
    if (role === 'supervisor' && !visibleIds.has(d.studentId)) return false;
    const st = studentMap.get(d.studentId);
    const stageTitle = STAGES.find((s) => s.key === d.stageKey)?.title || d.stageKey;
    return matches(query, d.fileName, d.note, st?.name || '', st?.group || '', stageTitle)
      && (stageFilter === 'all' || d.stageKey === stageFilter)
      && (archiveFilter === 'all' || (archiveFilter === 'archived' ? d.isArchived : !d.isArchived))
      && (storageFilter === 'all' || d.storageMode === storageFilter);
  }), [data.documents, role, visibleIds, studentMap, query, stageFilter, archiveFilter, storageFilter]);

  const paged = useMemo(() => paginate(filtered, page, pageSize), [filtered, page, pageSize]);

  const storageCount = data.documents.filter((d) => d.storageMode === 'storage').length;
  const legacyCount = data.documents.filter((d) => d.storageMode !== 'storage').length;
  const archivedCount = data.documents.filter((d) => d.isArchived).length;

  const closePreview = () => {
    if (previewState?.revoke && previewState?.url) {
      URL.revokeObjectURL(previewState.url);
    }
    setPreviewState(null);
  };

  const handleDownload = async (docItem) => {
    setBusyId(docItem.id);
    const res = await getDocumentDownloadUrl(docItem);
    setBusyId(null);
    if (res.error) {
      toast(res.error, 'error');
      return;
    }
    const link = document.createElement('a');
    link.href = res.url;
    link.download = docItem.fileName;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (res.revoke) {
      setTimeout(() => URL.revokeObjectURL(res.url), 10000);
    }
  };

  const handlePreview = async (docItem) => {
    setBusyId(docItem.id);
    const res = await getDocumentDownloadUrl(docItem);
    setBusyId(null);
    if (res.error) {
      toast(res.error, 'error');
      return;
    }
    setPreviewState({ docItem, url: res.url, revoke: res.revoke });
  };

  const handleMigrate = async (docItem) => {
    setBusyId(docItem.id);
    await run(migrateDocumentToStorage, { docItem });
    setBusyId(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Hujjatlar markazi"
        text="Talabalarning barcha yuklangan hujjatlari, versiyalar tarixi, Firebase Storage ombori va arxiv yozuvlari."
      >
        <Button icon={PlusIconFallback} onClick={() => setUploading(true)}>
          Hujjat yuklash
        </Button>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500">Jami hujjatlar</p>
          <p className="text-2xl font-extrabold tabular-nums">{data.documents.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500">Firebase Storage</p>
          <p className="text-2xl font-extrabold tabular-nums text-indigo-600 dark:text-indigo-400">{storageCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500">Eski Firestore fayllar</p>
          <p className="text-2xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">{legacyCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500">Arxivdagi hujjatlar</p>
          <p className="text-2xl font-extrabold tabular-nums text-slate-600 dark:text-slate-300">{archivedCount}</p>
        </Card>
      </div>

      <Card className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
        <SearchInput value={query} onChange={(v) => { setQuery(v); setPage(1); }} placeholder="Fayl nomi, talaba yoki guruh…" />
        <Select label="Bosqich" value={stageFilter} onChange={(e) => { setStageFilter(e.target.value); setPage(1); }} options={[['all', 'Barcha bosqichlar'], ...STAGES.map((s) => [s.key, s.title])]} />
        <Select label="Arxiv holati" value={archiveFilter} onChange={(e) => { setArchiveFilter(e.target.value); setPage(1); }} options={[['active', 'Faol hujjatlar'], ['archived', 'Arxivlangan hujjatlar'], ['all', 'Barchasi']]} />
        <Select label="Saqlash turi" value={storageFilter} onChange={(e) => { setStorageFilter(e.target.value); setPage(1); }} options={[['all', 'Barcha saqlash turlari'], ['storage', 'Firebase Storage'], ['firestore', 'Eski inline Firestore']]} />
      </Card>

      {!filtered.length ? (
        <Card>
          <EmptyState icon={FileText} title="Hujjatlar topilmadi" text="Tanlangan filtrlarga mos hujjat mavjud emas." />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  {['Fayl nomi', 'Talaba', 'Bosqich va versiya', 'Saqlash turi', 'Yuklangan sana', 'Amallar'].map((h) => (
                    <th key={h} className="px-4 py-3 font-bold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paged.items.map((d) => {
                  const st = studentMap.get(d.studentId);
                  const stageTitle = STAGES.find((s) => s.key === d.stageKey)?.title || d.stageKey;
                  const isBusy = busyId === d.id;
                  return (
                    <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="max-w-xs px-4 py-3">
                        <p className="break-all font-bold">{d.fileName}</p>
                        <p className="text-xs text-slate-500">{formatSize(d.size)}{d.note ? ` · ${d.note}` : ''}</p>
                      </td>
                      <td className="px-4 py-3">
                        {st ? (
                          <button type="button" onClick={() => openStudent(st.id)} className="text-left hover:underline">
                            <span className="block font-semibold">{shortName(st.name)}</span>
                            <span className="text-xs text-slate-500">{st.group}</span>
                          </button>
                        ) : <span className="text-xs text-slate-400">Talaba o‘chirilgan</span>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="indigo">{d.version}-v</Badge>
                          <span className="text-xs">{stageTitle}</span>
                          {d.isArchived && <Badge tone="slate"><FolderArchive size={11} className="mr-1" />Arxiv</Badge>}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={d.storageMode === 'storage' ? 'emerald' : 'amber'}>
                          {d.storageMode === 'storage' ? 'Storage' : 'Legacy Firestore'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(d.uploadedAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <Button size="sm" variant="secondary" icon={Eye} disabled={isBusy} onClick={() => handlePreview(d)}>
                            Ko‘rish
                          </Button>
                          <Button size="sm" variant="secondary" icon={Download} disabled={isBusy} onClick={() => handleDownload(d)}>
                            Yuklab olish
                          </Button>
                          {(role === 'admin' || role === 'super_admin') && d.storageMode === 'firestore' && (
                            <Button size="sm" variant="ghost" icon={RefreshCw} disabled={isBusy} title="Firebase Storage’ga ko‘chirish" onClick={() => handleMigrate(d)}>
                              Storage’ga ko‘chirish
                            </Button>
                          )}
                          {(role === 'admin' || role === 'super_admin') && (
                            <Button size="sm" variant="ghost" icon={Trash2} disabled={isBusy} onClick={() => setConfirmDelete(d)}>
                              O‘chirish
                            </Button>
                          )}
                        </div>
                      </td>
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
            pageSizeOptions={[15, 30, 50]}
          />
        </Card>
      )}

      {uploading && <UploadDocumentModal students={visibleStudents} onClose={() => setUploading(false)} />}
      {previewState && (
        <DocumentPreviewModal
          docItem={previewState.docItem}
          url={previewState.url}
          onClose={closePreview}
          onDownload={handleDownload}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Hujjatni o‘chirasizmi?"
          text={`“${confirmDelete.fileName}” fayli va uning metadata yozuvi tizimdan butunlay o‘chiriladi.`}
          confirmText="O‘chirish"
          onConfirm={() => run(deleteStudentDocument, { docItem: confirmDelete })}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}

function PlusIconFallback(props) {
  return <Upload {...props} />;
}
