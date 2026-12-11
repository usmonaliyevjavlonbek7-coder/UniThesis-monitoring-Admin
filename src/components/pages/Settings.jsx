import React, { useEffect, useState } from 'react';
import {
  CalendarCheck,
  DatabaseZap,
  Lock,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
  Users,
} from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import {
  deleteGroup,
  inviteAdminAccount,
  migrateLegacyDocumentsBatch,
  recordAttendance,
  removeAdminAccount,
  revokeAdminInvite,
  saveGroup,
  saveSystemSettings,
  syncTeachersCollection,
  toggleAdminActive,
  updateAdminRole,
} from '../../store/actions.js';
import { formatDateTime } from '../../utils/helpers.js';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, Tabs } from '../ui/index.jsx';
import { Modal } from '../ui/Overlay.jsx';

const ATTENDANCE_LABELS = {
  present: ['Kelgan', 'emerald'],
  late: ['Kechikkan', 'amber'],
  absent: ['Kelmagan', 'red'],
  excused: ['Sababli', 'indigo'],
};

export default function Settings() {
  const { data, session, isSuperAdmin, isAdmin, run } = useApp();
  const [tab, setTab] = useState(isSuperAdmin ? 'admins' : 'groups');

  // Admin invite form state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({ fullName: '', email: '', role: 'admin' });
  const [busyKey, setBusyKey] = useState('');

  // Group modal state
  const [groupModal, setGroupModal] = useState(null);
  const [groupForm, setGroupForm] = useState({
    name: '',
    university: data.settings?.university || 'TATU',
    faculty: '',
    degreeType: 'bachelor',
    academicYear: data.settings?.academicYear || '2025-2026',
    curatorName: '',
    isActive: true,
  });

  // Attendance quick form
  const [attForm, setAttForm] = useState({
    studentId: '',
    sessionDate: new Date().toISOString().slice(0, 10),
    status: 'present',
    note: '',
  });

  // System settings form
  const [sysForm, setSysForm] = useState({
    systemName: data.settings?.systemName || 'UniThesis Monitoring',
    university: data.settings?.university || 'TATU',
    academicYear: data.settings?.academicYear || '2025-2026',
    allowCustomProposals: data.settings?.allowCustomProposals !== false,
    maxFileSizeMb: String(data.settings?.maxFileSizeMb || 15),
    defaultBachelorQuota: String(data.settings?.defaultBachelorQuota || 6),
    defaultMasterQuota: String(data.settings?.defaultMasterQuota || 4),
  });

  useEffect(() => {
    setSysForm({
      systemName: data.settings?.systemName || 'UniThesis Monitoring',
      university: data.settings?.university || 'TATU',
      academicYear: data.settings?.academicYear || '2025-2026',
      allowCustomProposals: data.settings?.allowCustomProposals !== false,
      maxFileSizeMb: String(data.settings?.maxFileSizeMb || 15),
      defaultBachelorQuota: String(data.settings?.defaultBachelorQuota || 6),
      defaultMasterQuota: String(data.settings?.defaultMasterQuota || 4),
    });
  }, [data.settings]);

  const pendingAdminInvites = data.invites.filter((i) => !i.used && ['super_admin', 'admin'].includes(i.role));
  const legacyDocsCount = data.documents.filter((d) => d.storageMode === 'firestore').length;
  const unsyncedTeachersCount = data.supervisors.filter((sv) => !data.teachers.some((t) => t.id === sv.id)).length;

  const submitInvite = async (e) => {
    e.preventDefault();
    setBusyKey('invite');
    try {
      const res = await run(inviteAdminAccount, inviteForm);
      if (res) {
        setInviteForm({ fullName: '', email: '', role: 'admin' });
        setInviteOpen(false);
      }
    } finally {
      setBusyKey('');
    }
  };

  const openGroupEditor = (existing = null) => {
    if (existing) {
      setGroupForm({
        name: existing.name,
        university: existing.university,
        faculty: existing.faculty || '',
        degreeType: existing.degreeType || 'bachelor',
        academicYear: existing.academicYear || '2025-2026',
        curatorName: existing.curatorName || '',
        isActive: existing.isActive !== false,
      });
      setGroupModal(existing);
    } else {
      setGroupForm({
        name: '',
        university: data.settings?.university || 'TATU',
        faculty: '',
        degreeType: 'bachelor',
        academicYear: data.settings?.academicYear || '2025-2026',
        curatorName: '',
        isActive: true,
      });
      setGroupModal({ mode: 'create' });
    }
  };

  const submitGroup = async (e) => {
    e.preventDefault();
    setBusyKey('group');
    try {
      const ok = await run(saveGroup, { id: groupModal?.id || null, form: groupForm });
      if (ok) setGroupModal(null);
    } finally {
      setBusyKey('');
    }
  };

  const submitAttendance = async (e) => {
    e.preventDefault();
    setBusyKey('attendance');
    try {
      const ok = await run(recordAttendance, attForm);
      if (ok) setAttForm((f) => ({ ...f, note: '' }));
    } finally {
      setBusyKey('');
    }
  };

  const submitSettings = async (e) => {
    e.preventDefault();
    setBusyKey('settings');
    try {
      await run(saveSystemSettings, { form: sysForm });
    } finally {
      setBusyKey('');
    }
  };

  const tabItems = [
    ...(isSuperAdmin ? [['admins', `Administratorlar (${data.admins.length})`]] : []),
    ...(isAdmin ? [['groups', `Guruhlar va davomat (${data.groups.length})`]] : []),
    ...(isSuperAdmin ? [['system', 'Tizim sozlamalari']] : []),
    ...(isAdmin ? [['migration', 'Migratsiya markazi']] : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Boshqaruv va tizim sozlamalari"
        text="Administrator rollari (RBAC), akademik guruhlar, konsultatsiya davomati va ma’lumotlar migratsiyasi."
      >
        {isSuperAdmin && tab === 'admins' && (
          <Button icon={UserPlus} onClick={() => setInviteOpen(true)}>
            Admin taklif qilish
          </Button>
        )}
        {isAdmin && tab === 'groups' && (
          <Button icon={Plus} onClick={() => openGroupEditor(null)}>
            Yangi guruh qo‘shish
          </Button>
        )}
      </PageHeader>

      <Tabs value={tab} onChange={setTab} items={tabItems} />

      {tab === 'admins' && isSuperAdmin && (
        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="font-bold">Faol va ro‘yxatga olingan administratorlar</h2>
              <p className="text-xs text-slate-500">
                Ruxsatlar elektron pochta manziliga emas, UID va Firestore rol yozuvlariga (<code className="font-mono">/admins/{'{uid}'}</code>) bog‘langan.
              </p>
            </div>
            {!data.admins.length ? (
              <EmptyState icon={ShieldCheck} title="Administratorlar topilmadi" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                    <tr>
                      {['Administrator', 'Email', 'Rol', 'Holat', 'Amallar'].map((h) => (
                        <th key={h} className="px-4 py-3 font-bold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.admins.map((adm) => {
                      const isSelf = adm.uid === session?.uid;
                      return (
                        <tr key={adm.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3">
                            <p className="font-bold">{adm.fullName} {isSelf && <Badge tone="indigo">Siz</Badge>}</p>
                            <p className="font-mono text-[11px] text-slate-400">{adm.uid}</p>
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{adm.email}</td>
                          <td className="px-4 py-3">
                            <Select
                              value={adm.role}
                              disabled={isSelf || busyKey === adm.uid}
                              onChange={async (e) => {
                                setBusyKey(adm.uid);
                                await run(updateAdminRole, { adminUid: adm.uid, role: e.target.value });
                                setBusyKey('');
                              }}
                              options={[
                                ['admin', 'Admin'],
                                ['super_admin', 'Super Admin'],
                              ]}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={adm.isActive ? 'emerald' : 'red'}>
                              {adm.isActive ? 'Faol' : 'Bloklangan'}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={adm.isActive ? Lock : Unlock}
                                disabled={isSelf || busyKey === adm.uid}
                                onClick={async () => {
                                  setBusyKey(adm.uid);
                                  await run(toggleAdminActive, { adminUid: adm.uid, isActive: !adm.isActive });
                                  setBusyKey('');
                                }}
                              >
                                {adm.isActive ? 'Bloklash' : 'Faollashtirish'}
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                icon={Trash2}
                                disabled={isSelf || busyKey === adm.uid}
                                onClick={async () => {
                                  setBusyKey(adm.uid);
                                  await run(removeAdminAccount, { adminUid: adm.uid });
                                  setBusyKey('');
                                }}
                              >
                                O‘chirish
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h3 className="mb-3 font-bold">Kutilayotgan administrator taklifnomalari ({pendingAdminInvites.length})</h3>
            {!pendingAdminInvites.length ? (
              <p className="text-sm text-slate-500">Hozircha kutilayotgan administrator taklifnomasi yo‘q.</p>
            ) : (
              <div className="space-y-2">
                {pendingAdminInvites.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-800">
                    <div>
                      <p className="font-semibold">{inv.fullName} <Badge tone={inv.role === 'super_admin' ? 'indigo' : 'amber'}>{inv.role}</Badge></p>
                      <p className="text-xs text-slate-500">{inv.email} · {formatDateTime(inv.createdAt)}</p>
                    </div>
                    <Button size="sm" variant="danger" icon={Trash2} onClick={() => run(revokeAdminInvite, { inviteId: inv.id })}>
                      Bekor qilish
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'groups' && isAdmin && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-bold">Akademik guruhlar ({data.groups.length})</h2>
                <p className="text-xs text-slate-500">Talabalarni biriktirish va hisobotlar uchun guruh katalogi</p>
              </div>
            </div>
            {!data.groups.length ? (
              <EmptyState icon={Users} title="Guruhlar kiritilmagan" text="Yangi guruh qo‘shish tugmasi orqali akadem guruh yarating." />
            ) : (
              <div className="space-y-2.5">
                {data.groups.map((g) => (
                  <div key={g.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-bold">{g.name}</p>
                        <Badge tone={g.degreeType === 'master' ? 'amber' : 'indigo'}>
                          {g.degreeType === 'master' ? 'Magistratura' : 'Bakalavr'}
                        </Badge>
                        {!g.isActive && <Badge tone="red">Nofaol</Badge>}
                      </div>
                      <p className="text-xs text-slate-500">
                        {g.university}{g.faculty ? ` · ${g.faculty}` : ''}{g.academicYear ? ` · ${g.academicYear}` : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => openGroupEditor(g)}>Tahrirlash</Button>
                      <Button size="sm" variant="danger" icon={Trash2} onClick={() => run(deleteGroup, { id: g.id, name: g.name })} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-4">
            <div>
              <h2 className="font-bold">Konsultatsiya davomati ({data.attendance.length})</h2>
              <p className="text-xs text-slate-500">Talabalarning ilmiy rahbar konsultatsiyalaridagi qatnashuvi</p>
            </div>
            <form onSubmit={submitAttendance} className="grid gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 sm:grid-cols-2">
              <Select
                label="Talaba"
                value={attForm.studentId}
                onChange={(e) => setAttForm((f) => ({ ...f, studentId: e.target.value }))}
                options={[['', 'Talabani tanlang…'], ...data.students.map((s) => [s.id, `${s.name} (${s.group})`])]}
              />
              <Input
                label="Sana"
                type="date"
                value={attForm.sessionDate}
                onChange={(e) => setAttForm((f) => ({ ...f, sessionDate: e.target.value }))}
              />
              <Select
                label="Holat"
                value={attForm.status}
                onChange={(e) => setAttForm((f) => ({ ...f, status: e.target.value }))}
                options={[
                  ['present', 'Kelgan'],
                  ['late', 'Kechikkan'],
                  ['absent', 'Kelmagan'],
                  ['excused', 'Sababli'],
                ]}
              />
              <Input
                label="Izoh"
                value={attForm.note}
                onChange={(e) => setAttForm((f) => ({ ...f, note: e.target.value }))}
                placeholder="Ixtiyoriy izoh…"
              />
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" icon={CalendarCheck} disabled={!attForm.studentId || busyKey === 'attendance'}>
                  Davomatni saqlash
                </Button>
              </div>
            </form>

            {!data.attendance.length ? (
              <p className="text-sm text-slate-500">Hozircha davomat yozuvlari kiritilmagan.</p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {data.attendance.slice(0, 30).map((att) => {
                  const [lbl, tone] = ATTENDANCE_LABELS[att.status] || ['—', 'slate'];
                  return (
                    <div key={att.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-slate-800">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{att.studentName} ({att.group || '—'})</p>
                        <p className="text-slate-500">{att.sessionDate}{att.note ? ` · ${att.note}` : ''}</p>
                      </div>
                      <Badge tone={tone}>{lbl}</Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'system' && isSuperAdmin && (
        <Card className="p-6 max-w-2xl">
          <form onSubmit={submitSettings} className="space-y-4">
            <div className="flex items-center gap-2">
              <SettingsIcon size={20} className="text-indigo-500" />
              <h2 className="text-base font-bold">Global platforma sozlamalari</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Tizim nomi" value={sysForm.systemName} onChange={(e) => setSysForm((f) => ({ ...f, systemName: e.target.value }))} />
              <Input label="Asosiy OTM" value={sysForm.university} onChange={(e) => setSysForm((f) => ({ ...f, university: e.target.value }))} />
              <Input label="O‘quv yili" value={sysForm.academicYear} onChange={(e) => setSysForm((f) => ({ ...f, academicYear: e.target.value }))} />
              <Input label="Maksimal fayl hajmi (MB)" type="number" min="1" max="50" value={sysForm.maxFileSizeMb} onChange={(e) => setSysForm((f) => ({ ...f, maxFileSizeMb: e.target.value }))} />
              <Input label="Bakalavr standart kvotasi" type="number" min="1" max="20" value={sysForm.defaultBachelorQuota} onChange={(e) => setSysForm((f) => ({ ...f, defaultBachelorQuota: e.target.value }))} />
              <Input label="Magistr standart kvotasi" type="number" min="1" max="20" value={sysForm.defaultMasterQuota} onChange={(e) => setSysForm((f) => ({ ...f, defaultMasterQuota: e.target.value }))} />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={sysForm.allowCustomProposals}
                onChange={(e) => setSysForm((f) => ({ ...f, allowCustomProposals: e.target.checked }))}
              />
              Talabalar o‘z tashabbusi bilan yangi mavzu taklif qilishiga ruxsat berish
            </label>
            <Button type="submit" disabled={busyKey === 'settings'}>Sozlamalarni saqlash</Button>
          </form>
        </Card>
      )}

      {tab === 'migration' && isAdmin && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-2">
              <DatabaseZap size={20} className="text-amber-500" />
              <h2 className="font-bold">Eski Base64 hujjatlarni Storage’ga ko‘chirish</h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Firestore <code className="font-mono">documentContents</code> kolleksiyasida qolgan hujjatlar soni: <b>{legacyDocsCount}</b>
            </p>
            <Button
              icon={RefreshCw}
              disabled={!legacyDocsCount || busyKey === 'mig_docs'}
              onClick={async () => {
                setBusyKey('mig_docs');
                await run(migrateLegacyDocumentsBatch, {});
                setBusyKey('');
              }}
            >
              Firebase Storage’ga ko‘chirish (15 tagacha)
            </Button>
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Users size={20} className="text-indigo-500" />
              <h2 className="font-bold">Teachers va Supervisors sinxronizatsiyasi</h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Sinxronlanmagan o‘qituvchi/rahbar yozuvlari soni: <b>{unsyncedTeachersCount}</b>
            </p>
            <Button
              variant="secondary"
              icon={RefreshCw}
              disabled={!unsyncedTeachersCount || busyKey === 'sync_teachers'}
              onClick={async () => {
                setBusyKey('sync_teachers');
                await run(syncTeachersCollection, {});
                setBusyKey('');
              }}
            >
              Teachers kolleksiyasini sinxronlash
            </Button>
          </Card>
        </div>
      )}

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Yangi administrator taklif qilish">
        <form onSubmit={submitInvite} className="space-y-4">
          <Input
            label="F.I.Sh."
            value={inviteForm.fullName}
            onChange={(e) => setInviteForm((f) => ({ ...f, fullName: e.target.value }))}
            placeholder="Masalan: Alisher Karimov"
          />
          <Input
            label="Google Gmail manzili"
            type="email"
            value={inviteForm.email}
            onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))}
            placeholder="example@gmail.com"
          />
          <Select
            label="Administrator darajasi"
            value={inviteForm.role}
            onChange={(e) => setInviteForm((f) => ({ ...f, role: e.target.value }))}
            options={[
              ['admin', 'Admin — kafedra va talabalarni boshqarish'],
              ['super_admin', 'Super Admin — to‘liq tizim va adminlarni boshqarish'],
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>Bekor qilish</Button>
            <Button type="submit" disabled={busyKey === 'invite'}>Taklifnoma yaratish</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(groupModal)} onClose={() => setGroupModal(null)} title={groupModal?.id ? 'Guruhni tahrirlash' : 'Yangi akademik guruh'}>
        <form onSubmit={submitGroup} className="space-y-3">
          <Input label="Guruh nomi" value={groupForm.name} onChange={(e) => setGroupForm((f) => ({ ...f, name: e.target.value }))} placeholder="Masalan: KI-211" />
          <Input label="OTM" value={groupForm.university} onChange={(e) => setGroupForm((f) => ({ ...f, university: e.target.value }))} />
          <Input label="Fakultet" value={groupForm.faculty} onChange={(e) => setGroupForm((f) => ({ ...f, faculty: e.target.value }))} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Ta’lim darajasi"
              value={groupForm.degreeType}
              onChange={(e) => setGroupForm((f) => ({ ...f, degreeType: e.target.value }))}
              options={[['bachelor', 'Bakalavr'], ['master', 'Magistratura']]}
            />
            <Input label="O‘quv yili" value={groupForm.academicYear} onChange={(e) => setGroupForm((f) => ({ ...f, academicYear: e.target.value }))} />
          </div>
          <Input label="Guruh kuratori" value={groupForm.curatorName} onChange={(e) => setGroupForm((f) => ({ ...f, curatorName: e.target.value }))} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setGroupModal(null)}>Bekor qilish</Button>
            <Button type="submit" disabled={busyKey === 'group'}>Saqlash</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
