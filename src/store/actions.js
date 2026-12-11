import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { MIN_ORIGINALITY, STAGES } from '../constants/thesis.js';
import {
  auth,
  commitOperationsInChunks,
  createFirestoreId,
  db,
  defaultStages,
  deleteFromStorage,
  functions,
  generateTempPasscode,
  getFileTypeExt,
  handleFirestoreError,
  httpsCallable,
  inviteIdForEmail,
  isAdminRole,
  isSuperAdminRole,
  normalizeEmail,
  OperationType,
  resolveStorageDownloadUrl,
  sendPasswordResetEmail,
  sha256Hex,
  uploadDocumentToStorage,
  validateDocumentFile,
} from '../lib/firebase.js';
import { currentStageIndex, isCompleted, supervisorLoad } from '../utils/helpers.js';

const fail = (error) => ({ error });
const ok = (message, extra = {}) => ({ ok: true, message, ...extra });

const buildActivity = ({ type, text, studentId = null, studentUid = null, supervisorUid = null, actorUid }) => ({
  type,
  text: String(text).slice(0, 390),
  studentId,
  studentUid,
  supervisorUid,
  actorUid,
  createdAt: serverTimestamp(),
});

const buildAuditLog = ({ action, entityType, entityId, actor, summary, metadata = null }) => ({
  action: String(action).slice(0, 80),
  entityType,
  entityId: String(entityId).slice(0, 128),
  actorUid: actor?.uid || 'system',
  actorName: String(actor?.name || 'Administrator').slice(0, 160),
  actorRole: ['super_admin', 'admin', 'supervisor', 'student'].includes(actor?.role) ? actor.role : 'admin',
  summary: String(summary).slice(0, 500),
  metadata,
  createdAt: serverTimestamp(),
});

const buildNotification = ({ recipientUid = null, recipientRole, studentId = null, dedupeKey = null, text }) => ({
  recipientUid,
  recipientRole,
  studentId,
  dedupeKey: dedupeKey ? String(dedupeKey).slice(0, 160) : null,
  text: String(text).slice(0, 390),
  read: false,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
});

const hasUnreadDuplicate = (state, recipientUid, recipientRole, dedupeKey) => {
  if (!dedupeKey || !Array.isArray(state?.notifications)) return false;
  return state.notifications.some(
    (n) => !n.read && n.dedupeKey === dedupeKey && (recipientUid ? n.to === recipientUid : n.to === recipientRole),
  );
};

const addActivityToBatch = (batch, payload) => {
  batch.set(doc(db, 'activityLogs', createFirestoreId('act')), buildActivity(payload));
};

const addAuditToBatch = (batch, payload) => {
  batch.set(doc(db, 'auditLogs', createFirestoreId('aud')), buildAuditLog(payload));
};

const addNotificationToBatch = (batch, state, payload) => {
  if (hasUnreadDuplicate(state, payload.recipientUid, payload.recipientRole, payload.dedupeKey)) return;
  batch.set(doc(db, 'notifications', createFirestoreId('ntf')), buildNotification(payload));
};

export async function saveTopic(state, { id, form }, actor) {
  const title = (form.title || '').trim();
  const description = (form.description || '').trim();
  if (title.length < 15) return fail('Mavzu nomi kamida 15 ta belgidan iborat bo‘lishi kerak.');
  if (title.length > 240) return fail('Mavzu nomi 240 ta belgidan oshmasligi kerak.');
  if (state.topics.some((t) => t.id !== id && t.title.toLowerCase() === title.toLowerCase())) {
    return fail('Bunday nomli mavzu bazada mavjud.');
  }
  const sv = state.supervisors.find((s) => s.id === form.supervisorId);
  if (!sv) return fail('Ilmiy rahbarni tanlang.');
  if (description.length < 20) return fail('Mavzu tavsifi kamida 20 ta belgidan iborat bo‘lishi kerak.');
  if (description.length > 1000) return fail('Mavzu tavsifi 1000 ta belgidan oshmasligi kerak.');

  const batch = writeBatch(db);

  if (id) {
    const existing = state.topics.find((t) => t.id === id);
    if (!existing) return fail('Mavzu topilmadi.');
    if (existing.status === 'archived') {
      return fail('Arxivlangan mavzuni tahrirlashdan oldin uni tiklang.');
    }
    if (existing.status !== 'free' && (existing.type !== form.type || existing.supervisorId !== sv.id)) {
      return fail('Band yoki tasdiqlangan mavzuning darajasi va rahbarini o‘zgartirib bo‘lmaydi.');
    }
    batch.update(doc(db, 'topics', id), {
      title,
      description,
      category: form.category,
      type: form.type,
      supervisorId: sv.id,
      supervisorUid: sv.profileId || null,
      updatedAt: serverTimestamp(),
    });
    addActivityToBatch(batch, {
      type: 'edit',
      text: `Mavzu tahrirlandi: “${title}”.`,
      actorUid: actor.uid,
    });
    addAuditToBatch(batch, {
      action: 'topic_updated',
      entityType: 'topic',
      entityId: id,
      actor,
      summary: `Mavzu tahrirlandi: “${title}”.`,
      metadata: { category: form.category, type: form.type, supervisorId: sv.id },
    });
    try {
      await batch.commit();
      return ok('Mavzu muvaffaqiyatli yangilandi.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `topics/${id}`);
      return fail('Mavzuni yangilashda xatolik.');
    }
  }

  const topicId = createFirestoreId('top');
  batch.set(doc(db, 'topics', topicId), {
    title,
    description,
    category: form.category,
    type: form.type,
    supervisorId: sv.id,
    supervisorUid: sv.profileId || null,
    status: 'free',
    studentId: null,
    studentUid: null,
    currentAssignmentId: null,
    archivedAt: null,
    archivedByUid: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `Yangi mavzu qo‘shildi: “${title}”.`,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'topic_created',
    entityType: 'topic',
    entityId: topicId,
    actor,
    summary: `Yangi mavzu qo‘shildi: “${title}”.`,
    metadata: { category: form.category, type: form.type, supervisorId: sv.id },
  });

  try {
    await batch.commit();
    return ok('Yangi mavzu bazaga qo‘shildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `topics/${topicId}`);
    return fail('Mavzu yaratishda xatolik.');
  }
}

export async function archiveTopic(state, { id }, actor) {
  const topic = state.topics.find((t) => t.id === id);
  if (!topic) return fail('Mavzu topilmadi.');
  if (topic.status !== 'free') {
    return fail('Faqat bo‘sh mavzuni arxivlash mumkin. Avval biriktirish yoki arizani hal qiling.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'topics', id), {
    status: 'archived',
    archivedAt: serverTimestamp(),
    archivedByUid: actor.uid,
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `Mavzu arxivlandi: “${topic.title}”.`,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'topic_archived',
    entityType: 'topic',
    entityId: id,
    actor,
    summary: `Mavzu arxivlandi: “${topic.title}”.`,
  });

  try {
    await batch.commit();
    return ok('Mavzu arxivga o‘tkazildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `topics/${id}`);
    return fail('Mavzuni arxivlashda xatolik.');
  }
}

export async function restoreTopic(state, { id }, actor) {
  const topic = state.topics.find((t) => t.id === id);
  if (!topic) return fail('Mavzu topilmadi.');
  if (topic.status !== 'archived') return fail('Bu mavzu arxivda emas.');

  const batch = writeBatch(db);
  batch.update(doc(db, 'topics', id), {
    status: 'free',
    archivedAt: null,
    archivedByUid: null,
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `Mavzu arxivdan tiklandi: “${topic.title}”.`,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'topic_restored',
    entityType: 'topic',
    entityId: id,
    actor,
    summary: `Mavzu arxivdan tiklandi: “${topic.title}”.`,
  });

  try {
    await batch.commit();
    return ok('Mavzu katalogga qayta tiklandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `topics/${id}`);
    return fail('Mavzuni tiklashda xatolik.');
  }
}

export async function deleteTopic(state, { id }, actor) {
  const topic = state.topics.find((t) => t.id === id);
  if (!topic) return fail('Mavzu topilmadi.');
  if (topic.status === 'approved') return fail('Tasdiqlangan mavzuni o‘chirishdan oldin biriktirishni bekor qiling.');

  const ops = [];
  const pendingApps = state.applications.filter((a) => a.topicId === id && a.status === 'pending');
  pendingApps.forEach((app) => {
    ops.push({
      type: 'update',
      ref: doc(db, 'applications', app.id),
      data: { status: 'rejected', updatedAt: serverTimestamp() },
    });
    if (app.studentUid) {
      ops.push({
        type: 'set',
        ref: doc(db, 'notifications', createFirestoreId('ntf')),
        data: buildNotification({
          recipientUid: app.studentUid,
          recipientRole: 'student',
          studentId: app.studentId,
          dedupeKey: `topic_deleted_${id}_${app.studentId}`,
          text: `“${topic.title}” mavzusi o‘chirilgani sababli arizangiz rad etildi.`,
        }),
      });
    }
  });

  ops.push({ type: 'delete', ref: doc(db, 'topics', id) });
  ops.push({
    type: 'set',
    ref: doc(db, 'activityLogs', createFirestoreId('act')),
    data: buildActivity({
      type: 'edit',
      text: `Mavzu o‘chirildi: “${topic.title}”.`,
      actorUid: actor.uid,
    }),
  });
  ops.push({
    type: 'set',
    ref: doc(db, 'auditLogs', createFirestoreId('aud')),
    data: buildAuditLog({
      action: 'topic_deleted',
      entityType: 'topic',
      entityId: id,
      actor,
      summary: `Mavzu o‘chirildi: “${topic.title}”.`,
    }),
  });

  try {
    await commitOperationsInChunks(ops);
    return ok('Mavzu o‘chirildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `topics/${id}`);
    return fail('Mavzuni o‘chirishda xatolik.');
  }
}

/**
 * Transactionally assigns a topic to a student, guaranteeing zero race conditions
 * and strict backend quota & status enforcement.
 */
export async function assignTopic(state, { topicId, studentId }, actor) {
  const assignmentId = createFirestoreId('asg');
  const fallbackLoad = (svId) => supervisorLoad(state, svId);
  let assignedMeta = null;

  try {
    await runTransaction(db, async (tx) => {
      const topicRef = doc(db, 'topics', topicId);
      const studentRef = doc(db, 'students', studentId);
      const [topicSnap, studentSnap] = await Promise.all([tx.get(topicRef), tx.get(studentRef)]);

      if (!topicSnap.exists() || !studentSnap.exists()) {
        throw new Error('VALIDATION:Mavzu yoki talaba bazadan topilmadi.');
      }

      const topic = topicSnap.data();
      const student = studentSnap.data();

      if (topic.status !== 'free') {
        throw new Error('VALIDATION:Bu mavzu allaqachon band qilingan, tasdiqlangan yoki arxivlangan.');
      }
      if (student.isActive === false) {
        throw new Error('VALIDATION:Bloklangan talabaga mavzu biriktirib bo‘lmaydi.');
      }
      if (student.topicId) {
        throw new Error('VALIDATION:Bu talabaga allaqachon boshqa mavzu biriktirilgan.');
      }
      if (student.type !== topic.type) {
        throw new Error('VALIDATION:Talaba va mavzu darajasi mos emas.');
      }

      const svRef = doc(db, 'supervisors', topic.supervisorId);
      const svSnap = await tx.get(svRef);
      if (!svSnap.exists()) {
        throw new Error('VALIDATION:Ilmiy rahbar topilmadi.');
      }

      const sv = svSnap.data();
      const currentLoad = typeof sv.activeCount === 'number'
        ? Math.max(sv.activeCount, fallbackLoad(svSnap.id))
        : fallbackLoad(svSnap.id);
      const quota = Number(sv.quota || 5);
      if (currentLoad >= quota) {
        throw new Error('VALIDATION:Ilmiy rahbar kvotasi to‘lgan.');
      }

      const nowIso = new Date().toISOString();
      const nextStages = (Array.isArray(student.stages) && student.stages.length === 7 ? student.stages : defaultStages()).map((st, idx) => {
        if (idx === 0) return { ...st, status: 'approved', approvedAt: nowIso };
        if (idx === 1 && st.status === 'pending') return { ...st, status: 'active' };
        return st;
      });

      tx.update(topicRef, {
        status: 'approved',
        studentId,
        studentUid: student.profileUid || null,
        supervisorUid: sv.profileUid || null,
        currentAssignmentId: assignmentId,
        updatedAt: serverTimestamp(),
      });
      tx.update(studentRef, {
        topicId,
        supervisorId: svSnap.id,
        supervisorUid: sv.profileUid || null,
        currentAssignmentId: assignmentId,
        progress: Math.max(Number(student.progress || 0), 14),
        stages: nextStages,
        updatedAt: serverTimestamp(),
      });
      tx.update(svRef, {
        activeCount: currentLoad + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'assignmentHistory', assignmentId), {
        studentId,
        studentUid: student.profileUid || null,
        studentName: student.name,
        topicId,
        topicTitle: topic.title,
        supervisorId: svSnap.id,
        supervisorUid: sv.profileUid || null,
        supervisorName: sv.name,
        status: 'active',
        assignedAt: serverTimestamp(),
        assignedByUid: actor.uid,
        unassignedAt: null,
        unassignedByUid: null,
        cancelReason: null,
        finalProgress: null,
        finalOriginality: null,
        stagesSnapshot: null,
        documentsCount: 0,
        commentsCount: 0,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'activityLogs', createFirestoreId('act')), buildActivity({
        type: 'approve',
        text: `${student.name}ga mavzu biriktirildi: “${topic.title}”.`,
        studentId,
        studentUid: student.profileUid || null,
        supervisorUid: sv.profileUid || null,
        actorUid: actor.uid,
      }));
      tx.set(doc(db, 'auditLogs', createFirestoreId('aud')), buildAuditLog({
        action: 'topic_assigned',
        entityType: 'assignment',
        entityId: assignmentId,
        actor,
        summary: `${student.name}ga “${topic.title}” mavzusi biriktirildi.`,
        metadata: { topicId, studentId, supervisorId: svSnap.id },
      }));

      if (student.profileUid) {
        tx.set(doc(db, 'notifications', createFirestoreId('ntf')), buildNotification({
          recipientUid: student.profileUid,
          recipientRole: 'student',
          studentId,
          dedupeKey: `assigned_${assignmentId}`,
          text: `Sizga “${topic.title}” mavzusi biriktirildi.`,
        }));
      }
      if (sv.profileUid) {
        tx.set(doc(db, 'notifications', createFirestoreId('ntf')), buildNotification({
          recipientUid: sv.profileUid,
          recipientRole: 'supervisor',
          studentId,
          dedupeKey: `sv_assigned_${assignmentId}`,
          text: `${student.name} sizning rahbarligingizga biriktirildi.`,
        }));
      }

      assignedMeta = { studentId, topicId };
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('VALIDATION:')) {
      return fail(err.message.replace('VALIDATION:', ''));
    }
    handleFirestoreError(err, OperationType.WRITE, `topics/${topicId}`);
    return fail('Mavzuni biriktirishda xatolik.');
  }

  // Reject any stale pending applications of the newly assigned student safely in chunks
  if (assignedMeta) {
    const pendingOps = [];
    state.applications
      .filter((a) => a.studentId === studentId && a.status === 'pending')
      .forEach((a) => {
        pendingOps.push({
          type: 'update',
          ref: doc(db, 'applications', a.id),
          data: { status: 'rejected', updatedAt: serverTimestamp() },
        });
        if (a.topicId && a.topicId !== topicId) {
          pendingOps.push({
            type: 'update',
            ref: doc(db, 'topics', a.topicId),
            data: { status: 'free', studentId: null, studentUid: null, updatedAt: serverTimestamp() },
          });
        }
      });
    if (pendingOps.length) {
      await commitOperationsInChunks(pendingOps).catch(() => null);
    }
  }

  return ok('Mavzu talabaga xavfsiz tranzaksiya orqali biriktirildi.');
}

/**
 * Cancels a topic assignment without permanently deleting student documents or supervisor feedback.
 * Preserves complete assignment history and archives documents/comments safely.
 */
export async function unassignTopic(state, { id, reason = '' }, actor) {
  const topicSnapCheck = state.topics.find((t) => t.id === id);
  if (!topicSnapCheck) return fail('Mavzu topilmadi.');

  const candidateStudentId = topicSnapCheck.studentId
    || state.students.find((s) => s.topicId === id)?.id
    || null;

  let docsSnap = null;
  let cmSnap = null;
  if (candidateStudentId) {
    try {
      [docsSnap, cmSnap] = await Promise.all([
        getDocs(query(collection(db, 'documents'), where('studentId', '==', candidateStudentId))),
        getDocs(query(collection(db, 'comments'), where('studentId', '==', candidateStudentId))),
      ]);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'documents');
      return fail('Talaba hujjatlari va izohlarini tekshirishda xatolik.');
    }
  }

  const activeDocs = docsSnap ? docsSnap.docs.filter((d) => !d.data().isArchived) : [];
  const activeComments = cmSnap ? cmSnap.docs.filter((c) => !c.data().isArchived) : [];
  const fallbackAssignmentId = createFirestoreId('asg');
  let resolvedAssignmentId = null;

  try {
    await runTransaction(db, async (tx) => {
      const topicRef = doc(db, 'topics', id);
      const topicSnap = await tx.get(topicRef);
      if (!topicSnap.exists()) {
        throw new Error('VALIDATION:Mavzu topilmadi.');
      }
      const topic = topicSnap.data();

      const studentId = topic.studentId || candidateStudentId;
      let studentSnap = null;
      let svSnap = null;

      if (studentId) {
        studentSnap = await tx.get(doc(db, 'students', studentId));
      }
      const student = studentSnap?.exists() ? studentSnap.data() : null;
      const svId = student?.supervisorId || topic.supervisorId;
      if (svId) {
        svSnap = await tx.get(doc(db, 'supervisors', svId));
      }

      const historyId = student?.currentAssignmentId || topic.currentAssignmentId || fallbackAssignmentId;
      resolvedAssignmentId = historyId;
      const histRef = doc(db, 'assignmentHistory', historyId);
      const histSnap = await tx.get(histRef);

      tx.update(topicRef, {
        status: 'free',
        studentId: null,
        studentUid: null,
        currentAssignmentId: null,
        updatedAt: serverTimestamp(),
      });

      if (student && studentId) {
        tx.update(doc(db, 'students', studentId), {
          topicId: null,
          supervisorId: null,
          supervisorUid: null,
          currentAssignmentId: null,
          progress: 0,
          originality: null,
          stages: defaultStages(),
          updatedAt: serverTimestamp(),
        });

        if (svSnap?.exists()) {
          const sv = svSnap.data();
          const baseLoad = typeof sv.activeCount === 'number' ? sv.activeCount : supervisorLoad(state, svSnap.id);
          tx.update(doc(db, 'supervisors', svSnap.id), {
            activeCount: Math.max(0, baseLoad - 1),
            updatedAt: serverTimestamp(),
          });
        }

        const cancelText = String(reason || '').trim().slice(0, 500) || 'Administrator tomonidan biriktirish bekor qilindi.';
        if (histSnap.exists()) {
          tx.update(histRef, {
            status: 'cancelled',
            unassignedAt: serverTimestamp(),
            unassignedByUid: actor.uid,
            cancelReason: cancelText,
            finalProgress: Number(student.progress || 0),
            finalOriginality: student.originality ?? null,
            stagesSnapshot: Array.isArray(student.stages) && student.stages.length === 7 ? student.stages : defaultStages(),
            documentsCount: activeDocs.length,
            commentsCount: activeComments.length,
            updatedAt: serverTimestamp(),
          });
        } else {
          const svName = svSnap?.exists() ? svSnap.data().name : 'Ilmiy rahbar';
          tx.set(histRef, {
            studentId,
            studentUid: student.profileUid || null,
            studentName: student.name,
            topicId: id,
            topicTitle: topic.title,
            supervisorId: svId,
            supervisorUid: student.supervisorUid || null,
            supervisorName: svName,
            status: 'cancelled',
            assignedAt: student.createdAt || serverTimestamp(),
            assignedByUid: actor.uid,
            unassignedAt: serverTimestamp(),
            unassignedByUid: actor.uid,
            cancelReason: cancelText,
            finalProgress: Number(student.progress || 0),
            finalOriginality: student.originality ?? null,
            stagesSnapshot: Array.isArray(student.stages) && student.stages.length === 7 ? student.stages : defaultStages(),
            documentsCount: activeDocs.length,
            commentsCount: activeComments.length,
            updatedAt: serverTimestamp(),
          });
        }

        if (student.profileUid) {
          tx.set(doc(db, 'notifications', createFirestoreId('ntf')), buildNotification({
            recipientUid: student.profileUid,
            recipientRole: 'student',
            studentId,
            dedupeKey: `unassigned_${historyId}`,
            text: `“${topic.title}” mavzusi biriktirilishi bekor qilindi. Hujjatlar va izohlar tarixda saqlandi.`,
          }));
        }
      }

      tx.set(doc(db, 'activityLogs', createFirestoreId('act')), buildActivity({
        type: 'edit',
        text: `Mavzu biriktirilishi bekor qilindi (tarix saqlandi): “${topic.title}”.`,
        studentId: studentId || null,
        studentUid: student?.profileUid || null,
        actorUid: actor.uid,
      }));
      tx.set(doc(db, 'auditLogs', createFirestoreId('aud')), buildAuditLog({
        action: 'topic_unassigned',
        entityType: 'assignment',
        entityId: historyId,
        actor,
        summary: `Biriktirish bekor qilindi: “${topic.title}”. ${activeDocs.length} ta hujjat va ${activeComments.length} ta izoh arxivga saqlandi.`,
        metadata: { topicId: id, studentId, documentsPreserved: activeDocs.length, commentsPreserved: activeComments.length },
      }));
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('VALIDATION:')) {
      return fail(err.message.replace('VALIDATION:', ''));
    }
    handleFirestoreError(err, OperationType.WRITE, `topics/${id}`);
    return fail('Biriktirishni bekor qilishda xatolik.');
  }

  // Archive associated documents and supervisor comments without deleting them!
  const archiveOps = [];
  activeDocs.forEach((d) => {
    archiveOps.push({
      type: 'update',
      ref: d.ref,
      data: {
        isArchived: true,
        archivedAt: serverTimestamp(),
        assignmentId: d.data().assignmentId || resolvedAssignmentId,
      },
    });
  });
  activeComments.forEach((c) => {
    archiveOps.push({
      type: 'update',
      ref: c.ref,
      data: {
        isArchived: true,
        assignmentId: c.data().assignmentId || resolvedAssignmentId,
      },
    });
  });
  if (archiveOps.length) {
    await commitOperationsInChunks(archiveOps);
  }

  return ok('Biriktirish bekor qilindi. Barcha hujjatlar, rahbar izohlari va bosqich tarixi arxivda saqlandi.');
}

/**
 * Transactionally approves or rejects a topic application while verifying
 * student eligibility, active status, and supervisor quota on the server.
 */
export async function decideApplication(state, { id, approve }, actor) {
  const assignmentId = createFirestoreId('asg');
  let approvedMeta = null;

  try {
    await runTransaction(db, async (tx) => {
      const appRef = doc(db, 'applications', id);
      const appSnap = await tx.get(appRef);
      if (!appSnap.exists()) throw new Error('VALIDATION:Ariza topilmadi.');
      const app = appSnap.data();
      if (app.status !== 'pending') throw new Error('VALIDATION:Bu ariza allaqachon ko‘rib chiqilgan.');

      const studentRef = doc(db, 'students', app.studentId);
      const studentSnap = await tx.get(studentRef);
      if (!studentSnap.exists()) throw new Error('VALIDATION:Talaba topilmadi.');
      const student = studentSnap.data();

      let topicSnap = null;
      if (app.topicId) {
        topicSnap = await tx.get(doc(db, 'topics', app.topicId));
      }
      const topicTitle = topicSnap?.exists() ? topicSnap.data().title : (app.proposalTitle || 'Mavzu');

      if (!approve) {
        tx.update(appRef, { status: 'rejected', updatedAt: serverTimestamp() });
        if (app.topicId && topicSnap?.exists() && topicSnap.data().status === 'reserved') {
          tx.update(doc(db, 'topics', app.topicId), {
            status: 'free',
            studentId: null,
            studentUid: null,
            updatedAt: serverTimestamp(),
          });
        }
        tx.set(doc(db, 'activityLogs', createFirestoreId('act')), buildActivity({
          type: 'application',
          text: `${student.name}ning arizasi rad etildi: “${topicTitle}”.`,
          studentId: app.studentId,
          studentUid: student.profileUid || null,
          actorUid: actor.uid,
        }));
        tx.set(doc(db, 'auditLogs', createFirestoreId('aud')), buildAuditLog({
          action: 'application_rejected',
          entityType: 'application',
          entityId: id,
          actor,
          summary: `${student.name}ning arizasi rad etildi: “${topicTitle}”.`,
          metadata: { studentId: app.studentId, topicId: app.topicId || null },
        }));
        if (student.profileUid) {
          tx.set(doc(db, 'notifications', createFirestoreId('ntf')), buildNotification({
            recipientUid: student.profileUid,
            recipientRole: 'student',
            studentId: app.studentId,
            dedupeKey: `app_rejected_${id}`,
            text: `“${topicTitle}” bo‘yicha arizangiz rad etildi. Boshqa mavzu tanlashingiz mumkin.`,
          }));
        }
        return;
      }

      if (student.isActive === false) throw new Error('VALIDATION:Bloklangan talabaning arizasini tasdiqlab bo‘lmaydi.');
      if (student.topicId) throw new Error('VALIDATION:Talabaga allaqachon mavzu biriktirilgan.');

      const svRef = doc(db, 'supervisors', app.supervisorId);
      const svSnap = await tx.get(svRef);
      if (!svSnap.exists()) throw new Error('VALIDATION:Ilmiy rahbar topilmadi.');
      const sv = svSnap.data();

      const currentLoad = typeof sv.activeCount === 'number'
        ? Math.max(sv.activeCount, supervisorLoad(state, svSnap.id))
        : supervisorLoad(state, svSnap.id);
      if (currentLoad >= Number(sv.quota || 5)) {
        throw new Error('VALIDATION:Ilmiy rahbar kvotasi to‘lgan.');
      }

      let topicId = app.topicId;
      if (app.kind === 'proposal') {
        topicId = createFirestoreId('top');
        const rawDesc = (app.reason || '').trim();
        const description = rawDesc.length >= 20 ? rawDesc : `${rawDesc ? `${rawDesc} — ` : ''}Talaba tashabbusi bilan tasdiqlangan mavzu.`.slice(0, 1000);
        tx.set(doc(db, 'topics', topicId), {
          title: topicTitle,
          description,
          category: app.proposalCategory || 'Boshqa',
          type: student.type,
          supervisorId: svSnap.id,
          supervisorUid: sv.profileUid || null,
          status: 'approved',
          studentId: app.studentId,
          studentUid: student.profileUid || null,
          currentAssignmentId: assignmentId,
          archivedAt: null,
          archivedByUid: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        if (!topicSnap?.exists()) throw new Error('VALIDATION:Tanlangan mavzu bazadan topilmadi.');
        const tData = topicSnap.data();
        if (tData.status === 'approved' || tData.status === 'archived') {
          throw new Error('VALIDATION:Mavzu allaqachon boshqa talabaga biriktirilgan yoki arxivlangan.');
        }
        tx.update(doc(db, 'topics', topicId), {
          status: 'approved',
          studentId: app.studentId,
          studentUid: student.profileUid || null,
          supervisorUid: sv.profileUid || null,
          currentAssignmentId: assignmentId,
          updatedAt: serverTimestamp(),
        });
      }

      const nowIso = new Date().toISOString();
      const nextStages = (Array.isArray(student.stages) && student.stages.length === 7 ? student.stages : defaultStages()).map((st, idx) => {
        if (idx === 0) return { ...st, status: 'approved', approvedAt: nowIso };
        if (idx === 1 && st.status === 'pending') return { ...st, status: 'active' };
        return st;
      });

      tx.update(appRef, {
        status: 'approved',
        topicId,
        updatedAt: serverTimestamp(),
      });
      tx.update(studentRef, {
        topicId,
        supervisorId: svSnap.id,
        supervisorUid: sv.profileUid || null,
        currentAssignmentId: assignmentId,
        progress: Math.max(Number(student.progress || 0), 14),
        stages: nextStages,
        updatedAt: serverTimestamp(),
      });
      tx.update(svRef, {
        activeCount: currentLoad + 1,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'assignmentHistory', assignmentId), {
        studentId: app.studentId,
        studentUid: student.profileUid || null,
        studentName: student.name,
        topicId,
        topicTitle,
        supervisorId: svSnap.id,
        supervisorUid: sv.profileUid || null,
        supervisorName: sv.name,
        status: 'active',
        assignedAt: serverTimestamp(),
        assignedByUid: actor.uid,
        unassignedAt: null,
        unassignedByUid: null,
        cancelReason: null,
        finalProgress: null,
        finalOriginality: null,
        stagesSnapshot: null,
        documentsCount: 0,
        commentsCount: 0,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'activityLogs', createFirestoreId('act')), buildActivity({
        type: 'approve',
        text: `${student.name}ning arizasi tasdiqlandi: “${topicTitle}”.`,
        studentId: app.studentId,
        studentUid: student.profileUid || null,
        supervisorUid: sv.profileUid || null,
        actorUid: actor.uid,
      }));
      tx.set(doc(db, 'auditLogs', createFirestoreId('aud')), buildAuditLog({
        action: 'application_approved',
        entityType: 'application',
        entityId: id,
        actor,
        summary: `${student.name}ning arizasi tasdiqlandi: “${topicTitle}”.`,
        metadata: { studentId: app.studentId, topicId, assignmentId },
      }));

      if (student.profileUid) {
        tx.set(doc(db, 'notifications', createFirestoreId('ntf')), buildNotification({
          recipientUid: student.profileUid,
          recipientRole: 'student',
          studentId: app.studentId,
          dedupeKey: `app_approved_${id}`,
          text: `Tabriklaymiz! “${topicTitle}” mavzusi bo‘yicha arizangiz tasdiqlandi.`,
        }));
      }
      if (sv.profileUid) {
        tx.set(doc(db, 'notifications', createFirestoreId('ntf')), buildNotification({
          recipientUid: sv.profileUid,
          recipientRole: 'supervisor',
          studentId: app.studentId,
          dedupeKey: `sv_assigned_${assignmentId}`,
          text: `${student.name} sizning rahbarligingizga biriktirildi.`,
        }));
      }

      approvedMeta = { studentId: app.studentId, topicId, studentUid: student.profileUid || null };
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('VALIDATION:')) {
      return fail(err.message.replace('VALIDATION:', ''));
    }
    handleFirestoreError(err, OperationType.WRITE, `applications/${id}`);
    return fail('Arizani ko‘rib chiqishda xatolik.');
  }

  if (!approvedMeta) {
    return ok('Ariza rad etildi.');
  }

  // Safely close conflicting pending applications in chunks
  const competingOps = [];
  state.applications
    .filter((other) => other.id !== id && other.status === 'pending' && (other.studentId === approvedMeta.studentId || (approvedMeta.topicId && other.topicId === approvedMeta.topicId)))
    .forEach((other) => {
      competingOps.push({
        type: 'update',
        ref: doc(db, 'applications', other.id),
        data: { status: 'rejected', updatedAt: serverTimestamp() },
      });
      if (other.studentUid && other.studentUid !== approvedMeta.studentUid) {
        competingOps.push({
          type: 'set',
          ref: doc(db, 'notifications', createFirestoreId('ntf')),
          data: buildNotification({
            recipientUid: other.studentUid,
            recipientRole: 'student',
            studentId: other.studentId,
            dedupeKey: `competing_rejected_${other.id}`,
            text: 'Tanlangan mavzuga boshqa talaba tasdiqlangani uchun arizangiz rad etildi.',
          }),
        });
      }
    });
  if (competingOps.length) {
    await commitOperationsInChunks(competingOps).catch(() => null);
  }

  return ok('Ariza tasdiqlandi va mavzu biriktirildi.');
}

export async function approveStage(state, { studentId, comment }, actor) {
  const student = state.students.find((s) => s.id === studentId);
  if (!student || !student.topicId) return fail('Talaba yoki mavzu topilmadi.');
  if (isCompleted(student)) return fail('Barcha bosqichlar allaqachon tasdiqlangan.');

  const idx = currentStageIndex(student);
  const stageMeta = STAGES[idx];

  if (stageMeta.key === 'plagiarism') {
    const minOrig = MIN_ORIGINALITY[student.type];
    if (student.originality === null || student.originality < minOrig) {
      return fail(`Antiplagiat bosqichini tasdiqlash uchun originallik kamida ${minOrig}% bo‘lishi kerak.`);
    }
  }

  const nowIso = new Date().toISOString();
  const nextStages = student.stages.map((st, i) => {
    if (i === idx) return { ...st, status: 'approved', approvedAt: nowIso };
    if (i === idx + 1 && st.status === 'pending') return { ...st, status: 'active' };
    return st;
  });

  const minProgress = idx === 6 ? 100 : Math.min(99, Math.round(((idx + 1) / 7) * 100));
  const nextProgress = idx === 6 ? 100 : Math.max(student.progress || 0, minProgress);

  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), {
    stages: nextStages,
    progress: nextProgress,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'comments', createFirestoreId('cmt')), {
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    assignmentId: student.currentAssignmentId || null,
    isArchived: false,
    authorUid: actor.uid,
    author: actor.name,
    kind: 'approve',
    stageKey: stageMeta.key,
    text: (comment || '').trim() || `${stageMeta.title} bosqichi tasdiqlandi.`,
    createdAt: serverTimestamp(),
  });

  if (idx === 6 && student.currentAssignmentId && isAdminRole(actor.role)) {
    batch.update(doc(db, 'assignmentHistory', student.currentAssignmentId), {
      status: 'completed',
      finalProgress: 100,
      finalOriginality: student.originality ?? null,
      stagesSnapshot: nextStages,
      updatedAt: serverTimestamp(),
    });
  }

  addActivityToBatch(batch, {
    type: 'approve',
    text: `${student.name}: “${stageMeta.title}” bosqichi tasdiqlandi.`,
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    actorUid: actor.uid,
  });

  addAuditToBatch(batch, {
    action: 'stage_approved',
    entityType: 'student',
    entityId: student.id,
    actor,
    summary: `${student.name}: “${stageMeta.title}” bosqichi tasdiqlandi (${nextProgress}%).`,
    metadata: { stageKey: stageMeta.key, progress: nextProgress },
  });

  if (student.profileId) {
    addNotificationToBatch(batch, state, {
      recipientUid: student.profileId,
      recipientRole: 'student',
      studentId: student.id,
      dedupeKey: `stage_approved_${student.id}_${stageMeta.key}`,
      text: `“${stageMeta.title}” bosqichingiz tasdiqlandi.`,
    });
  }

  try {
    await batch.commit();
    return ok('Bosqich muvaffaqiyatli tasdiqlandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${student.id}`);
    return fail('Bosqichni tasdiqlashda xatolik.');
  }
}

export async function requestRevision(state, { studentId, comment }, actor) {
  if (!comment?.trim()) return fail('Qayta ishlash sababini izohda yozing.');
  const student = state.students.find((s) => s.id === studentId);
  if (!student || !student.topicId) return fail('Talaba yoki mavzu topilmadi.');
  if (isCompleted(student)) return fail('Yakunlangan ishni qayta ishlashga yuborib bo‘lmaydi.');

  const idx = currentStageIndex(student);
  const stageMeta = STAGES[idx];
  const nextStages = student.stages.map((st, i) => (i === idx ? { ...st, status: 'revision' } : st));

  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), {
    stages: nextStages,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'comments', createFirestoreId('cmt')), {
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    assignmentId: student.currentAssignmentId || null,
    isArchived: false,
    authorUid: actor.uid,
    author: actor.name,
    kind: 'revision',
    stageKey: stageMeta.key,
    text: comment.trim().slice(0, 1000),
    createdAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'revision',
    text: `${student.name}: “${stageMeta.title}” bosqichi qayta ishlashga yuborildi.`,
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'stage_revision_requested',
    entityType: 'student',
    entityId: student.id,
    actor,
    summary: `${student.name}: “${stageMeta.title}” bosqichi qayta ishlashga qaytarildi.`,
    metadata: { stageKey: stageMeta.key },
  });
  if (student.profileId) {
    addNotificationToBatch(batch, state, {
      recipientUid: student.profileId,
      recipientRole: 'student',
      studentId: student.id,
      dedupeKey: `stage_revision_${student.id}_${stageMeta.key}_${Date.now()}`,
      text: `“${stageMeta.title}” bosqichi qayta ishlashga qaytarildi: ${comment.trim().slice(0, 160)}`,
    });
  }

  try {
    await batch.commit();
    return ok('Ish qayta ishlashga yuborildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${student.id}`);
    return fail('Qayta ishlashga yuborishda xatolik.');
  }
}

export async function updateMetrics(state, { studentId, progress, originality }, actor) {
  const student = state.students.find((s) => s.id === studentId);
  if (!student?.topicId) return fail('Talabaga mavzu biriktirilmagan.');
  const value = Number(progress);
  if (!Number.isFinite(value) || value < 0 || value > 100) return fail('Bajarilish foizi 0 dan 100 gacha bo‘lishi kerak.');
  if (isCompleted(student) && value !== 100) return fail('Yakunlangan ishning ko‘rsatkichi 100% bo‘lib qoladi.');
  if (!isCompleted(student) && value > 99) return fail('100% faqat barcha bosqichlar tasdiqlangach qo‘yiladi.');

  let score = null;
  if (originality !== '' && originality !== null && originality !== undefined) {
    score = Number(originality);
    if (!Number.isFinite(score) || score < 0 || score > 100) return fail('Originallik 0 dan 100 gacha bo‘lishi kerak.');
  }
  const antiplagiarism = student.stages.find((s) => s.key === 'plagiarism');
  if (antiplagiarism?.status === 'approved' && (score === null || score < MIN_ORIGINALITY[student.type])) {
    return fail(`Antiplagiat tasdiqlangan: originallik ${MIN_ORIGINALITY[student.type]}% dan past bo‘lishi mumkin emas.`);
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), {
    progress: Math.round(value),
    originality: score === null ? null : Math.round(score),
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `${student.name} ko‘rsatkichlari yangilandi (${Math.round(value)}%).`,
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'metrics_updated',
    entityType: 'student',
    entityId: student.id,
    actor,
    summary: `${student.name} ko‘rsatkichlari yangilandi: bajarilish ${Math.round(value)}%, originallik ${score === null ? '—' : `${Math.round(score)}%`}.`,
  });

  try {
    await batch.commit();
    return ok('Ko‘rsatkichlar saqlandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${student.id}`);
    return fail('Ko‘rsatkichlarni saqlashda xatolik.');
  }
}

export async function addComment(state, { studentId, comment }, actor) {
  if (!comment?.trim()) return fail('Izoh matnini yozing.');
  const student = state.students.find((s) => s.id === studentId);
  if (!student) return fail('Talaba topilmadi.');

  const stageMeta = STAGES[currentStageIndex(student)];
  const batch = writeBatch(db);
  batch.set(doc(db, 'comments', createFirestoreId('cmt')), {
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    assignmentId: student.currentAssignmentId || null,
    isArchived: false,
    authorUid: actor.uid,
    author: actor.name,
    kind: 'comment',
    stageKey: stageMeta.key,
    text: comment.trim().slice(0, 1000),
    createdAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'comment',
    text: `${actor.name} ${student.name}ning ishiga izoh qoldirdi.`,
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'comment_added',
    entityType: 'student',
    entityId: student.id,
    actor,
    summary: `${actor.name} ${student.name}ning “${stageMeta.title}” bosqichiga izoh qoldirdi.`,
  });
  if (student.profileId) {
    addNotificationToBatch(batch, state, {
      recipientUid: student.profileId,
      recipientRole: 'student',
      studentId: student.id,
      text: `${actor.name} yangi izoh qoldirdi: ${comment.trim().slice(0, 140)}`,
    });
  }

  try {
    await batch.commit();
    return ok('Izoh qo‘shildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'comments');
    return fail('Izoh qo‘shishda xatolik.');
  }
}

export async function setDeadline(state, { studentId, date }, actor) {
  const value = new Date(`${date}T18:00:00`);
  if (Number.isNaN(value.getTime())) return fail('Sanani to‘g‘ri kiriting.');
  const student = state.students.find((s) => s.id === studentId);
  if (!student) return fail('Talaba topilmadi.');

  const idx = currentStageIndex(student);
  const nextStages = student.stages.map((st, i) => (i === idx ? { ...st, deadline: value.toISOString() } : st));

  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), {
    stages: nextStages,
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `${student.name}: “${STAGES[idx].title}” muddati yangilandi.`,
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'deadline_updated',
    entityType: 'student',
    entityId: student.id,
    actor,
    summary: `${student.name}: “${STAGES[idx].title}” muddati ${date} ga o‘zgartirildi.`,
  });

  try {
    await batch.commit();
    return ok('Bosqich muddati yangilandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${student.id}`);
    return fail('Muddatni yangilashda xatolik.');
  }
}

export async function setQuota(state, { supervisorId, quota }, actor) {
  const sv = state.supervisors.find((s) => s.id === supervisorId);
  const value = Number(quota);
  if (!sv || !Number.isInteger(value) || value < 1 || value > 15) return fail('Kvota 1 dan 15 gacha butun son bo‘lishi kerak.');
  const load = supervisorLoad(state, supervisorId);
  if (value < load) return fail(`Kvota joriy yuklamadan (${load}) kam bo‘lishi mumkin emas.`);

  const batch = writeBatch(db);
  batch.update(doc(db, 'supervisors', supervisorId), {
    quota: value,
    activeCount: load,
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `${sv.name}ning kvotasi ${value} ga o‘zgartirildi.`,
    supervisorUid: sv.profileId || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'supervisor_quota_updated',
    entityType: 'supervisor',
    entityId: supervisorId,
    actor,
    summary: `${sv.name}ning kvotasi ${sv.quota} dan ${value} ga o‘zgartirildi.`,
    metadata: { previousQuota: sv.quota, newQuota: value, load },
  });

  try {
    await batch.commit();
    return ok('Kvota yangilandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `supervisors/${supervisorId}`);
    return fail('Kvotani yangilashda xatolik.');
  }
}

export async function markNotifications(state, { id }) {
  const ops = [];
  if (id) {
    ops.push({
      type: 'update',
      ref: doc(db, 'notifications', id),
      data: { read: true, updatedAt: serverTimestamp() },
    });
  } else {
    state.notifications
      .filter((n) => !n.read)
      .forEach((n) => {
        ops.push({
          type: 'update',
          ref: doc(db, 'notifications', n.id),
          data: { read: true, updatedAt: serverTimestamp() },
        });
      });
  }
  if (!ops.length) return ok(null);

  try {
    await commitOperationsInChunks(ops);
    return ok(id ? null : 'Barcha bildirishnomalar o‘qilgan deb belgilandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
    return fail('Bildirishnomalarni belgilashda xatolik.');
  }
}

export async function createStudentAccount(_state, payload, actor) {
  const fullName = (payload.fullName || '').trim();
  const email = normalizeEmail(payload.email);
  const group = (payload.group || '').trim();
  const university = (payload.university || 'TATU').trim();
  const type = payload.type === 'master' ? 'master' : 'bachelor';
  const phone = (payload.phone || '').trim() || null;

  if (fullName.length < 2) return fail('Talaba F.I.Sh. kamida 2 ta belgidan iborat bo‘lishi kerak.');
  if (!email.includes('@')) return fail('Yaroqli elektron pochta kiriting.');
  if (!group) return fail('Akademik guruhni kiriting.');

  const temporaryPassword = (payload.tempPassword || '').trim() || generateTempPasscode(10);
  if (temporaryPassword.length < 6) return fail('Kirish kodi kamida 6 ta belgidan iborat bo‘lishi kerak.');

  const invId = await inviteIdForEmail(email);
  try {
    const existingInvite = await getDoc(doc(db, 'invites', invId));
    if (existingInvite.exists()) {
      return fail('Bu elektron pochta bilan foydalanuvchi allaqachon ro‘yxatga olingan.');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `invites/${invId}`);
    return fail('Taklifnomani tekshirishda xatolik.');
  }

  const tempCodeHash = await sha256Hex(temporaryPassword);
  const studentId = createFirestoreId('stu');
  const batch = writeBatch(db);

  batch.set(doc(db, 'students', studentId), {
    profileUid: null,
    name: fullName,
    type,
    group,
    university,
    topicId: null,
    supervisorId: null,
    supervisorUid: null,
    currentAssignmentId: null,
    progress: 0,
    originality: null,
    isActive: true,
    mustChangePassword: true,
    stages: defaultStages(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'students', studentId, 'private', 'contact'), {
    email,
    phone,
    ownerUid: null,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'invites', invId), {
    email,
    role: 'student',
    targetId: studentId,
    fullName,
    tempCodeHash,
    used: false,
    usedBy: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `Yangi talaba hisobi yaratildi: ${fullName} (${group}).`,
    studentId,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'student_created',
    entityType: 'student',
    entityId: studentId,
    actor,
    summary: `Yangi talaba qo‘shildi: ${fullName} (${group}, ${type}).`,
    metadata: { group, university, type },
  });

  try {
    await batch.commit();
    return ok('Yangi talaba hisobi yaratildi.', {
      temporaryPassword,
      student: { id: studentId, name: fullName },
      email,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `students/${studentId}`);
    return fail('Talaba hisobini yaratishda xatolik.');
  }
}

export async function updateStudentProfile(state, { studentId, form }, actor) {
  const student = state.students.find((s) => s.id === studentId);
  if (!student) return fail('Talaba topilmadi.');

  const name = (form.fullName || '').trim();
  const group = (form.group || '').trim();
  const university = (form.university || 'TATU').trim();
  const type = form.type === 'master' ? 'master' : 'bachelor';
  const phone = (form.phone || '').trim() || null;

  if (name.length < 2) return fail('Talaba F.I.Sh. kamida 2 ta belgidan iborat bo‘lishi kerak.');
  if (!group) return fail('Akademik guruhni kiriting.');
  if (student.topicId && student.type !== type) {
    return fail('Mavzu biriktirilgan talabaning ta’lim darajasini o‘zgartirish mumkin emas.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'students', studentId), {
    name,
    group,
    university,
    type,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'students', studentId, 'private', 'contact'),
    {
      email: student.email || '',
      phone,
      ownerUid: student.profileId || null,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  if (student.profileId) {
    batch.update(doc(db, 'users', student.profileId), {
      fullName: name,
      phone,
      updatedAt: serverTimestamp(),
    });
  }
  addActivityToBatch(batch, {
    type: 'edit',
    text: `Talaba ma’lumotlari yangilandi: ${name} (${group}).`,
    studentId,
    studentUid: student.profileId || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'student_updated',
    entityType: 'student',
    entityId: studentId,
    actor,
    summary: `Talaba ma’lumotlari tahrirlandi: ${name} (${group}).`,
    metadata: { group, university, type },
  });

  try {
    await batch.commit();
    return ok('Talaba ma’lumotlari yangilandi.', { student: { id: studentId, name }, email: student.email });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${studentId}`);
    return fail('Talaba ma’lumotlarini yangilashda xatolik.');
  }
}

export async function deleteStudentAccount(state, { studentId }, actor) {
  const student = state.students.find((s) => s.id === studentId);
  if (!student) return fail('Talaba topilmadi.');
  if (student.topicId) {
    return fail('Mavzusi biriktirilgan talabani o‘chirishdan oldin mavzu biriktirishni bekor qiling.');
  }

  const ops = [];
  state.applications
    .filter((a) => a.studentId === studentId && a.status === 'pending')
    .forEach((a) => {
      ops.push({
        type: 'update',
        ref: doc(db, 'applications', a.id),
        data: { status: 'withdrawn', updatedAt: serverTimestamp() },
      });
      if (a.topicId) {
        ops.push({
          type: 'update',
          ref: doc(db, 'topics', a.topicId),
          data: { status: 'free', studentId: null, studentUid: null, updatedAt: serverTimestamp() },
        });
      }
    });

  if (student.email) {
    const invId = await inviteIdForEmail(student.email);
    ops.push({ type: 'delete', ref: doc(db, 'invites', invId) });
  }
  if (student.profileId) {
    ops.push({
      type: 'update',
      ref: doc(db, 'users', student.profileId),
      data: { isActive: false, updatedAt: serverTimestamp() },
    });
  }
  ops.push({ type: 'delete', ref: doc(db, 'students', studentId, 'private', 'contact') });
  ops.push({ type: 'delete', ref: doc(db, 'students', studentId) });
  ops.push({
    type: 'set',
    ref: doc(db, 'auditLogs', createFirestoreId('aud')),
    data: buildAuditLog({
      action: 'student_deleted',
      entityType: 'student',
      entityId: studentId,
      actor,
      summary: `Talaba hisobi o‘chirildi: ${student.name} (${student.group}).`,
    }),
  });

  try {
    await commitOperationsInChunks(ops);
    return ok('Talaba hisobi o‘chirildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `students/${studentId}`);
    return fail('Talaba hisobini o‘chirishda xatolik.');
  }
}

export async function bulkImportStudents(_state, { rows }, actor) {
  if (!Array.isArray(rows) || !rows.length) {
    return fail('Import qilish uchun kamida bitta yaroqli qator kerak.');
  }

  const ops = [];
  const createdCredentials = [];
  const skipped = [];
  const seenEmails = new Set();

  for (const rawRow of rows) {
    const fullName = String(rawRow.fullName || '').trim();
    const email = normalizeEmail(rawRow.email);
    const group = String(rawRow.group || '').trim();
    const university = String(rawRow.university || 'TATU').trim();
    const type = String(rawRow.type || '').toLowerCase().includes('mag') || rawRow.type === 'master' ? 'master' : 'bachelor';
    const phone = String(rawRow.phone || '').trim() || null;

    if (fullName.length < 2 || !email.includes('@') || !group) {
      skipped.push({ email: email || '—', reason: 'Maydonlar to‘liq emas' });
      continue;
    }
    if (seenEmails.has(email)) {
      skipped.push({ email, reason: 'Fayl ichida takroriy email' });
      continue;
    }
    seenEmails.add(email);

    const invId = await inviteIdForEmail(email);
    const existingInv = await getDoc(doc(db, 'invites', invId));
    if (existingInv.exists()) {
      skipped.push({ email, reason: 'Bazada allaqachon mavjud' });
      continue;
    }

    const tempPassword = generateTempPasscode(10);
    const tempCodeHash = await sha256Hex(tempPassword);
    const studentId = createFirestoreId('stu');

    ops.push({
      type: 'set',
      ref: doc(db, 'students', studentId),
      data: {
        profileUid: null,
        name: fullName,
        type,
        group,
        university,
        topicId: null,
        supervisorId: null,
        supervisorUid: null,
        currentAssignmentId: null,
        progress: 0,
        originality: null,
        isActive: true,
        mustChangePassword: true,
        stages: defaultStages(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    ops.push({
      type: 'set',
      ref: doc(db, 'students', studentId, 'private', 'contact'),
      data: {
        email,
        phone,
        ownerUid: null,
        updatedAt: serverTimestamp(),
      },
    });
    ops.push({
      type: 'set',
      ref: doc(db, 'invites', invId),
      data: {
        email,
        role: 'student',
        targetId: studentId,
        fullName,
        tempCodeHash,
        used: false,
        usedBy: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });

    createdCredentials.push({ name: fullName, email, group, temporaryPassword: tempPassword });
  }

  if (!createdCredentials.length) {
    return fail('Hech bir yangi talaba import qilinmadi (barchasi mavjud yoki xato).');
  }

  ops.push({
    type: 'set',
    ref: doc(db, 'auditLogs', createFirestoreId('aud')),
    data: buildAuditLog({
      action: 'students_bulk_imported',
      entityType: 'system',
      entityId: 'bulk_import',
      actor,
      summary: `Ommaviy import orqali ${createdCredentials.length} ta talaba yaratildi (${skipped.length} ta o‘tkazib yuborildi).`,
      metadata: { createdCount: createdCredentials.length, skippedCount: skipped.length },
    }),
  });

  try {
    await commitOperationsInChunks(ops);
    return ok(`${createdCredentials.length} ta talaba muvaffaqiyatli import qilindi.`, {
      credentials: createdCredentials,
      skipped,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'students');
    return fail('Ommaviy import vaqtida xatolik yuz berdi.');
  }
}

/**
 * Honest password & access recovery aligned with the actual Firebase Authentication provider.
 * - For email/password accounts: sends an authentic Firebase Auth password reset email.
 * - For Google OAuth / invite-PIN accounts: rotates the portal verification code and invalidates prior PIN hash
 *   without falsely claiming to change the user's Google account password.
 */
export async function resetStudentPassword(state, { profileId, studentId, tempPassword, mode = 'auto' }, actor) {
  const student = state.students.find((s) => s.id === studentId);
  let email = student?.email || '';

  if (!email) {
    try {
      const contactSnap = await getDoc(doc(db, 'students', studentId, 'private', 'contact'));
      email = contactSnap.data()?.email || '';
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `students/${studentId}/private/contact`);
      return fail('Talaba kontaktini o‘qib bo‘lmadi.');
    }
  }
  if (!email) return fail('Talaba elektron pochtasi topilmadi.');

  let userProvider = 'google.com';
  if (profileId) {
    try {
      const userSnap = await getDoc(doc(db, 'users', profileId));
      if (userSnap.exists()) {
        userProvider = userSnap.data().authProvider || 'google.com';
      }
    } catch {
      userProvider = 'google.com';
    }
  }

  if (mode === 'firebase_reset') {
    if (!profileId || userProvider !== 'password') {
      return fail('Bu hisob Google orqali kiradi. Google parolini faqat foydalanuvchining Google hisobi orqali tiklash mumkin; portal kirish kodi uchun esa “Portal kodini yangilash”dan foydalaning.');
    }
    try {
      await sendPasswordResetEmail(auth, email);
      const batch = writeBatch(db);
      addAuditToBatch(batch, {
        action: 'firebase_password_reset_sent',
        entityType: 'student',
        entityId: studentId,
        actor,
        summary: `${student?.name || email} uchun Firebase parol tiklash xati yuborildi.`,
      });
      await batch.commit();
      return ok(`Firebase parolni tiklash havolasi ${email} manziliga yuborildi.`, { mode: 'firebase_reset' });
    } catch (err) {
      return fail(`Parol tiklash xatini yuborishda xatolik: ${err?.message || 'Firebase Auth xatosi'}`);
    }
  }

  const temporaryPassword = (tempPassword || '').trim() || generateTempPasscode(10);
  if (temporaryPassword.length < 6) return fail('Tasdiqlash kodi kamida 6 ta belgi bo‘lishi kerak.');

  const invId = await inviteIdForEmail(email);
  const tempCodeHash = await sha256Hex(temporaryPassword);
  const batch = writeBatch(db);

  batch.update(doc(db, 'invites', invId), {
    tempCodeHash,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'students', studentId), {
    mustChangePassword: true,
    updatedAt: serverTimestamp(),
  });
  if (profileId) {
    batch.update(doc(db, 'users', profileId), {
      pinHash: null,
      mustChangePassword: true,
      updatedAt: serverTimestamp(),
    });
  }
  addAuditToBatch(batch, {
    action: 'portal_access_code_rotated',
    entityType: 'student',
    entityId: studentId,
    actor,
    summary: `${student?.name || email} uchun portal tasdiqlash kodi yangilandi (xavfsizlik PIN qayta o‘rnatiladi).`,
  });

  try {
    await batch.commit();
    return ok('Portalga kirish vaqtinchalik tasdiqlash kodi yangilandi.', {
      temporaryPassword,
      mode: 'pin_rotate',
      authProvider: userProvider,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${studentId}`);
    return fail('Kirish kodini yangilashda xatolik.');
  }
}

export async function toggleStudentActive(state, { studentId, profileId, isActive }, actor) {
  const student = state.students.find((s) => s.id === studentId);
  const nextActive = Boolean(isActive);
  const batch = writeBatch(db);

  batch.update(doc(db, 'students', studentId), {
    isActive: nextActive,
    updatedAt: serverTimestamp(),
  });

  const targetProfileId = profileId || student?.profileId || null;
  if (targetProfileId) {
    batch.update(doc(db, 'users', targetProfileId), {
      isActive: nextActive,
      updatedAt: serverTimestamp(),
    });
  }

  addActivityToBatch(batch, {
    type: 'edit',
    text: `${student?.name || 'Talaba'} hisobi ${nextActive ? 'qayta faollashtirildi' : 'bloklandi'}.`,
    studentId,
    studentUid: targetProfileId,
    actorUid: actor.uid,
  });

  addAuditToBatch(batch, {
    action: nextActive ? 'student_unblocked' : 'student_blocked',
    entityType: 'student',
    entityId: studentId,
    actor,
    summary: `${student?.name || studentId} hisobi ${nextActive ? 'faollashtirildi' : 'bloklandi'} (backend RBAC bilan).`,
    metadata: { isActive: nextActive, profileUid: targetProfileId },
  });

  if (targetProfileId && nextActive) {
    addNotificationToBatch(batch, state, {
      recipientUid: targetProfileId,
      recipientRole: 'student',
      studentId,
      dedupeKey: `reactivated_${studentId}_${Date.now()}`,
      text: 'Hisobingiz administrator tomonidan qayta faollashtirildi.',
    });
  }

  try {
    await batch.commit();
    return ok(nextActive ? 'Talaba hisobi faollashtirildi.' : 'Talaba hisobi bloklandi va barcha amallari cheklandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${studentId}`);
    return fail('Holatni o‘zgartirishda xatolik.');
  }
}

export async function createSupervisorAccount(_state, payload, actor) {
  const fullName = (payload.fullName || '').trim();
  const email = normalizeEmail(payload.email);
  const degree = (payload.degree || 'PhD').trim();
  const title = (payload.title || 'Dotsent').trim();
  const university = (payload.university || 'TATU').trim();
  const department = (payload.department || '').trim();
  const specialization = (payload.specialization || '').trim();
  const quota = Number(payload.quota || 5);

  if (fullName.length < 2) return fail('F.I.Sh. kamida 2 ta belgi bo‘lishi kerak.');
  if (!email.includes('@')) return fail('Yaroqli elektron pochta kiriting.');
  if (department.length < 2) return fail('Kafedra nomini kiriting.');
  if (!Number.isInteger(quota) || quota < 1 || quota > 15) return fail('Kvota 1 dan 15 gacha bo‘lishi kerak.');

  const temporaryPassword = (payload.tempPassword || '').trim() || generateTempPasscode(10);
  if (temporaryPassword.length < 6) return fail('Kirish kodi kamida 6 ta belgi bo‘lishi kerak.');

  const invId = await inviteIdForEmail(email);
  try {
    const existingInvite = await getDoc(doc(db, 'invites', invId));
    if (existingInvite.exists()) {
      return fail('Bu elektron pochta bilan foydalanuvchi allaqachon ro‘yxatga olingan.');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `invites/${invId}`);
    return fail('Taklifnomani tekshirishda xatolik.');
  }

  const tempCodeHash = await sha256Hex(temporaryPassword);
  const supervisorId = createFirestoreId('sup');
  const batch = writeBatch(db);

  batch.set(doc(db, 'supervisors', supervisorId), {
    name: fullName,
    degree,
    title,
    university,
    department,
    specialization,
    quota,
    activeCount: 0,
    profileUid: null,
    isDirectoryVisible: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'supervisors', supervisorId, 'private', 'contact'), {
    email,
    phone: null,
    ownerUid: null,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'teachers', supervisorId), {
    supervisorId,
    profileUid: null,
    name: fullName,
    degree,
    title,
    university,
    department,
    specialization,
    quota,
    isActive: true,
    isDirectoryVisible: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'invites', invId), {
    email,
    role: 'supervisor',
    targetId: supervisorId,
    fullName,
    tempCodeHash,
    used: false,
    usedBy: null,
    createdByUid: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `Yangi ilmiy rahbar qo‘shildi: ${fullName}.`,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'supervisor_created',
    entityType: 'supervisor',
    entityId: supervisorId,
    actor,
    summary: `Yangi ilmiy rahbar yaratildi: ${fullName} (kvota: ${quota}).`,
  });

  try {
    await batch.commit();
    return ok('Yangi ilmiy rahbar hisobi yaratildi.', {
      temporaryPassword,
      supervisor: { id: supervisorId, name: fullName },
      email,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `supervisors/${supervisorId}`);
    return fail('Ilmiy rahbar hisobini yaratishda xatolik.');
  }
}

export async function updateSupervisorProfile(state, { supervisorId, form }, actor) {
  const sv = state.supervisors.find((s) => s.id === supervisorId);
  if (!sv) return fail('Ilmiy rahbar topilmadi.');

  const name = (form.fullName || '').trim();
  const degree = (form.degree || 'PhD').trim();
  const title = (form.title || 'Dotsent').trim();
  const university = (form.university || 'TATU').trim();
  const department = (form.department || '').trim();
  const specialization = (form.specialization || '').trim();
  const quota = Number(form.quota);
  const load = supervisorLoad(state, supervisorId);

  if (name.length < 2) return fail('F.I.Sh. kamida 2 ta belgi bo‘lishi kerak.');
  if (department.length < 2) return fail('Kafedra nomini kiriting.');
  if (!Number.isInteger(quota) || quota < 1 || quota > 15) return fail('Kvota 1 dan 15 gacha butun son bo‘lishi kerak.');
  if (quota < load) return fail(`Kvota joriy yuklamadan (${load}) kam bo‘lishi mumkin emas.`);

  const batch = writeBatch(db);
  batch.update(doc(db, 'supervisors', supervisorId), {
    name,
    degree,
    title,
    university,
    department,
    specialization,
    quota,
    activeCount: load,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'teachers', supervisorId), {
    supervisorId,
    profileUid: sv.profileId || null,
    name,
    degree,
    title,
    university,
    department,
    specialization,
    quota,
    isActive: true,
    isDirectoryVisible: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }, { merge: true });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `Ilmiy rahbar ma’lumotlari yangilandi: ${name}.`,
    supervisorUid: sv.profileId || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'supervisor_updated',
    entityType: 'supervisor',
    entityId: supervisorId,
    actor,
    summary: `Ilmiy rahbar profili tahrirlandi: ${name} (kvota: ${quota}).`,
  });

  try {
    await batch.commit();
    return ok('Ilmiy rahbar ma’lumotlari yangilandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `supervisors/${supervisorId}`);
    return fail('Ilmiy rahbar ma’lumotlarini yangilashda xatolik.');
  }
}

export async function uploadStudentDocument(state, { studentId, stageKey, file, note, onProgress }, actor) {
  const validationError = validateDocumentFile(file);
  if (validationError) return fail(validationError);

  const student = state.students.find((s) => s.id === studentId);
  if (!student) return fail('Talaba topilmadi.');

  const resolvedStageKey = stageKey || STAGES[currentStageIndex(student)].key;
  const activeDocsForStage = (student.documents || []).filter((d) => !d.isArchived && d.stageKey === resolvedStageKey);
  const version = activeDocsForStage.length + 1;
  const docId = createFirestoreId('doc');

  let uploadResult;
  try {
    uploadResult = await uploadDocumentToStorage({
      file,
      studentId: student.id,
      studentUid: student.profileId || '',
      ownerUid: student.profileId || actor.uid,
      supervisorUid: student.supervisorUid || '',
      uploadedByUid: actor.uid,
      adminUid: isAdminRole(actor.role) ? actor.uid : '',
      docId,
      onProgress,
    });
  } catch (err) {
    return fail(`Faylni Firebase Storage’ga yuklashda xatolik: ${err?.message || 'Storage ruxsatini tekshiring'}`);
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'documents', docId), {
    studentId: student.id,
    studentUid: student.profileId || null,
    ownerUid: student.profileId || actor.uid,
    supervisorUid: student.supervisorUid || null,
    uploadedByUid: actor.uid,
    uploadedByRole: actor.role || 'admin',
    assignmentId: student.currentAssignmentId || null,
    isArchived: false,
    archivedAt: null,
    stageKey: resolvedStageKey,
    fileName: file.name.slice(0, 240),
    fileType: getFileTypeExt(file.name),
    size: file.size,
    mimeType: file.type || 'application/octet-stream',
    version,
    note: (note || '').trim().slice(0, 500),
    storageMode: 'storage',
    storagePath: uploadResult.storagePath,
    downloadUrl: uploadResult.downloadUrl,
    uploadedAt: serverTimestamp(),
  });

  addActivityToBatch(batch, {
    type: 'upload',
    text: `${actor.name} ${student.name} uchun ${version}-versiya hujjat yukladi (${file.name}).`,
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'document_uploaded',
    entityType: 'document',
    entityId: docId,
    actor,
    summary: `${student.name} uchun hujjat yuklandi: ${file.name} (${version}-versiya).`,
    metadata: { studentId: student.id, stageKey: resolvedStageKey, version, storageMode: 'storage' },
  });

  if (student.profileId) {
    addNotificationToBatch(batch, state, {
      recipientUid: student.profileId,
      recipientRole: 'student',
      studentId: student.id,
      text: `${actor.name} sizning ishingizga yangi hujjat yukladi: ${file.name}.`,
    });
  }

  try {
    await batch.commit();
    return ok('Hujjat Firebase Storage’ga yuklandi.', { docId });
  } catch (err) {
    await deleteFromStorage(uploadResult.storagePath).catch(() => null);
    handleFirestoreError(err, OperationType.CREATE, `documents/${docId}`);
    return fail('Hujjat metadatasini saqlashda xatolik.');
  }
}

export async function getDocumentDownloadUrl(docItem) {
  if (!docItem?.id) return { error: 'Hujjat ma’lumotlari topilmadi.' };

  if (docItem.storageMode === 'storage') {
    if (docItem.storagePath) {
      try {
        const freshUrl = await resolveStorageDownloadUrl(docItem.storagePath);
        if (freshUrl) return { url: freshUrl, revoke: false };
      } catch (err) {
        if (docItem.downloadUrl) return { url: docItem.downloadUrl, revoke: false };
        return { error: `Storage faylini olishda xatolik: ${err?.message || 'Ruxsat yo‘q'}` };
      }
    }
    if (docItem.downloadUrl) {
      return { url: docItem.downloadUrl, revoke: false };
    }
    return { error: 'Storage havolasi topilmadi.' };
  }

  let snap;
  try {
    snap = await getDoc(doc(db, 'documentContents', docItem.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `documentContents/${docItem.id}`);
    return { error: 'Hujjatni yuklab olishda xatolik.' };
  }
  if (!snap.exists()) return { error: 'Fayl tarkibi bazadan topilmadi.' };
  const { dataBase64 } = snap.data();
  const binary = window.atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: docItem.mimeType || 'application/octet-stream' });
  return { url: URL.createObjectURL(blob), revoke: true };
}

export async function migrateDocumentToStorage(state, { docItem }, actor) {
  if (!docItem?.id || docItem.storageMode !== 'firestore') {
    return fail('Bu hujjat allaqachon Firebase Storage’da saqlanmoqda.');
  }

  let blobSnap;
  try {
    blobSnap = await getDoc(doc(db, 'documentContents', docItem.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `documentContents/${docItem.id}`);
    return fail('Eski hujjat tarkibini o‘qishda xatolik.');
  }
  if (!blobSnap.exists()) return fail('Eski fayl tarkibi topilmadi.');

  const { dataBase64 } = blobSnap.data();
  const binary = window.atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const file = new File([bytes], docItem.fileName || 'document.pdf', {
    type: docItem.mimeType || 'application/pdf',
  });

  const student = state.students.find((s) => s.id === docItem.studentId);
  let uploadResult;
  try {
    uploadResult = await uploadDocumentToStorage({
      file,
      studentId: docItem.studentId,
      studentUid: docItem.studentUid || student?.profileId || '',
      ownerUid: docItem.ownerUid || docItem.studentUid || student?.profileId || actor.uid,
      supervisorUid: docItem.supervisorUid || student?.supervisorUid || '',
      uploadedByUid: actor.uid,
      adminUid: isAdminRole(actor.role) ? actor.uid : '',
      docId: docItem.id,
    });
  } catch (err) {
    return fail(`Storage’ga ko‘chirishda xatolik: ${err?.message || 'Storage sozlanmagan'}`);
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'documents', docItem.id), {
    storageMode: 'storage',
    storagePath: uploadResult.storagePath,
    downloadUrl: uploadResult.downloadUrl,
    fileType: docItem.fileType || getFileTypeExt(docItem.fileName),
    ownerUid: docItem.ownerUid || docItem.studentUid || student?.profileId || actor.uid,
  });
  batch.delete(doc(db, 'documentContents', docItem.id));
  addAuditToBatch(batch, {
    action: 'document_migrated_to_storage',
    entityType: 'document',
    entityId: docItem.id,
    actor,
    summary: `Hujjat Firebase Storage’ga ko‘chirildi: ${docItem.fileName}.`,
  });

  try {
    await batch.commit();
    return ok('Hujjat Firebase Storage’ga muvaffaqiyatli ko‘chirildi.');
  } catch (err) {
    await deleteFromStorage(uploadResult.storagePath).catch(() => null);
    handleFirestoreError(err, OperationType.UPDATE, `documents/${docItem.id}`);
    return fail('Migratsiyani yakunlashda xatolik.');
  }
}

export async function deleteStudentDocument(_state, { docItem }, actor) {
  if (!docItem?.id) return fail('Hujjat topilmadi.');
  if (docItem.storageMode === 'storage' && docItem.storagePath) {
    try {
      await deleteFromStorage(docItem.storagePath);
    } catch (err) {
      return fail(`Faylni Storage’dan o‘chirishda xatolik: ${err?.message || 'Xatolik'}`);
    }
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'documents', docItem.id));
  if (docItem.storageMode !== 'storage') {
    batch.delete(doc(db, 'documentContents', docItem.id));
  }
  addAuditToBatch(batch, {
    action: 'document_deleted',
    entityType: 'document',
    entityId: docItem.id,
    actor,
    summary: `Hujjat o‘chirildi: ${docItem.fileName} (${docItem.version}-versiya).`,
    metadata: { studentId: docItem.studentId, stageKey: docItem.stageKey },
  });

  try {
    await batch.commit();
    return ok('Hujjat o‘chirildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `documents/${docItem.id}`);
    return fail('Hujjatni bazadan o‘chirishda xatolik.');
  }
}

export async function inviteAdminAccount(_state, { fullName, email, role }, actor) {
  if (!isSuperAdminRole(actor?.role)) {
    return fail('Faqat Super Admin boshqa administratorlarni taklif qila oladi.');
  }
  const cleanName = String(fullName || '').trim();
  const cleanEmail = normalizeEmail(email);
  const targetRole = role === 'super_admin' ? 'super_admin' : 'admin';

  if (cleanName.length < 2) return fail('Administrator F.I.Sh. kamida 2 ta belgi bo‘lishi kerak.');
  if (!cleanEmail.includes('@')) return fail('Yaroqli Gmail / elektron pochta manzilini kiriting.');

  const invId = await inviteIdForEmail(cleanEmail);
  try {
    const existingInvite = await getDoc(doc(db, 'invites', invId));
    if (existingInvite.exists()) {
      return fail('Bu elektron pochta uchun taklifnoma yoki hisob allaqachon mavjud.');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `invites/${invId}`);
    return fail('Taklifnomani tekshirishda xatolik.');
  }

  const tempCode = generateTempPasscode(10);
  const tempCodeHash = await sha256Hex(tempCode);
  const batch = writeBatch(db);
  batch.set(doc(db, 'invites', invId), {
    email: cleanEmail,
    role: targetRole,
    targetId: invId,
    fullName: cleanName,
    tempCodeHash,
    used: false,
    usedBy: null,
    createdByUid: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addAuditToBatch(batch, {
    action: 'admin_invited',
    entityType: 'admin',
    entityId: invId,
    actor,
    summary: `${cleanName} (${cleanEmail}) ${targetRole} sifatida taklif qilindi.`,
    metadata: { email: cleanEmail, role: targetRole },
  });

  try {
    await batch.commit();
    return ok(`${cleanEmail} manziliga ${targetRole} taklifnomasi yaratildi. Endi ushbu Google hisob bilan panelga kirishi mumkin.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `invites/${invId}`);
    return fail('Administrator taklifnomasini yaratishda xatolik.');
  }
}

export async function revokeAdminInvite(_state, { inviteId }, actor) {
  if (!isSuperAdminRole(actor?.role)) {
    return fail('Faqat Super Admin taklifnomani bekor qila oladi.');
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'invites', inviteId));
  addAuditToBatch(batch, {
    action: 'admin_invite_revoked',
    entityType: 'admin',
    entityId: inviteId,
    actor,
    summary: `Taklifnoma bekor qilindi (${inviteId}).`,
  });
  try {
    await batch.commit();
    return ok('Taklifnoma bekor qilindi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `invites/${inviteId}`);
    return fail('Taklifnomani bekor qilishda xatolik.');
  }
}

export async function updateAdminRole(state, { adminUid, role }, actor) {
  if (!isSuperAdminRole(actor?.role)) return fail('Faqat Super Admin rollarni o‘zgartira oladi.');
  if (!['super_admin', 'admin'].includes(role)) return fail('Noto‘g‘ri rol tanlandi.');
  if (adminUid === actor.uid && role !== 'super_admin') {
    return fail('O‘z Super Admin rolingizni pasaytira olmaysiz.');
  }
  const activeSupers = state.admins.filter((a) => a.role === 'super_admin' && a.isActive && a.uid !== adminUid);
  if (role !== 'super_admin' && !activeSupers.length) {
    return fail('Tizimda kamida bitta faol Super Admin qolishi shart.');
  }

  if (functions) {
    try {
      const fn = httpsCallable(functions, 'manageAdminAccount');
      await fn({ targetUid: adminUid, operation: 'updateRole', role });
      return ok('Administrator roli server orqali yangilandi.');
    } catch (err) {
      if (err?.code && !['functions/not-found', 'functions/unavailable', 'functions/internal'].includes(err.code)) {
        return fail(err.message || 'Rolni yangilashda xatolik.');
      }
    }
  }

  const target = state.admins.find((a) => a.uid === adminUid);
  const batch = writeBatch(db);
  batch.update(doc(db, 'admins', adminUid), { role, updatedAt: serverTimestamp() });
  batch.set(doc(db, 'users', adminUid), { role, updatedAt: serverTimestamp() }, { merge: true });
  addAuditToBatch(batch, {
    action: 'admin_role_updated',
    entityType: 'admin',
    entityId: adminUid,
    actor,
    summary: `${target?.fullName || adminUid} roli ${role} ga o‘zgartirildi.`,
    metadata: { role },
  });
  try {
    await batch.commit();
    return ok('Administrator roli yangilandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `admins/${adminUid}`);
    return fail('Rolni yangilashda xatolik.');
  }
}

export async function toggleAdminActive(state, { adminUid, isActive }, actor) {
  if (!isSuperAdminRole(actor?.role)) return fail('Faqat Super Admin admin holatini o‘zgartira oladi.');
  if (adminUid === actor.uid && !isActive) return fail('O‘z hisobingizni bloklay olmaysiz.');
  const target = state.admins.find((a) => a.uid === adminUid);
  const activeSupers = state.admins.filter((a) => a.role === 'super_admin' && a.isActive && a.uid !== adminUid);
  if (target?.role === 'super_admin' && !isActive && !activeSupers.length) {
    return fail('Tizimdagi yagona faol Super Adminni bloklab bo‘lmaydi.');
  }

  if (functions) {
    try {
      const fn = httpsCallable(functions, 'manageAdminAccount');
      await fn({ targetUid: adminUid, operation: 'toggleActive', isActive: Boolean(isActive) });
      return ok(isActive ? 'Administrator faollashtirildi.' : 'Administrator bloklandi.');
    } catch (err) {
      if (err?.code && !['functions/not-found', 'functions/unavailable', 'functions/internal'].includes(err.code)) {
        return fail(err.message || 'Holatni o‘zgartirishda xatolik.');
      }
    }
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'admins', adminUid), { isActive: Boolean(isActive), updatedAt: serverTimestamp() });
  batch.set(doc(db, 'users', adminUid), { isActive: Boolean(isActive), updatedAt: serverTimestamp() }, { merge: true });
  addAuditToBatch(batch, {
    action: isActive ? 'admin_activated' : 'admin_blocked',
    entityType: 'admin',
    entityId: adminUid,
    actor,
    summary: `${target?.fullName || adminUid} admin hisobi ${isActive ? 'faollashtirildi' : 'bloklandi'}.`,
  });
  try {
    await batch.commit();
    return ok(isActive ? 'Administrator faollashtirildi.' : 'Administrator bloklandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `admins/${adminUid}`);
    return fail('Administrator holatini yangilashda xatolik.');
  }
}

export async function removeAdminAccount(state, { adminUid }, actor) {
  if (!isSuperAdminRole(actor?.role)) return fail('Faqat Super Admin administratorni o‘chira oladi.');
  if (adminUid === actor.uid) return fail('O‘z hisobingizni o‘chira olmaysiz.');
  const target = state.admins.find((a) => a.uid === adminUid);
  const activeSupers = state.admins.filter((a) => a.role === 'super_admin' && a.isActive && a.uid !== adminUid);
  if (target?.role === 'super_admin' && !activeSupers.length) {
    return fail('Tizimda kamida bitta faol Super Admin qolishi shart.');
  }

  if (functions) {
    try {
      const fn = httpsCallable(functions, 'manageAdminAccount');
      await fn({ targetUid: adminUid, operation: 'delete' });
      return ok('Administrator huquqlari o‘chirildi.');
    } catch (err) {
      if (err?.code && !['functions/not-found', 'functions/unavailable', 'functions/internal'].includes(err.code)) {
        return fail(err.message || 'O‘chirishda xatolik.');
      }
    }
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'admins', adminUid));
  batch.delete(doc(db, 'users', adminUid));
  addAuditToBatch(batch, {
    action: 'admin_removed',
    entityType: 'admin',
    entityId: adminUid,
    actor,
    summary: `${target?.fullName || adminUid} administratorlar ro‘yxatidan o‘chirildi.`,
  });
  try {
    await batch.commit();
    return ok('Administrator o‘chirildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${adminUid}`);
    return fail('Administratorni o‘chirishda xatolik.');
  }
}

export async function saveGroup(_state, { id, form }, actor) {
  const name = String(form.name || '').trim();
  const university = String(form.university || 'TATU').trim();
  const faculty = String(form.faculty || '').trim();
  const degreeType = form.degreeType === 'master' ? 'master' : 'bachelor';
  const academicYear = String(form.academicYear || '2025-2026').trim();
  const curatorName = String(form.curatorName || '').trim();
  const isActive = form.isActive !== false;

  if (!name) return fail('Guruh nomini kiriting (masalan: KI-211).');
  if (university.length < 2) return fail('OTM nomini kiriting.');

  const groupId = id || createFirestoreId('grp');
  const batch = writeBatch(db);
  const payload = {
    name,
    university,
    faculty,
    degreeType,
    academicYear,
    curatorName,
    isActive,
    updatedAt: serverTimestamp(),
  };
  if (id) {
    batch.update(doc(db, 'groups', groupId), payload);
  } else {
    batch.set(doc(db, 'groups', groupId), { ...payload, createdAt: serverTimestamp() });
  }
  addAuditToBatch(batch, {
    action: id ? 'group_updated' : 'group_created',
    entityType: 'group',
    entityId: groupId,
    actor,
    summary: `${id ? 'Guruh tahrirlandi' : 'Yangi guruh yaratildi'}: ${name} (${university}).`,
  });
  try {
    await batch.commit();
    return ok(id ? 'Guruh yangilandi.' : 'Yangi guruh qo‘shildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `groups/${groupId}`);
    return fail('Guruhni saqlashda xatolik.');
  }
}

export async function deleteGroup(_state, { id, name }, actor) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'groups', id));
  addAuditToBatch(batch, {
    action: 'group_deleted',
    entityType: 'group',
    entityId: id,
    actor,
    summary: `Guruh o‘chirildi: ${name || id}.`,
  });
  try {
    await batch.commit();
    return ok('Guruh o‘chirildi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `groups/${id}`);
    return fail('Guruhni o‘chirishda xatolik.');
  }
}

export async function recordAttendance(state, { studentId, sessionDate, status, note }, actor) {
  const student = state.students.find((s) => s.id === studentId);
  if (!student) return fail('Talaba topilmadi.');
  if (!['present', 'late', 'absent', 'excused'].includes(status)) return fail('Noto‘g‘ri davomat holati.');
  const dateStr = String(sessionDate || '').trim();
  if (dateStr.length < 4) return fail('Sana noto‘g‘ri kiritildi.');

  const attId = createFirestoreId('att');
  const batch = writeBatch(db);
  batch.set(doc(db, 'attendance', attId), {
    studentId: student.id,
    studentUid: student.profileId || null,
    studentName: student.name,
    group: student.group || '',
    supervisorId: student.supervisorId || null,
    supervisorUid: student.supervisorUid || null,
    sessionDate: dateStr,
    status,
    note: String(note || '').trim().slice(0, 400),
    recordedByUid: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  addActivityToBatch(batch, {
    type: 'edit',
    text: `${student.name} (${dateStr}) davomati qayd etildi: ${status}.`,
    studentId: student.id,
    studentUid: student.profileId || null,
    supervisorUid: student.supervisorUid || null,
    actorUid: actor.uid,
  });
  addAuditToBatch(batch, {
    action: 'attendance_recorded',
    entityType: 'attendance',
    entityId: attId,
    actor,
    summary: `${student.name} uchun ${dateStr} kungi konsultatsiya davomati: ${status}.`,
  });
  try {
    await batch.commit();
    return ok('Davomat yozuvi saqlandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `attendance/${attId}`);
    return fail('Davomatni saqlashda xatolik.');
  }
}

export async function saveSystemSettings(state, { form }, actor) {
  if (!isSuperAdminRole(actor?.role)) {
    return fail('Faqat Super Admin tizim sozlamalarini o‘zgartira oladi.');
  }
  const systemName = String(form.systemName || 'UniThesis Monitoring').trim();
  const university = String(form.university || 'TATU').trim();
  const academicYear = String(form.academicYear || '2025-2026').trim();
  const allowCustomProposals = Boolean(form.allowCustomProposals);
  const maxFileSizeMb = Math.min(50, Math.max(1, Number(form.maxFileSizeMb || 15)));
  const defaultBachelorQuota = Math.min(20, Math.max(1, Number(form.defaultBachelorQuota || 6)));
  const defaultMasterQuota = Math.min(20, Math.max(1, Number(form.defaultMasterQuota || 4)));

  if (systemName.length < 2 || university.length < 2 || academicYear.length < 4) {
    return fail('Tizim nomi, OTM va o‘quv yili maydonlarini to‘liq kiriting.');
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'settings', 'system'), {
    initialized: true,
    systemName,
    university,
    academicYear,
    allowCustomProposals,
    maxFileSizeMb,
    defaultBachelorQuota,
    defaultMasterQuota,
    bootstrapOwnerUid: state.settings?.bootstrapOwnerUid || actor.uid,
    updatedByUid: actor.uid,
    updatedAt: serverTimestamp(),
  }, { merge: true });
  addAuditToBatch(batch, {
    action: 'system_settings_updated',
    entityType: 'settings',
    entityId: 'system',
    actor,
    summary: `Tizim sozlamalari yangilandi (${university}, ${academicYear}, max ${maxFileSizeMb} MB).`,
  });

  try {
    await batch.commit();
    return ok('Tizim sozlamalari saqlandi.');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/system');
    return fail('Tizim sozlamalarini saqlashda xatolik.');
  }
}

export async function migrateLegacyDocumentsBatch(state, _payload, actor) {
  const legacyDocs = (state.documents || []).filter((d) => d.storageMode === 'firestore').slice(0, 15);
  if (!legacyDocs.length) return ok('Ko‘chirilishi kerak bo‘lgan eski Base64 hujjatlar qolmagan.');

  let migrated = 0;
  let failed = 0;
  for (const docItem of legacyDocs) {
    const res = await migrateDocumentToStorage(state, { docItem }, actor);
    if (res?.ok) migrated += 1;
    else failed += 1;
  }
  return migrated > 0
    ? ok(`${migrated} ta hujjat Firebase Storage’ga ko‘chirildi${failed ? ` (${failed} tasi o‘tkazib yuborildi)` : ''}.`)
    : fail('Hujjatlarni Storage’ga ko‘chirishda xatolik yuz berdi.');
}

export async function syncTeachersCollection(state, _payload, actor) {
  if (!state.supervisors?.length) return ok('Sinxronlash uchun ilmiy rahbarlar mavjud emas.');
  const existingIds = new Set((state.teachers || []).map((t) => t.id));
  const missing = state.supervisors.filter((sv) => !existingIds.has(sv.id));
  if (!missing.length) return ok('Barcha ilmiy rahbarlar allaqachon teachers kolleksiyasi bilan sinxron.');

  const ops = missing.map((sv) => ({
    type: 'set',
    ref: doc(db, 'teachers', sv.id),
    data: {
      supervisorId: sv.id,
      profileUid: sv.profileId || null,
      name: sv.name,
      degree: sv.degree,
      title: sv.title,
      university: sv.university,
      department: sv.department,
      specialization: sv.specialization || '',
      quota: Number(sv.quota || 5),
      isActive: true,
      isDirectoryVisible: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  }));
  ops.push({
    type: 'set',
    ref: doc(db, 'auditLogs', createFirestoreId('aud')),
    data: buildAuditLog({
      action: 'teachers_synced',
      entityType: 'teacher',
      entityId: 'sync',
      actor,
      summary: `${missing.length} ta ilmiy rahbar teachers kolleksiyasiga sinxronlandi.`,
    }),
  });
  try {
    await commitOperationsInChunks(ops);
    return ok(`${missing.length} ta ilmiy rahbar teachers kolleksiyasiga sinxronlandi.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'teachers');
    return fail('Teachers sinxronizatsiyasida xatolik.');
  }
}

export async function applyForTopic() {
  return fail('Mavzuga ariza yuborish faqat Talabalar portali orqali amalga oshiriladi.');
}

export async function proposeTopic() {
  return fail('Mavzu taklif qilish faqat Talabalar portali orqali amalga oshiriladi.');
}

export async function withdrawApplication() {
  return fail('Arizani qaytarib olish faqat Talabalar portali orqali amalga oshiriladi.');
}
