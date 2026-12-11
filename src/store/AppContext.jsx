import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  db,
  defaultStages,
  fbSignOut,
  functions,
  getFileTypeExt,
  googleProvider,
  handleFirestoreError,
  hashSecretWithSalt,
  httpsCallable,
  inviteIdForEmail,
  isAdminRole,
  isFirebaseConfigured,
  isSuperAdminRole,
  normalizeEmail,
  OperationType,
  reportFirestoreError,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  testConnection,
  tsToIso,
  verifySecretHash,
} from '../lib/firebase.js';

const THEME_KEY = 'unithesis:theme:v1';
const DEFAULT_SETTINGS = {
  initialized: false,
  systemName: 'UniThesis Monitoring',
  university: 'TATU',
  academicYear: '2025-2026',
  allowCustomProposals: true,
  maxFileSizeMb: 15,
  defaultBachelorQuota: 6,
  defaultMasterQuota: 4,
};

const EMPTY_DATA = {
  admins: [],
  invites: [],
  supervisors: [],
  teachers: [],
  groups: [],
  students: [],
  topics: [],
  applications: [],
  documents: [],
  attendance: [],
  assignmentHistory: [],
  auditLogs: [],
  activities: [],
  legacyActivitiesCount: 0,
  notifications: [],
  settings: DEFAULT_SETTINGS,
};

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const readDark = () => {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark';
  } catch {
    return false;
  }
};

function buildMappedData({
  rawAdmins,
  rawInvites,
  rawSupervisors,
  rawTeachers,
  rawGroups,
  rawStudents,
  rawTopics,
  rawApplications,
  rawDocuments,
  rawComments,
  rawAttendance,
  rawHistory,
  rawAuditLogs,
  rawActivityLogs,
  rawLegacyActivities,
  rawNotifications,
  rawSettings,
  svContacts,
  stContacts,
  userId,
  adminUser,
}) {
  const docsByStudent = new Map();
  const archivedDocsByStudent = new Map();

  const mappedDocuments = [...rawDocuments]
    .sort((a, b) => new Date(tsToIso(b.uploadedAt)) - new Date(tsToIso(a.uploadedAt)))
    .map((d) => ({
      id: d.id,
      studentId: d.studentId,
      studentUid: d.studentUid || null,
      ownerUid: d.ownerUid || d.studentUid || d.uploadedByUid || null,
      supervisorUid: d.supervisorUid || null,
      uploadedByUid: d.uploadedByUid || d.studentUid || null,
      uploadedByRole: d.uploadedByRole || 'student',
      assignmentId: d.assignmentId || null,
      isArchived: Boolean(d.isArchived),
      archivedAt: d.archivedAt ? tsToIso(d.archivedAt) : null,
      stageKey: d.stageKey,
      fileName: d.fileName,
      fileType: d.fileType || getFileTypeExt(d.fileName),
      size: Number(d.size || 0),
      storageMode: d.storageMode || 'firestore',
      storagePath: d.storagePath || null,
      downloadUrl: d.downloadUrl || null,
      mimeType: d.mimeType || 'application/octet-stream',
      version: Number(d.version || 1),
      note: d.note || '',
      uploadedAt: tsToIso(d.uploadedAt),
    }));

  mappedDocuments.forEach((docItem) => {
    const bucket = docItem.isArchived ? archivedDocsByStudent : docsByStudent;
    if (!bucket.has(docItem.studentId)) bucket.set(docItem.studentId, []);
    bucket.get(docItem.studentId).push(docItem);
  });

  const commentsByStudent = new Map();
  const archivedCommentsByStudent = new Map();
  rawComments.forEach((c) => {
    const item = {
      id: c.id,
      author: c.author,
      kind: c.kind,
      stageKey: c.stageKey,
      text: c.text,
      assignmentId: c.assignmentId || null,
      isArchived: Boolean(c.isArchived),
      at: tsToIso(c.createdAt),
    };
    const bucket = item.isArchived ? archivedCommentsByStudent : commentsByStudent;
    if (!bucket.has(c.studentId)) bucket.set(c.studentId, []);
    bucket.get(c.studentId).push(item);
  });

  const admins = [...rawAdmins]
    .sort((a, b) => (a.role === 'super_admin' ? -1 : 1) - (b.role === 'super_admin' ? -1 : 1) || (a.fullName || '').localeCompare(b.fullName || ''))
    .map((a) => ({
      id: a.id,
      uid: a.uid || a.id,
      email: a.email || '',
      fullName: a.fullName || 'Administrator',
      role: a.role === 'super_admin' ? 'super_admin' : 'admin',
      isActive: a.isActive !== false,
      inviteId: a.inviteId || null,
      createdAt: tsToIso(a.createdAt),
      updatedAt: tsToIso(a.updatedAt),
    }));

  const invites = [...rawInvites]
    .sort((a, b) => new Date(tsToIso(b.createdAt)) - new Date(tsToIso(a.createdAt)))
    .map((inv) => ({
      id: inv.id,
      email: inv.email || '',
      role: inv.role || 'student',
      targetId: inv.targetId || '',
      fullName: inv.fullName || '',
      used: Boolean(inv.used),
      usedBy: inv.usedBy || null,
      createdAt: tsToIso(inv.createdAt),
    }));

  const supervisors = [...rawSupervisors]
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    .map((sv) => {
      const contact = svContacts[sv.id] || {};
      return {
        id: sv.id,
        profileId: sv.profileUid || null,
        name: sv.name,
        degree: sv.degree,
        title: sv.title,
        university: sv.university,
        department: sv.department,
        specialization: sv.specialization || '',
        email: contact.email || '',
        phone: contact.phone || '',
        quota: Number(sv.quota || 5),
        activeCount: typeof sv.activeCount === 'number' ? sv.activeCount : null,
      };
    });

  const teachers = [...rawTeachers]
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    .map((t) => ({
      id: t.id,
      supervisorId: t.supervisorId || null,
      profileUid: t.profileUid || null,
      name: t.name,
      degree: t.degree,
      title: t.title,
      university: t.university,
      department: t.department,
      specialization: t.specialization || '',
      quota: t.quota || 5,
      isActive: t.isActive !== false,
    }));

  const groups = [...rawGroups]
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    .map((g) => ({
      id: g.id,
      name: g.name,
      university: g.university,
      faculty: g.faculty || '',
      degreeType: g.degreeType || 'bachelor',
      academicYear: g.academicYear || '',
      curatorName: g.curatorName || '',
      isActive: g.isActive !== false,
      createdAt: tsToIso(g.createdAt),
    }));

  const students = [...rawStudents]
    .sort((a, b) => new Date(tsToIso(b.createdAt)) - new Date(tsToIso(a.createdAt)))
    .map((s) => {
      const contact = stContacts[s.id] || {};
      const stDocs = docsByStudent.get(s.id) || [];
      const stArchivedDocs = archivedDocsByStudent.get(s.id) || [];
      const stComments = (commentsByStudent.get(s.id) || []).sort((a, b) => new Date(b.at) - new Date(a.at));
      const stArchivedComments = (archivedCommentsByStudent.get(s.id) || []).sort((a, b) => new Date(b.at) - new Date(a.at));
      return {
        id: s.id,
        profileId: s.profileUid || null,
        name: s.name,
        email: contact.email || '',
        phone: contact.phone || '',
        type: s.type,
        group: s.group,
        university: s.university,
        topicId: s.topicId || null,
        supervisorId: s.supervisorId || null,
        supervisorUid: s.supervisorUid || null,
        currentAssignmentId: s.currentAssignmentId || null,
        progress: Number(s.progress || 0),
        originality: s.originality === undefined || s.originality === null ? null : Number(s.originality),
        isActive: s.isActive !== false,
        mustChangePassword: Boolean(s.mustChangePassword),
        stages: Array.isArray(s.stages) && s.stages.length === 7 ? s.stages : defaultStages(),
        documents: stDocs,
        archivedDocuments: stArchivedDocs,
        comments: stComments,
        archivedComments: stArchivedComments,
      };
    });

  const topics = [...rawTopics]
    .sort((a, b) => new Date(tsToIso(b.createdAt)) - new Date(tsToIso(a.createdAt)))
    .map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      category: t.category,
      type: t.type,
      supervisorId: t.supervisorId,
      supervisorUid: t.supervisorUid || null,
      status: t.status,
      studentId: t.studentId || null,
      studentUid: t.studentUid || null,
      currentAssignmentId: t.currentAssignmentId || null,
      archivedAt: t.archivedAt ? tsToIso(t.archivedAt) : null,
    }));

  const applications = [...rawApplications]
    .sort((a, b) => new Date(tsToIso(b.createdAt)) - new Date(tsToIso(a.createdAt)))
    .map((a) => ({
      id: a.id,
      studentId: a.studentId,
      studentUid: a.studentUid,
      kind: a.kind,
      topicId: a.topicId || null,
      supervisorId: a.supervisorId,
      supervisorUid: a.supervisorUid || null,
      status: a.status,
      createdAt: tsToIso(a.createdAt),
      reason: a.reason || '',
      proposal: a.kind === 'proposal'
        ? { title: a.proposalTitle || '', category: a.proposalCategory || '', supervisorId: a.supervisorId }
        : null,
    }));

  const attendance = [...rawAttendance]
    .sort((a, b) => String(b.sessionDate || '').localeCompare(String(a.sessionDate || '')) || new Date(tsToIso(b.createdAt)) - new Date(tsToIso(a.createdAt)))
    .map((att) => ({
      id: att.id,
      studentId: att.studentId,
      studentUid: att.studentUid || null,
      studentName: att.studentName,
      group: att.group || '',
      supervisorId: att.supervisorId || null,
      supervisorUid: att.supervisorUid || null,
      sessionDate: att.sessionDate,
      status: att.status,
      note: att.note || '',
      recordedByUid: att.recordedByUid,
      createdAt: tsToIso(att.createdAt),
    }));

  const assignmentHistory = [...rawHistory]
    .sort((a, b) => new Date(tsToIso(b.assignedAt)) - new Date(tsToIso(a.assignedAt)))
    .map((h) => ({
      id: h.id,
      studentId: h.studentId,
      studentName: h.studentName,
      topicId: h.topicId,
      topicTitle: h.topicTitle,
      supervisorId: h.supervisorId,
      supervisorName: h.supervisorName,
      status: h.status,
      assignedAt: tsToIso(h.assignedAt),
      unassignedAt: h.unassignedAt ? tsToIso(h.unassignedAt) : null,
      cancelReason: h.cancelReason || '',
      finalProgress: h.finalProgress ?? null,
      finalOriginality: h.finalOriginality ?? null,
      stagesSnapshot: Array.isArray(h.stagesSnapshot) ? h.stagesSnapshot : null,
      documentsCount: Number(h.documentsCount || 0),
      commentsCount: Number(h.commentsCount || 0),
    }));

  const auditLogs = [...rawAuditLogs]
    .sort((a, b) => new Date(tsToIso(b.createdAt)) - new Date(tsToIso(a.createdAt)))
    .map((l) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      actorUid: l.actorUid,
      actorName: l.actorName,
      actorRole: l.actorRole,
      summary: l.summary,
      metadata: l.metadata || null,
      at: tsToIso(l.createdAt),
    }));

  const mergedActivityMap = new Map();
  rawLegacyActivities.forEach((a) => mergedActivityMap.set(a.id, a));
  rawActivityLogs.forEach((a) => mergedActivityMap.set(a.id, a));
  const activities = [...mergedActivityMap.values()]
    .sort((a, b) => new Date(tsToIso(b.createdAt)) - new Date(tsToIso(a.createdAt)))
    .slice(0, 80)
    .map((a) => ({
      id: a.id,
      type: a.type,
      text: a.text,
      studentId: a.studentId || null,
      at: tsToIso(a.createdAt),
    }));

  const notifications = [...rawNotifications]
    .filter((n) => n.recipientUid === userId || (adminUser && ['admin', 'super_admin'].includes(n.recipientRole)))
    .sort((a, b) => new Date(tsToIso(b.createdAt)) - new Date(tsToIso(a.createdAt)))
    .slice(0, 120)
    .map((n) => ({
      id: n.id,
      to: n.recipientUid || n.recipientRole,
      text: n.text,
      studentId: n.studentId || null,
      dedupeKey: n.dedupeKey || null,
      at: tsToIso(n.createdAt),
      read: Boolean(n.read),
    }));

  return {
    admins,
    invites,
    supervisors,
    teachers,
    groups,
    students,
    topics,
    applications,
    documents: mappedDocuments,
    attendance,
    assignmentHistory,
    auditLogs,
    activities,
    legacyActivitiesCount: rawLegacyActivities.length,
    notifications,
    settings: rawSettings ? { ...DEFAULT_SETTINGS, ...rawSettings } : DEFAULT_SETTINGS,
  };
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authError, setAuthError] = useState('');
  const [systemInitialized, setSystemInitialized] = useState(true);
  const [loading, setLoading] = useState(isFirebaseConfigured);
  const [readyKey, setReadyKey] = useState('');
  const [syncError, setSyncError] = useState('');
  const [syncNonce, setSyncNonce] = useState(0);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [dark, setDark] = useState(readDark);
  const [toasts, setToasts] = useState([]);

  const [rawAdmins, setRawAdmins] = useState([]);
  const [rawInvites, setRawInvites] = useState([]);
  const [rawSupervisors, setRawSupervisors] = useState([]);
  const [rawTeachers, setRawTeachers] = useState([]);
  const [rawGroups, setRawGroups] = useState([]);
  const [rawStudents, setRawStudents] = useState([]);
  const [rawTopics, setRawTopics] = useState([]);
  const [rawApplications, setRawApplications] = useState([]);
  const [rawDocuments, setRawDocuments] = useState([]);
  const [rawComments, setRawComments] = useState([]);
  const [rawAttendance, setRawAttendance] = useState([]);
  const [rawHistory, setRawHistory] = useState([]);
  const [rawAuditLogs, setRawAuditLogs] = useState([]);
  const [rawActivityLogs, setRawActivityLogs] = useState([]);
  const [rawLegacyActivities, setRawLegacyActivities] = useState([]);
  const [rawNotifications, setRawNotifications] = useState([]);
  const [rawSettings, setRawSettings] = useState(null);
  const [svContacts, setSvContacts] = useState({});
  const [stContacts, setStContacts] = useState({});

  const svFetchedRef = useRef(new Set());
  const stFetchedRef = useRef(new Set());
  const dataRef = useRef(EMPTY_DATA);
  const toastId = useRef(0);
  const authEpochRef = useRef(0);

  const dismissToast = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const toast = useCallback((message, tone = 'success') => {
    if (!message) return;
    toastId.current += 1;
    const id = toastId.current;
    setToasts((list) => [...list.slice(-3), { id, message, tone }]);
    setTimeout(() => dismissToast(id), 4500);
  }, [dismissToast]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      testConnection().then((ok) => {
        if (ok) setSyncNonce((n) => n + 1);
      });
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  const resolveUserProfile = useCallback(async (fbUser, epoch) => {
    if (!fbUser) {
      if (authEpochRef.current === epoch) {
        setProfile(null);
        setAuthError('');
        setLoading(false);
      }
      return;
    }

    if (!fbUser.emailVerified) {
      if (authEpochRef.current === epoch) {
        setProfile(null);
        setAuthError('Hisobingizning elektron pochtasi tasdiqlanmagan.');
        setLoading(false);
      }
      return;
    }

    const email = normalizeEmail(fbUser.email);
    const providerId = fbUser.providerData?.[0]?.providerId || 'google.com';
    const userPath = `users/${fbUser.uid}`;

    let adminSnap;
    let userSnap;
    let settingsSnap;
    try {
      [adminSnap, userSnap, settingsSnap] = await Promise.all([
        getDoc(doc(db, 'admins', fbUser.uid)),
        getDoc(doc(db, 'users', fbUser.uid)),
        getDoc(doc(db, 'settings', 'system')).catch(() => null),
      ]);
    } catch (err) {
      if (authEpochRef.current === epoch) {
        setAuthError(reportFirestoreError(err, OperationType.GET, userPath));
        setLoading(false);
      }
      return;
    }

    if (authEpochRef.current !== epoch) return;

    const initializedFlag = Boolean(settingsSnap?.exists() && settingsSnap.data()?.initialized);
    setSystemInitialized(initializedFlag);

    const adminData = adminSnap?.exists() ? adminSnap.data() : null;
    const userData = userSnap?.exists() ? userSnap.data() : null;

    if (adminData || userData) {
      if (adminData?.isActive === false || userData?.isActive === false) {
        setProfile(null);
        setAuthError('Sizning hisobingiz administrator tomonidan bloklangan.');
        setLoading(false);
        return;
      }

      const resolvedRole = adminData?.role || userData?.role || 'supervisor';
      setProfile({
        id: fbUser.uid,
        uid: fbUser.uid,
        email: adminData?.email || userData?.email || email,
        fullName: adminData?.fullName || userData?.fullName || fbUser.displayName || 'Foydalanuvchi',
        role: resolvedRole,
        isActive: true,
        mustChangePassword: Boolean(userData?.mustChangePassword) && !isAdminRole(resolvedRole),
        inviteId: adminData?.inviteId || userData?.inviteId || null,
        targetId: userData?.targetId || null,
        pinHash: userData?.pinHash || null,
      });
      setAuthError('');
      setLoading(false);
      return;
    }

    const invId = await inviteIdForEmail(email);
    let invSnap;
    try {
      invSnap = await getDoc(doc(db, 'invites', invId));
    } catch (err) {
      if (err?.code === 'permission-denied') {
        invSnap = null;
      } else {
        if (authEpochRef.current === epoch) {
          setAuthError(reportFirestoreError(err, OperationType.GET, `invites/${invId}`));
          setLoading(false);
        }
        return;
      }
    }

    if (authEpochRef.current !== epoch) return;

    if (!invSnap || !invSnap.exists()) {
      setProfile(null);
      setAuthError(
        initializedFlag
          ? 'Bu Google hisobi uchun administrator paneliga kirish ruxsati berilmagan. Super Admin sizni administrator yoki ilmiy rahbar sifatida taklif qilishi lozim.'
          : 'Tizimda hali birinchi Super Admin tayinlanmagan. Quyida xavfsiz boshlang‘ich kalit orqali Super Adminni faollashtiring yoki Firebase Console’dan tayinlang.',
      );
      setLoading(false);
      return;
    }

    const invite = invSnap.data();
    if (invite.used) {
      setProfile(null);
      setAuthError('Taklifnoma allaqachon boshqa hisobga bog‘langan. Super Adminga murojaat qiling.');
      setLoading(false);
      return;
    }

    const isInvitedAdmin = isAdminRole(invite.role);
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', fbUser.uid), {
      uid: fbUser.uid,
      email,
      fullName: invite.fullName,
      role: invite.role,
      isActive: true,
      authProvider: providerId,
      mustChangePassword: !isInvitedAdmin,
      inviteId: invId,
      targetId: invite.targetId || fbUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (isInvitedAdmin) {
      batch.set(doc(db, 'admins', fbUser.uid), {
        uid: fbUser.uid,
        email,
        fullName: invite.fullName,
        role: invite.role,
        isActive: true,
        inviteId: invId,
        createdByUid: invite.createdByUid || null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'invites', invId), {
      used: true,
      usedBy: fbUser.uid,
      updatedAt: serverTimestamp(),
    });
    if (invite.role === 'supervisor' && invite.targetId) {
      batch.update(doc(db, 'supervisors', invite.targetId), {
        profileUid: fbUser.uid,
        updatedAt: serverTimestamp(),
      });
    } else if (invite.role === 'student' && invite.targetId) {
      batch.update(doc(db, 'students', invite.targetId), {
        profileUid: fbUser.uid,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      const createdSnap = await getDoc(doc(db, 'users', fbUser.uid));
      if (authEpochRef.current === epoch) {
        setProfile({ id: createdSnap.id, ...createdSnap.data() });
        setAuthError('');
      }
    } catch (err) {
      if (authEpochRef.current === epoch) {
        setAuthError(reportFirestoreError(err, OperationType.WRITE, userPath));
      }
    } finally {
      if (authEpochRef.current === epoch) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      return undefined;
    }
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      authEpochRef.current += 1;
      const epoch = authEpochRef.current;
      setUser(fbUser || null);
      if (!fbUser) {
        setProfile(null);
        setAuthError('');
        setSyncError('');
        setReadyKey('');
        setRawAdmins([]);
        setRawInvites([]);
        setRawSupervisors([]);
        setRawTeachers([]);
        setRawGroups([]);
        setRawStudents([]);
        setRawTopics([]);
        setRawApplications([]);
        setRawDocuments([]);
        setRawComments([]);
        setRawAttendance([]);
        setRawHistory([]);
        setRawAuditLogs([]);
        setRawActivityLogs([]);
        setRawLegacyActivities([]);
        setRawNotifications([]);
        setRawSettings(null);
        setSvContacts({});
        setStContacts({});
        svFetchedRef.current.clear();
        stFetchedRef.current.clear();
        setLoading(false);
        return;
      }
      setLoading(true);
      resolveUserProfile(fbUser, epoch);
    });
    return () => unsub();
  }, [resolveUserProfile]);

  const currentSyncKey = user && profile && profile.role !== 'student' ? `${user.uid}:${profile.role}:${syncNonce}` : '';

  useEffect(() => {
    if (!db || !currentSyncKey) return undefined;

    const adminUser = isAdminRole(profile.role);
    const uid = user.uid;

    const svQ = query(collection(db, 'supervisors'), where('isDirectoryVisible', '==', true));
    const tcQ = query(collection(db, 'teachers'), where('isDirectoryVisible', '==', true));
    const grQ = adminUser ? collection(db, 'groups') : query(collection(db, 'groups'), where('isActive', '==', true));
    const tpQ = adminUser
      ? query(collection(db, 'topics'), where('status', 'in', ['free', 'reserved', 'approved', 'archived']))
      : query(collection(db, 'topics'), where('status', 'in', ['free', 'reserved', 'approved']));
    const stQ = adminUser ? collection(db, 'students') : query(collection(db, 'students'), where('supervisorUid', '==', uid));
    const apQ = adminUser ? collection(db, 'applications') : query(collection(db, 'applications'), where('supervisorUid', '==', uid));
    const docQ = adminUser ? collection(db, 'documents') : query(collection(db, 'documents'), where('supervisorUid', '==', uid));
    const cmQ = adminUser ? collection(db, 'comments') : query(collection(db, 'comments'), where('supervisorUid', '==', uid));
    const attQ = adminUser
      ? query(collection(db, 'attendance'), orderBy('createdAt', 'desc'), limit(200))
      : query(collection(db, 'attendance'), where('supervisorUid', '==', uid));
    const histQ = adminUser
      ? query(collection(db, 'assignmentHistory'), orderBy('assignedAt', 'desc'), limit(200))
      : query(collection(db, 'assignmentHistory'), where('supervisorUid', '==', uid));
    const actLogQ = adminUser
      ? query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(100))
      : query(collection(db, 'activityLogs'), where('supervisorUid', '==', uid));
    const legacyActQ = adminUser
      ? query(collection(db, 'activities'), orderBy('createdAt', 'desc'), limit(80))
      : query(collection(db, 'activities'), where('supervisorUid', '==', uid));
    const ntQ = adminUser
      ? query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(120))
      : query(collection(db, 'notifications'), where('recipientUid', '==', uid));
    const settingsRef = doc(db, 'settings', 'system');

    const toRows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    let initialLoaded = 0;
    const expectedCount = adminUser ? 16 : 13;
    const markLoaded = () => {
      initialLoaded += 1;
      if (initialLoaded >= expectedCount) {
        setReadyKey(currentSyncKey);
        setSyncError('');
      }
    };
    const onSnapErr = (path) => (err) => {
      const msg = reportFirestoreError(err, OperationType.LIST, path);
      setSyncError(msg);
      setReadyKey(currentSyncKey);
    };

    const unsubs = [
      onSnapshot(svQ, (s) => { setRawSupervisors(toRows(s)); markLoaded(); }, onSnapErr('supervisors')),
      onSnapshot(tcQ, (s) => { setRawTeachers(toRows(s)); markLoaded(); }, onSnapErr('teachers')),
      onSnapshot(grQ, (s) => { setRawGroups(toRows(s)); markLoaded(); }, onSnapErr('groups')),
      onSnapshot(tpQ, (s) => { setRawTopics(toRows(s)); markLoaded(); }, onSnapErr('topics')),
      onSnapshot(stQ, (s) => { setRawStudents(toRows(s)); markLoaded(); }, onSnapErr('students')),
      onSnapshot(apQ, (s) => { setRawApplications(toRows(s)); markLoaded(); }, onSnapErr('applications')),
      onSnapshot(docQ, (s) => { setRawDocuments(toRows(s)); markLoaded(); }, onSnapErr('documents')),
      onSnapshot(cmQ, (s) => { setRawComments(toRows(s)); markLoaded(); }, onSnapErr('comments')),
      onSnapshot(attQ, (s) => { setRawAttendance(toRows(s)); markLoaded(); }, onSnapErr('attendance')),
      onSnapshot(histQ, (s) => { setRawHistory(toRows(s)); markLoaded(); }, onSnapErr('assignmentHistory')),
      onSnapshot(actLogQ, (s) => { setRawActivityLogs(toRows(s)); markLoaded(); }, onSnapErr('activityLogs')),
      onSnapshot(legacyActQ, (s) => { setRawLegacyActivities(toRows(s)); markLoaded(); }, onSnapErr('activities')),
      onSnapshot(ntQ, (s) => { setRawNotifications(toRows(s)); markLoaded(); }, onSnapErr('notifications')),
      onSnapshot(settingsRef, (s) => {
        setRawSettings(s.exists() ? { id: s.id, ...s.data() } : null);
      }, onSnapErr('settings/system')),
    ];

    if (adminUser) {
      unsubs.push(
        onSnapshot(collection(db, 'admins'), (s) => { setRawAdmins(toRows(s)); markLoaded(); }, onSnapErr('admins')),
        onSnapshot(collection(db, 'invites'), (s) => { setRawInvites(toRows(s)); markLoaded(); }, onSnapErr('invites')),
        onSnapshot(
          query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(300)),
          (s) => { setRawAuditLogs(toRows(s)); markLoaded(); },
          onSnapErr('auditLogs'),
        ),
      );
    }

    return () => unsubs.forEach((u) => u());
  }, [currentSyncKey, profile?.role, user?.uid]);

  useEffect(() => {
    if (!db || !user || !profile || profile.role === 'student') return undefined;
    let active = true;
    const adminUser = isAdminRole(profile.role);

    rawSupervisors.forEach((sv) => {
      if (!adminUser && sv.profileUid !== user.uid) return;
      if (svFetchedRef.current.has(sv.id)) return;
      svFetchedRef.current.add(sv.id);
      getDoc(doc(db, 'supervisors', sv.id, 'private', 'contact'))
        .then((snap) => {
          if (active && snap.exists()) {
            setSvContacts((prev) => ({ ...prev, [sv.id]: snap.data() }));
          }
        })
        .catch(() => {
          svFetchedRef.current.delete(sv.id);
        });
    });

    if (adminUser) {
      rawStudents.forEach((st) => {
        if (stFetchedRef.current.has(st.id)) return;
        stFetchedRef.current.add(st.id);
        getDoc(doc(db, 'students', st.id, 'private', 'contact'))
          .then((snap) => {
            if (active && snap.exists()) {
              setStContacts((prev) => ({ ...prev, [st.id]: snap.data() }));
            }
          })
          .catch(() => {
            stFetchedRef.current.delete(st.id);
          });
      });
    }

    return () => { active = false; };
  }, [user, profile, rawSupervisors, rawStudents]);

  const data = useMemo(() => buildMappedData({
    rawAdmins,
    rawInvites,
    rawSupervisors,
    rawTeachers,
    rawGroups,
    rawStudents,
    rawTopics,
    rawApplications,
    rawDocuments,
    rawComments,
    rawAttendance,
    rawHistory,
    rawAuditLogs,
    rawActivityLogs,
    rawLegacyActivities,
    rawNotifications,
    rawSettings,
    svContacts,
    stContacts,
    userId: user?.uid || '',
    adminUser: isAdminRole(profile?.role),
  }), [
    rawAdmins,
    rawInvites,
    rawSupervisors,
    rawTeachers,
    rawGroups,
    rawStudents,
    rawTopics,
    rawApplications,
    rawDocuments,
    rawComments,
    rawAttendance,
    rawHistory,
    rawAuditLogs,
    rawActivityLogs,
    rawLegacyActivities,
    rawNotifications,
    rawSettings,
    svContacts,
    stContacts,
    user?.uid,
    profile?.role,
  ]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const dataLoading = Boolean(currentSyncKey && readyKey !== currentSyncKey);

  const signInWithGoogle = useCallback(async () => {
    if (!auth) return false;
    try {
      setAuthError('');
      await signInWithPopup(auth, googleProvider);
      return true;
    } catch (error) {
      if (error?.code === 'auth/popup-closed-by-user') return false;
      toast('Google orqali kirishda xatolik yuz berdi.', 'error');
      return false;
    }
  }, [toast]);

  const signInWithEmail = useCallback(async (email, password) => {
    if (!auth) return false;
    try {
      setAuthError('');
      await signInWithEmailAndPassword(auth, normalizeEmail(email), password);
      return true;
    } catch (error) {
      if (error?.code === 'auth/operation-not-allowed') {
        toast('Firebase Console’da Email/Parol orqali kirish yoqilmagan. Google orqali kiring.', 'error');
      } else if (error?.code === 'auth/invalid-credential' || error?.code === 'auth/wrong-password' || error?.code === 'auth/user-not-found') {
        toast('Elektron pochta yoki parol noto‘g‘ri.', 'error');
      } else if (error?.code === 'auth/user-disabled') {
        toast('Sizning hisobingiz bloklangan.', 'error');
      } else {
        toast('Kirishda xatolik yuz berdi.', 'error');
      }
      return false;
    }
  }, [toast]);

  const sendPasswordReset = useCallback(async (email) => {
    if (!auth) return false;
    const clean = normalizeEmail(email);
    if (!clean.includes('@')) {
      toast('Yaroqli elektron pochta manzilini kiriting.', 'error');
      return false;
    }
    try {
      await sendPasswordResetEmail(auth, clean);
      toast('Parolni tiklash havolasi pochtangizga yuborildi.');
      return true;
    } catch (err) {
      toast(`Parolni tiklashda xatolik: ${err?.message || 'Firebase Auth'}`, 'error');
      return false;
    }
  }, [toast]);

  const bootstrapFirstSuperAdmin = useCallback(async ({ bootstrapKey, fullName, university }) => {
    if (!functions || !user) return false;
    const cleanKey = String(bootstrapKey || '').trim();
    if (!cleanKey) {
      toast('Boshlang‘ich Super Admin kalitini kiriting.', 'error');
      return false;
    }
    try {
      const fn = httpsCallable(functions, 'bootstrapSuperAdmin');
      await fn({ bootstrapKey: cleanKey, fullName, university });
      await user.getIdToken(true);
      authEpochRef.current += 1;
      await resolveUserProfile(user, authEpochRef.current);
      toast('Birinchi Super Admin muvaffaqiyatli faollashtirildi.');
      return true;
    } catch (err) {
      toast(err?.message || 'Super Admin faollashtirishda xatolik yuz berdi.', 'error');
      return false;
    }
  }, [user, toast, resolveUserProfile]);

  const signOut = useCallback(async () => {
    if (auth) await fbSignOut(auth);
    setUser(null);
    setProfile(null);
    setAuthError('');
    setSyncError('');
    dataRef.current = EMPTY_DATA;
    toast('Tizimdan chiqdingiz.', 'info');
  }, [toast]);

  const completePasswordChange = useCallback(async (tempPasscode, newPin) => {
    if (!db || !user || !profile) return false;
    if (profile.inviteId) {
      let invSnap;
      try {
        invSnap = await getDoc(doc(db, 'invites', profile.inviteId));
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `invites/${profile.inviteId}`);
        return false;
      }
      if (!invSnap.exists()) {
        toast('Taklifnoma topilmadi.', 'error');
        return false;
      }
      const valid = await verifySecretHash(String(tempPasscode || '').trim(), invSnap.data().tempCodeHash);
      if (!valid) {
        toast('Administrator bergan vaqtinchalik kod noto‘g‘ri.', 'error');
        return false;
      }
    }

    const pinHash = await hashSecretWithSalt(newPin);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        pinHash,
        mustChangePassword: false,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) => (prev ? { ...prev, pinHash, mustChangePassword: false } : prev));
      toast('Portal xavfsizlik PIN kodi muvaffaqiyatli o‘rnatildi.');
      return true;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      return false;
    }
  }, [user, profile, toast]);

  const refresh = useCallback(async () => {
    if (!user) return;
    authEpochRef.current += 1;
    await resolveUserProfile(user, authEpochRef.current);
  }, [user, resolveUserProfile]);

  const retrySync = useCallback(() => {
    setSyncError('');
    setSyncNonce((n) => n + 1);
  }, []);

  const run = useCallback(async (action, payload) => {
    const actor = {
      uid: user?.uid || '',
      name: profile?.fullName || user?.displayName || 'Administrator',
      role: profile?.role || 'supervisor',
    };
    try {
      const result = await action(dataRef.current, payload, actor);
      if (result?.error) {
        toast(result.error, 'error');
        return false;
      }
      if (result?.message) toast(result.message);
      if (result?.student?.id && result?.email) {
        setStContacts((prev) => ({
          ...prev,
          [result.student.id]: {
            email: result.email,
            phone: payload?.form?.phone ?? payload?.phone ?? prev[result.student.id]?.phone ?? '',
          },
        }));
      }
      if (result?.supervisor?.id && result?.email) {
        setSvContacts((prev) => ({ ...prev, [result.supervisor.id]: { email: result.email, phone: '' } }));
      }
      return result || true;
    } catch (err) {
      toast(err?.message || 'Amaliyotni bajarishda kutilmagan xatolik.', 'error');
      return false;
    }
  }, [user, profile, toast]);

  const updatePrefs = useCallback((patch) => {
    if (typeof patch.dark === 'boolean') setDark(patch.dark);
  }, []);

  const value = useMemo(() => {
    const role = profile?.role || 'supervisor';
    const isAdmin = isAdminRole(role);
    const isSuperAdmin = isSuperAdminRole(role);
    const supervisor = data.supervisors.find((s) => s.profileId === profile?.uid || s.id === profile?.targetId) || null;
    const student = data.students[0] || null;

    const me = profile
      ? isSuperAdmin
        ? { key: profile.uid, name: profile.fullName, subtitle: 'Super Admin' }
        : isAdmin
          ? { key: profile.uid, name: profile.fullName, subtitle: 'Administrator' }
          : role === 'supervisor'
            ? { key: profile.uid, name: supervisor?.name || profile.fullName, subtitle: supervisor ? `${supervisor.title}, ${supervisor.university}` : 'Ilmiy rahbar' }
            : { key: profile.uid, name: profile.fullName, subtitle: 'Talaba' }
      : { key: '', name: '', subtitle: '' };

    const visibleStudents = isAdmin
      ? data.students
      : role === 'supervisor' && supervisor
        ? data.students.filter((s) => s.supervisorId === supervisor.id)
        : [];

    return {
      isConfigured: isFirebaseConfigured,
      systemInitialized,
      loading,
      dataLoading,
      syncError,
      isOnline,
      retrySync,
      session: user,
      profile,
      authError,
      data,
      prefs: { dark },
      role,
      isAdmin,
      isSuperAdmin,
      me,
      student,
      supervisor,
      visibleStudents,
      run,
      refresh,
      signIn: signInWithGoogle,
      signInWithEmail,
      sendPasswordReset,
      bootstrapFirstSuperAdmin,
      signOut,
      completePasswordChange,
      toast,
      toasts,
      dismissToast,
      updatePrefs,
    };
  }, [
    systemInitialized, loading, dataLoading, syncError, isOnline, retrySync, user, profile, authError, data, dark,
    run, refresh, signInWithGoogle, signInWithEmail, sendPasswordReset, bootstrapFirstSuperAdmin, signOut, completePasswordChange,
    toast, toasts, dismissToast, updatePrefs,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
