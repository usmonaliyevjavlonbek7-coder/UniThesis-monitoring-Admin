import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, writeBatch } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';

const configModules = import.meta.glob('../../firebase-applet-config.json', { eager: true });
const fileConfig = Object.values(configModules)[0]?.default || Object.values(configModules)[0] || {};

const envConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
};

const firebaseConfig = {
  ...fileConfig,
  ...Object.fromEntries(Object.entries(envConfig).filter(([, v]) => Boolean(v))),
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

const app = isFirebaseConfigured ? initializeApp(firebaseConfig) : null;
export const db = app
  ? (firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app))
  : null;
export const auth = app ? getAuth(app) : null;
export const storage = app && firebaseConfig.storageBucket ? getStorage(app) : null;
export const functions = app ? getFunctions(app) : null;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const isSuperAdminRole = (role) => role === 'super_admin';
export const isAdminRole = (role) => role === 'super_admin' || role === 'admin';

export { sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, fbSignOut, httpsCallable };

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

export function buildFirestoreErrorInfo(error, operationType, path) {
  return {
    error: error instanceof Error ? error.message : String(error),
    code: error?.code || null,
    authInfo: {
      userId: auth?.currentUser?.uid || null,
      email: auth?.currentUser?.email || null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId || null,
      providerInfo: (auth?.currentUser?.providerData || []).map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })),
    },
    operationType,
    path,
  };
}

export function handleFirestoreError(error, operationType, path) {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function reportFirestoreError(error, operationType, path) {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Listener Error: ', JSON.stringify(errInfo));
  if (error?.code === 'permission-denied') {
    return 'Ma’lumotlarni o‘qish uchun ruxsat yetarli emas.';
  }
  if (error?.code === 'unavailable') {
    return 'Server bilan aloqa vaqtincha uzildi. Qayta ulanish kutilmoqda.';
  }
  return 'Real vaqtli ma’lumotlarni yuklashda xatolik yuz berdi.';
}

export async function testConnection() {
  if (!db) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

if (typeof window !== 'undefined' && db) {
  testConnection();
}

export const BATCH_CHUNK_SIZE = 400;

export async function commitOperationsInChunks(operations = [], chunkSize = BATCH_CHUNK_SIZE) {
  if (!db || !operations.length) return 0;
  let committed = 0;
  for (let i = 0; i < operations.length; i += chunkSize) {
    const slice = operations.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    slice.forEach((op) => {
      if (op.type === 'set') batch.set(op.ref, op.data, op.options);
      else if (op.type === 'update') batch.update(op.ref, op.data);
      else if (op.type === 'delete') batch.delete(op.ref);
    });
    await batch.commit();
    committed += slice.length;
  }
  return committed;
}

export const ALLOWED_DOC_EXTENSIONS = /\.(pdf|doc|docx)$/i;
export const ALLOWED_DOC_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream',
  '',
]);
export const MAX_STORAGE_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

export function getFileTypeExt(fileName = '') {
  const m = String(fileName).toLowerCase().match(/\.(pdf|doc|docx)$/);
  return m ? m[1] : 'file';
}

export function validateDocumentFile(file) {
  if (!file) return 'Fayl tanlanmadi.';
  if (!ALLOWED_DOC_EXTENSIONS.test(file.name || '')) {
    return 'Faqat .pdf, .doc yoki .docx formatidagi fayllar qabul qilinadi.';
  }
  if (file.type && !ALLOWED_DOC_MIME_TYPES.has(file.type)) {
    return 'Fayl turi ruxsat etilmagan (.pdf, .doc, .docx talab etiladi).';
  }
  if (!file.size || file.size <= 0) {
    return 'Bo‘sh faylni yuklab bo‘lmaydi.';
  }
  if (file.size > MAX_STORAGE_FILE_BYTES) {
    return 'Fayl hajmi 15 MB dan oshmasligi kerak.';
  }
  return null;
}

export function sanitizeFileName(name = 'document.pdf') {
  return String(name).replace(/[^a-zA-Z0-9._\-\u0400-\u04FF]/g, '_').slice(0, 120) || 'document.pdf';
}

export function uploadDocumentToStorage({
  file,
  studentId,
  studentUid,
  ownerUid,
  supervisorUid,
  uploadedByUid,
  adminUid,
  docId,
  onProgress,
}) {
  if (!storage) {
    return Promise.reject(new Error('Firebase Storage sozlanmagan.'));
  }
  const safeName = sanitizeFileName(file.name);
  const path = `thesis-documents/${studentId}/${docId}/${safeName}`;
  const targetRef = storageRef(storage, path);
  const task = uploadBytesResumable(targetRef, file, {
    contentType: file.type || 'application/octet-stream',
    customMetadata: {
      studentId: String(studentId || ''),
      studentUid: String(studentUid || ''),
      ownerUid: String(ownerUid || studentUid || uploadedByUid || ''),
      supervisorUid: String(supervisorUid || ''),
      uploadedByUid: String(uploadedByUid || ''),
      adminUid: String(adminUid || ''),
      docId: String(docId || ''),
    },
  });

  return new Promise((resolve, reject) => {
    task.on(
      'state_changed',
      (snapshot) => {
        if (typeof onProgress === 'function' && snapshot.totalBytes > 0) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (err) => reject(err),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({ storagePath: path, downloadUrl });
        } catch (err) {
          reject(err);
        }
      },
    );
  });
}

export async function resolveStorageDownloadUrl(storagePath) {
  if (!storage || !storagePath) return null;
  return getDownloadURL(storageRef(storage, storagePath));
}

export async function deleteFromStorage(storagePath) {
  if (!storage || !storagePath) return;
  try {
    await deleteObject(storageRef(storage, storagePath));
  } catch (err) {
    if (err?.code !== 'storage/object-not-found') {
      throw err;
    }
  }
}

export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function inviteIdForEmail(email) {
  const hash = await sha256Hex(normalizeEmail(email));
  return `inv_${hash.slice(0, 28)}`;
}

export async function hashSecretWithSalt(secret) {
  const raw = new Uint8Array(8);
  window.crypto.getRandomValues(raw);
  const salt = Array.from(raw, (b) => b.toString(16).padStart(2, '0')).join('');
  const hash = await sha256Hex(`${salt}:${secret}`);
  return `${salt}$${hash}`;
}

export async function verifySecretHash(secret, storedHash) {
  if (!storedHash || !secret) return false;
  if (storedHash.includes('$')) {
    const [salt, expected] = storedHash.split('$');
    if (!salt || !expected) return false;
    const actual = await sha256Hex(`${salt}:${secret}`);
    return actual === expected;
  }
  const actual = await sha256Hex(secret);
  return actual === storedHash;
}

export function generateTempPasscode(length = 10) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const pick = (pool) => {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function createFirestoreId(prefix = 'id') {
  const random = typeof window !== 'undefined' && typeof window.crypto?.randomUUID === 'function'
    ? window.crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${random}`;
}

export function tsToIso(value) {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return new Date().toISOString();
}

export function defaultStages() {
  const keys = ['topic', 'plan', 'ch1', 'ch2', 'practice', 'plagiarism', 'defense'];
  const now = Date.now();
  return keys.map((key, idx) => ({
    key,
    status: idx === 0 ? 'active' : 'pending',
    deadline: new Date(now + (idx + 1) * 14 * 86400000).toISOString(),
    approvedAt: null,
  }));
}
