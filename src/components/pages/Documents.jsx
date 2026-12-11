import React, { useRef, useState } from 'react';
import { CloudUpload, Download, Eye, FileText, FolderArchive, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { STAGES } from '../../constants/thesis.js';
import { deleteStudentDocument, getDocumentDownloadUrl, migrateDocumentToStorage, uploadStudentDocument } from '../../store/actions.js';
import { validateDocumentFile } from '../../lib/firebase.js';
import { currentStageIndex, formatDateTime, formatSize } from '../../utils/helpers.js';
import { Badge, Button, EmptyState, Field, ProgressBar, Select, Textarea } from '../ui/index.jsx';
import { ConfirmDialog } from '../ui/Overlay.jsx';
import { DocumentPreviewModal } from './DocumentsCenter.jsx';

export default function Documents({ student, canManage = false }) {
  const { role, run, toast } = useApp();
  const [busyId, setBusyId] = useState(null);
  const [previewState, setPreviewState] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [showArchived, setShowArchived] = useState(false);

  const [stageKey, setStageKey] = useState(() => STAGES[currentStageIndex(student)].key);
  const [note, setNote] = useState('');
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef(null);

  const closePreview = () => {
    if (previewState?.revoke && previewState?.url) {
      URL.revokeObjectURL(previewState.url);
    }
    setPreviewState(null);
  };

  const download = async (docItem) => {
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

  const preview = async (docItem) => {
    setBusyId(docItem.id);
    const res = await getDocumentDownloadUrl(docItem);
    setBusyId(null);
    if (res.error) {
      toast(res.error, 'error');
      return;
    }
    setPreviewState({ docItem, url: res.url, revoke: res.revoke });
  };

  const migrate = async (docItem) => {
    setBusyId(docItem.id);
    await run(migrateDocumentToStorage, { docItem });
    setBusyId(null);
  };

  const pickFile = (selected) => {
    if (!selected) return;
    const err = validateDocumentFile(selected);
    if (err) {
      toast(err, 'error');
      return;
    }
    setFile(selected);
  };

  const submitUpload = async (e) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setProgress(0);
    const res = await run(uploadStudentDocument, {
      studentId: student.id,
      stageKey,
      file,
      note,
      onProgress: (p) => setProgress(p),
    });
    setUploading(false);
    if (res) {
      setFile(null);
      setNote('');
      setProgress(0);
    }
  };

  const activeDocs = student.documents || [];
  const archivedDocs = student.archivedDocuments || [];
  const displayed = showArchived ? [...activeDocs, ...archivedDocs] : activeDocs;

  return (
    <div className="space-y-4">
      {canManage && student.topicId && (
        <form onSubmit={submitUpload} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Hujjat yuklash (Firebase Storage)</h3>
            <span className="text-xs text-slate-500">.pdf, .doc, .docx (15 MB gacha)</span>
          </div>
          <Field label="Bosqich">
            <Select value={stageKey} onChange={(e) => setStageKey(e.target.value)} options={STAGES.map((s) => [s.key, s.title])} />
          </Field>
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-white px-4 py-4 text-xs font-semibold text-slate-700 transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <CloudUpload size={18} className="text-indigo-500" />
            <span className="break-all">{file ? `${file.name} (${formatSize(file.size)})` : 'Faylni tanlash uchun bosing'}</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.doc,.docx"
            className="hidden"
            onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          {uploading && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-semibold"><span>Yuklanmoqda…</span><span>{progress}%</span></div>
              <ProgressBar value={progress} />
            </div>
          )}
          <Field label="Izoh (ixtiyoriy)">
            <Textarea rows={2} maxLength={500} disabled={uploading} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Versiya bo‘yicha izoh…" />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" size="sm" icon={Upload} disabled={!file || uploading}>
              {uploading ? `Yuklanmoqda (${progress}%)…` : 'Yuklash'}
            </Button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Versiyalar tarixi ({displayed.length})</h3>
        {archivedDocs.length > 0 && (
          <Button size="sm" variant="ghost" icon={FolderArchive} onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? 'Faqat faollarni ko‘rsatish' : `Arxivdagi fayllarni ham ko‘rsatish (+${archivedDocs.length})`}
          </Button>
        )}
      </div>

      {!displayed.length && <EmptyState icon={FileText} title="Hujjat yuklanmagan" text="Talaba yuklagan hujjat versiyalari shu yerda ko‘rinadi." />}
      <ul className="space-y-2">
        {displayed.map((d) => {
          const isBusy = busyId === d.id;
          return (
            <li key={d.id} className="flex flex-wrap items-start gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <FileText size={20} className="mt-0.5 shrink-0 text-indigo-500" />
              <div className="min-w-0 flex-1">
                <p className="break-all text-sm font-bold">{d.fileName}</p>
                <p className="text-xs text-slate-500">
                  {STAGES.find((s) => s.key === d.stageKey)?.title || d.stageKey} · {formatSize(d.size)} · {formatDateTime(d.uploadedAt)}
                </p>
                {d.note && <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{d.note}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="indigo">{d.version}-versiya</Badge>
                <Badge tone={d.storageMode === 'storage' ? 'emerald' : 'amber'}>
                  {d.storageMode === 'storage' ? 'Storage' : 'Legacy'}
                </Badge>
                {d.isArchived && <Badge tone="slate">Arxiv</Badge>}
                <Button size="sm" variant="secondary" icon={Eye} disabled={isBusy} onClick={() => preview(d)}>
                  Ko‘rish
                </Button>
                <Button size="sm" variant="secondary" icon={Download} disabled={isBusy} onClick={() => download(d)}>
                  {isBusy ? '…' : 'Yuklab olish'}
                </Button>
                {(role === 'admin' || role === 'super_admin') && d.storageMode === 'firestore' && (
                  <Button size="sm" variant="ghost" icon={RefreshCw} disabled={isBusy} title="Storage’ga ko‘chirish" onClick={() => migrate(d)}>
                    Ko‘chirish
                  </Button>
                )}
                {(role === 'admin' || role === 'super_admin') && (
                  <Button size="sm" variant="ghost" icon={Trash2} disabled={isBusy} onClick={() => setConfirmDelete(d)} aria-label="Hujjatni o‘chirish" />
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {previewState && (
        <DocumentPreviewModal
          docItem={previewState.docItem}
          url={previewState.url}
          onClose={closePreview}
          onDownload={download}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Hujjatni o‘chirasizmi?"
          text={`“${confirmDelete.fileName}” fayli butunlay o‘chiriladi.`}
          confirmText="O‘chirish"
          onConfirm={() => run(deleteStudentDocument, { docItem: confirmDelete })}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}
