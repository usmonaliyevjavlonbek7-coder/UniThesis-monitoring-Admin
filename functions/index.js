'use strict';

const crypto = require('crypto');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentUpdated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const admin = require('firebase-admin');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

if (!admin.apps.length) {
  admin.initializeApp();
}

const rawDatabaseId = String(
  process.env.FIRESTORE_DATABASE_ID || process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '',
).trim();
const db = rawDatabaseId && rawDatabaseId !== '(default)'
  ? getFirestore(admin.app(), rawDatabaseId)
  : getFirestore(admin.app());
const auth = admin.auth();

function timingSafeMatch(provided, expected) {
  const a = Buffer.from(String(provided || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (!a.length || !b.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function resolveAdminRecord(uid) {
  const [adminSnap, userSnap] = await Promise.all([
    db.collection('admins').doc(uid).get(),
    db.collection('users').doc(uid).get(),
  ]);
  const adminData = adminSnap.exists ? adminSnap.data() : null;
  const userData = userSnap.exists ? userSnap.data() : null;

  const role = adminData?.role || userData?.role || null;
  const isActive = adminData ? adminData.isActive !== false : userData?.isActive !== false;
  const fullName = adminData?.fullName || userData?.fullName || null;

  return { role, isActive, fullName, adminData, userData };
}

async function assertAdmin(request, { requireSuperAdmin = false } = {}) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Tizimga kirish talab qilinadi.');
  }
  const email = String(request.auth.token?.email || '').trim().toLowerCase();
  const verified = request.auth.token?.email_verified === true;
  if (!verified || !email) {
    throw new HttpsError('permission-denied', 'Elektron pochta tasdiqlanmagan.');
  }

  const record = await resolveAdminRecord(request.auth.uid);
  const allowedRoles = requireSuperAdmin ? ['super_admin'] : ['super_admin', 'admin'];
  if (!record.role || !allowedRoles.includes(record.role) || !record.isActive) {
    throw new HttpsError(
      'permission-denied',
      requireSuperAdmin
        ? 'Ushbu amal faqat Super Admin uchun ruxsat etilgan.'
        : 'Ushbu amal faqat faol administratorlar uchun.',
    );
  }

  return {
    uid: request.auth.uid,
    email,
    role: record.role,
    fullName: record.fullName || request.auth.token?.name || 'Administrator',
  };
}

function writeAudit(tx, { action, entityType, entityId, actor, summary, metadata = null }) {
  const ref = db.collection('auditLogs').doc(`aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
  tx.set(ref, {
    action,
    entityType,
    entityId,
    actorUid: actor.uid,
    actorName: actor.fullName,
    actorRole: actor.role || 'admin',
    summary,
    metadata,
    createdAt: FieldValue.serverTimestamp(),
  });
}

async function syncCustomClaimsForUid(uid, role, isActive) {
  if (!uid || !role) return;
  try {
    await auth.setCustomUserClaims(uid, {
      role,
      isActive: isActive !== false,
    });
    await auth.updateUser(uid, { disabled: isActive === false });
    if (isActive === false) {
      await auth.revokeRefreshTokens(uid);
    }
  } catch (err) {
    console.error('Custom claims sync warning:', err.message);
  }
}

/**
 * Hijack-proof initial Super Admin bootstrap using server-side secret key (ADMIN_BOOTSTRAP_KEY).
 * Can only succeed once when settings/system.initialized !== true and no super_admin exists in /admins.
 */
exports.bootstrapSuperAdmin = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Avval Google orqali tizimga kiring.');
  }
  const verified = request.auth.token?.email_verified === true;
  const email = String(request.auth.token?.email || '').trim().toLowerCase();
  if (!verified || !email) {
    throw new HttpsError('permission-denied', 'Tasdiqlangan email talab qilinadi.');
  }

  const expectedKey = String(process.env.ADMIN_BOOTSTRAP_KEY || '').trim();
  if (!expectedKey || expectedKey.length < 16) {
    throw new HttpsError(
      'failed-precondition',
      'Server muhitida ADMIN_BOOTSTRAP_KEY sozlanmagan. Super Adminni Firebase Console orqali tayinlang.',
    );
  }

  const providedKey = String(request.data?.bootstrapKey || '').trim();
  if (!timingSafeMatch(providedKey, expectedKey)) {
    throw new HttpsError('permission-denied', 'Boshlang‘ich Super Admin kaliti noto‘g‘ri.');
  }

  const uid = request.auth.uid;
  const fullName = String(request.data?.fullName || request.auth.token?.name || 'Super Admin').trim().slice(0, 120);

  await db.runTransaction(async (tx) => {
    const settingsRef = db.collection('settings').doc('system');
    const settingsSnap = await tx.get(settingsRef);
    if (settingsSnap.exists && settingsSnap.data()?.initialized === true) {
      throw new HttpsError('already-exists', 'Tizim allaqachon ishga tushirilgan.');
    }

    const existingSuperAdmins = await tx.get(
      db.collection('admins').where('role', '==', 'super_admin').limit(1),
    );
    if (!existingSuperAdmins.empty) {
      throw new HttpsError('already-exists', 'Tizimda Super Admin allaqachon mavjud.');
    }

    tx.set(db.collection('admins').doc(uid), {
      uid,
      email,
      fullName,
      role: 'super_admin',
      isActive: true,
      createdByUid: uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(db.collection('users').doc(uid), {
      uid,
      email,
      fullName,
      role: 'super_admin',
      isActive: true,
      authProvider: 'google.com',
      mustChangePassword: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    tx.set(settingsRef, {
      initialized: true,
      systemName: 'UniThesis Monitoring',
      university: String(request.data?.university || 'TATU').trim().slice(0, 120) || 'TATU',
      academicYear: '2025-2026',
      allowCustomProposals: true,
      maxFileSizeMb: 15,
      defaultBachelorQuota: 6,
      defaultMasterQuota: 4,
      bootstrapOwnerUid: uid,
      updatedByUid: uid,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    writeAudit(tx, {
      action: 'super_admin_bootstrapped',
      entityType: 'system',
      entityId: uid,
      actor: { uid, fullName, role: 'super_admin' },
      summary: `${fullName} (${email}) birinchi Super Admin sifatida faollashtirildi.`,
      metadata: { email },
    });
  });

  await syncCustomClaimsForUid(uid, 'super_admin', true);
  return { ok: true, uid, role: 'super_admin' };
});

/**
 * Automatically mirrors /users/{uid} and /admins/{uid} role/isActive changes into Firebase Auth custom claims
 * so Firebase Storage Security Rules enforce live RBAC without hardcoded emails.
 */
exports.syncUserCustomClaims = onDocumentWritten('users/{userId}', async (event) => {
  const after = event.data?.after?.data();
  if (!after || !after.uid || !after.role) return;
  await syncCustomClaimsForUid(after.uid, after.role, after.isActive !== false);
});

exports.syncAdminCustomClaims = onDocumentWritten('admins/{adminId}', async (event) => {
  const after = event.data?.after?.data();
  if (!after) {
    // Admin removed: clear admin privileges unless user doc still grants student/supervisor
    const userSnap = await db.collection('users').doc(event.params.adminId).get();
    if (userSnap.exists) {
      const u = userSnap.data();
      await syncCustomClaimsForUid(u.uid, u.role, u.isActive !== false);
    } else {
      await auth.setCustomUserClaims(event.params.adminId, null).catch(() => {});
    }
    return;
  }
  await syncCustomClaimsForUid(after.uid || event.params.adminId, after.role, after.isActive !== false);
});

/**
 * Super Admin endpoint to manage administrator accounts (update role, toggle active, remove).
 */
exports.manageAdminAccount = onCall(async (request) => {
  const actor = await assertAdmin(request, { requireSuperAdmin: true });
  const { targetUid, operation, role, isActive } = request.data || {};
  if (!targetUid || !['updateRole', 'toggleActive', 'delete'].includes(operation)) {
    throw new HttpsError('invalid-argument', 'targetUid va to‘g‘ri operation majburiy.');
  }

  if (targetUid === actor.uid && (operation === 'delete' || operation === 'toggleActive' || role !== 'super_admin')) {
    throw new HttpsError('failed-precondition', 'O‘z Super Admin huquqingizni o‘chira yoki pasaytira olmaysiz.');
  }

  await db.runTransaction(async (tx) => {
    const adminRef = db.collection('admins').doc(targetUid);
    const userRef = db.collection('users').doc(targetUid);
    const [adminSnap, userSnap] = await Promise.all([tx.get(adminRef), tx.get(userRef)]);
    if (!adminSnap.exists) {
      throw new HttpsError('not-found', 'Administrator yozuvi topilmadi.');
    }
    const targetData = adminSnap.data();

    if (targetData.role === 'super_admin' && (operation === 'delete' || (operation === 'toggleActive' && isActive === false) || (operation === 'updateRole' && role !== 'super_admin'))) {
      const otherSupers = await tx.get(
        db.collection('admins').where('role', '==', 'super_admin').where('isActive', '==', true),
      );
      const remaining = otherSupers.docs.filter((d) => d.id !== targetUid);
      if (!remaining.length) {
        throw new HttpsError('failed-precondition', 'Tizimda kamida bitta faol Super Admin qolishi shart.');
      }
    }

    if (operation === 'delete') {
      tx.delete(adminRef);
      if (userSnap.exists) tx.delete(userRef);
      writeAudit(tx, {
        action: 'admin_removed',
        entityType: 'admin',
        entityId: targetUid,
        actor,
        summary: `${targetData.fullName} (${targetData.email}) administratorlar ro‘yxatidan o‘chirildi.`,
      });
      return;
    }

    if (operation === 'updateRole') {
      if (!['super_admin', 'admin'].includes(role)) {
        throw new HttpsError('invalid-argument', 'Rol super_admin yoki admin bo‘lishi kerak.');
      }
      tx.update(adminRef, { role, updatedAt: FieldValue.serverTimestamp() });
      if (userSnap.exists) {
        tx.update(userRef, { role, updatedAt: FieldValue.serverTimestamp() });
      }
      writeAudit(tx, {
        action: 'admin_role_updated',
        entityType: 'admin',
        entityId: targetUid,
        actor,
        summary: `${targetData.fullName} roli ${role} etib o‘zgartirildi.`,
        metadata: { role },
      });
      return;
    }

    if (operation === 'toggleActive') {
      if (typeof isActive !== 'boolean') {
        throw new HttpsError('invalid-argument', 'isActive boolean bo‘lishi kerak.');
      }
      tx.update(adminRef, { isActive, updatedAt: FieldValue.serverTimestamp() });
      if (userSnap.exists) {
        tx.update(userRef, { isActive, updatedAt: FieldValue.serverTimestamp() });
      }
      writeAudit(tx, {
        action: isActive ? 'admin_activated' : 'admin_blocked',
        entityType: 'admin',
        entityId: targetUid,
        actor,
        summary: `${targetData.fullName} admin hisobi ${isActive ? 'faollashtirildi' : 'bloklandi'}.`,
        metadata: { isActive },
      });
    }
  });

  if (operation === 'delete') {
    await auth.setCustomUserClaims(targetUid, null).catch(() => {});
  } else if (operation === 'updateRole') {
    await syncCustomClaimsForUid(targetUid, role, true);
  } else if (operation === 'toggleActive') {
    const snap = await db.collection('admins').doc(targetUid).get();
    if (snap.exists) {
      await syncCustomClaimsForUid(targetUid, snap.data().role, isActive);
    }
  }

  return { ok: true, targetUid, operation };
});

/**
 * Blocks or reactivates a student across Firestore AND Firebase Authentication.
 */
exports.setStudentStatusSecure = onCall(async (request) => {
  const actor = await assertAdmin(request);
  const { studentId, isActive } = request.data || {};
  if (!studentId || typeof isActive !== 'boolean') {
    throw new HttpsError('invalid-argument', 'studentId va isActive majburiy.');
  }

  const studentRef = db.collection('students').doc(studentId);
  const studentSnap = await studentRef.get();
  if (!studentSnap.exists) {
    throw new HttpsError('not-found', 'Talaba topilmadi.');
  }
  const student = studentSnap.data();

  await db.runTransaction(async (tx) => {
    tx.update(studentRef, {
      isActive,
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (student.profileUid) {
      tx.update(db.collection('users').doc(student.profileUid), {
        isActive,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    writeAudit(tx, {
      action: isActive ? 'student_unblocked' : 'student_blocked',
      entityType: 'student',
      entityId: studentId,
      actor,
      summary: `${student.name} hisobi ${isActive ? 'faollashtirildi' : 'bloklandi'}.`,
      metadata: { isActive },
    });
  });

  if (student.profileUid) {
    await syncCustomClaimsForUid(student.profileUid, 'student', isActive);
  }

  return { ok: true, studentId, isActive };
});

/**
 * Automatically syncs Auth disabled state whenever a student document isActive changes.
 */
exports.onStudentStatusChange = onDocumentUpdated('students/{studentId}', async (event) => {
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!before || !after) return;
  if (before.isActive === after.isActive || !after.profileUid) return;

  await syncCustomClaimsForUid(after.profileUid, 'student', after.isActive !== false);
});

/**
 * Transactionally assigns a topic to a student and increments supervisor workload atomically.
 */
exports.assignTopicSecure = onCall(async (request) => {
  const actor = await assertAdmin(request);
  const { topicId, studentId } = request.data || {};
  if (!topicId || !studentId) {
    throw new HttpsError('invalid-argument', 'topicId va studentId majburiy.');
  }

  const assignmentId = `asg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  await db.runTransaction(async (tx) => {
    const topicRef = db.collection('topics').doc(topicId);
    const studentRef = db.collection('students').doc(studentId);
    const [topicSnap, studentSnap] = await Promise.all([tx.get(topicRef), tx.get(studentRef)]);

    if (!topicSnap.exists || !studentSnap.exists) {
      throw new HttpsError('not-found', 'Mavzu yoki talaba topilmadi.');
    }

    const topic = topicSnap.data();
    const student = studentSnap.data();
    if (topic.status !== 'free') {
      throw new HttpsError('failed-precondition', 'Mavzu band qilingan yoki arxivlangan.');
    }
    if (student.isActive === false) {
      throw new HttpsError('failed-precondition', 'Bloklangan talabaga mavzu biriktirib bo‘lmaydi.');
    }
    if (student.topicId) {
      throw new HttpsError('failed-precondition', 'Talabada allaqachon mavzu mavjud.');
    }
    if (student.type !== topic.type) {
      throw new HttpsError('failed-precondition', 'Talaba va mavzu darajasi mos emas.');
    }

    const svRef = db.collection('supervisors').doc(topic.supervisorId);
    const svSnap = await tx.get(svRef);
    if (!svSnap.exists) {
      throw new HttpsError('not-found', 'Ilmiy rahbar topilmadi.');
    }
    const sv = svSnap.data();
    const assignedStudentsSnap = await tx.get(db.collection('students').where('supervisorId', '==', topic.supervisorId));
    const currentLoad = Math.max(Number(sv.activeCount || 0), assignedStudentsSnap.size);
    if (currentLoad >= Number(sv.quota || 5)) {
      throw new HttpsError('resource-exhausted', 'Ilmiy rahbar kvotasi to‘lgan.');
    }

    const nowIso = new Date().toISOString();
    const nextStages = (student.stages || []).map((st, idx) => {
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
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(studentRef, {
      topicId,
      supervisorId: svSnap.id,
      supervisorUid: sv.profileUid || null,
      currentAssignmentId: assignmentId,
      progress: Math.max(Number(student.progress || 0), 14),
      stages: nextStages,
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(svRef, {
      activeCount: assignedStudentsSnap.size + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(db.collection('assignmentHistory').doc(assignmentId), {
      studentId,
      studentUid: student.profileUid || null,
      studentName: student.name,
      topicId,
      topicTitle: topic.title,
      supervisorId: svSnap.id,
      supervisorUid: sv.profileUid || null,
      supervisorName: sv.name,
      status: 'active',
      assignedAt: FieldValue.serverTimestamp(),
      assignedByUid: actor.uid,
      unassignedAt: null,
      unassignedByUid: null,
      cancelReason: null,
      finalProgress: null,
      finalOriginality: null,
      stagesSnapshot: null,
      documentsCount: 0,
      commentsCount: 0,
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(db.collection('activityLogs').doc(`act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`), {
      type: 'approve',
      text: `${student.name}ga “${topic.title}” mavzusi biriktirildi.`,
      studentId,
      studentUid: student.profileUid || null,
      supervisorUid: sv.profileUid || null,
      actorUid: actor.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, {
      action: 'topic_assigned',
      entityType: 'assignment',
      entityId: assignmentId,
      actor,
      summary: `${student.name}ga “${topic.title}” mavzusi biriktirildi.`,
      metadata: { topicId, studentId, supervisorId: svSnap.id },
    });
  });

  return { ok: true, assignmentId };
});
