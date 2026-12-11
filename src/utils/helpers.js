import { STAGES, DEGREE_TYPES } from '../constants/thesis.js';

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

export const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getDate()}-${MONTHS[d.getMonth()]}, ${d.getFullYear()}`;
};
export const formatDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${formatDate(iso)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export const formatSize = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export const daysUntil = (iso, now = new Date()) => {
  const a = new Date(iso); a.setHours(0, 0, 0, 0);
  const b = new Date(now); b.setHours(0, 0, 0, 0);
  return Math.round((a - b) / 86400000);
};

export const currentStageIndex = (student) => {
  const i = student.stages.findIndex((s) => s.status !== 'approved');
  return i === -1 ? STAGES.length - 1 : i;
};
export const isCompleted = (student) => student.stages.every((s) => s.status === 'approved');
export const isOverdue = (student) =>
  !isCompleted(student) && daysUntil(student.stages[currentStageIndex(student)].deadline) < 0;

export const STUDENT_STATUS = {
  noTopic: { label: 'Mavzu tanlanmagan', tone: 'slate' },
  active: { label: 'Jarayonda', tone: 'indigo' },
  review: { label: 'Tekshiruvda', tone: 'amber' },
  revision: { label: 'Qayta ishlashda', tone: 'orange' },
  overdue: { label: 'Muddati o‘tgan', tone: 'red' },
  done: { label: 'Himoyaga tayyor', tone: 'emerald' },
};
export const studentStatus = (student) => {
  if (isCompleted(student)) return 'done';
  if (isOverdue(student)) return 'overdue';
  if (!student.topicId) return 'noTopic';
  const s = student.stages[currentStageIndex(student)].status;
  return s === 'review' || s === 'revision' ? s : 'active';
};

export const STAGE_STATUS = {
  approved: { label: 'Tasdiqlangan', tone: 'emerald' },
  active: { label: 'Jarayonda', tone: 'indigo' },
  review: { label: 'Tekshiruvda', tone: 'amber' },
  revision: { label: 'Qayta ishlashda', tone: 'orange' },
  pending: { label: 'Kutilmoqda', tone: 'slate' },
};

export const TOPIC_STATUS = {
  free: { label: 'Bo‘sh', tone: 'emerald' },
  reserved: { label: 'Band qilingan', tone: 'amber' },
  approved: { label: 'Tasdiqlangan', tone: 'indigo' },
  archived: { label: 'Arxivlangan', tone: 'slate' },
};

export const supervisorLoad = (data, supervisorId) => data.students.filter((s) => s.supervisorId === supervisorId).length;

export const average = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : 0);

export const shortName = (full = '') => {
  const [last, first] = full.split(' ');
  return first ? `${last} ${first}` : last;
};
export const initials = (full = '') => full.split(' ').slice(0, 2).map((p) => p[0]).join('');

export const normalize = (text = '') => text.toLowerCase().replace(/[‘’ʻʼ'`]/g, '');
export const matches = (query, ...fields) => !query.trim() || normalize(fields.join(' ')).includes(normalize(query.trim()));

export const paginate = (items, page = 1, pageSize = 10) => {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page: safePage,
    pageSize,
    total,
    totalPages,
  };
};

export const reportRows = (data, students) =>
  students.map((st, i) => {
    const topic = data.topics.find((t) => t.id === st.topicId);
    const sv = data.supervisors.find((s) => s.id === st.supervisorId);
    return {
      '№': i + 1,
      'Talaba F.I.Sh.': st.name,
      'OTM': st.university,
      'Guruh': st.group,
      'Daraja': DEGREE_TYPES[st.type],
      'Mavzu': topic?.title ?? '—',
      'Ilmiy rahbar': sv?.name ?? '—',
      'Joriy bosqich': isCompleted(st) ? 'Yakunlangan' : STAGES[currentStageIndex(st)].title,
      'Bajarilish (%)': st.progress,
      'Originallik (%)': st.originality ?? '—',
      'Holat': STUDENT_STATUS[studentStatus(st)].label,
      'Joriy muddat': isCompleted(st) ? '—' : formatDate(st.stages[currentStageIndex(st)].deadline),
    };
  });

export const toCsv = (rows) => {
  if (!rows.length) return '';
  const cell = (value) => {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // Excel formulasi sifatida bajarilishining oldini oladi
    return `"${text.replace(/"/g, '""')}"`;
  };
  const headers = Object.keys(rows[0]);
  return [headers, ...rows.map((r) => headers.map((h) => r[h]))].map((line) => line.map(cell).join(';')).join('\r\n');
};

export const downloadCsv = (rows, fileName) => {
  const blob = new Blob(['\ufeff' + toCsv(rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const parseCsvText = (rawText = '') => {
  const clean = String(rawText).replace(/^\ufeff/, '').trim();
  if (!clean) return [];
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const delimiter = lines[0].includes(';') ? ';' : ',';

  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]).map((h) => normalize(h));
  const findIndex = (...aliases) => headers.findIndex((h) => aliases.some((a) => h.includes(a)));
  const idxName = findIndex('f.i.sh', 'ism', 'fullname', 'name');
  const idxEmail = findIndex('email', 'pochta', 'login');
  const idxGroup = findIndex('guruh', 'group');
  const idxUni = findIndex('otm', 'university', 'universitet');
  const idxType = findIndex('daraja', 'type', 'degree');
  const idxPhone = findIndex('telefon', 'phone', 'tel');

  return lines.slice(1).map((line) => {
    const cols = splitLine(line);
    const val = (idx, fallbackIdx) => (idx >= 0 ? cols[idx] : cols[fallbackIdx]) || '';
    return {
      fullName: val(idxName, 0),
      email: val(idxEmail, 1),
      group: val(idxGroup, 2),
      university: val(idxUni, 3) || 'TATU',
      type: val(idxType, 4) || 'bachelor',
      phone: val(idxPhone, 5) || '',
    };
  });
};
