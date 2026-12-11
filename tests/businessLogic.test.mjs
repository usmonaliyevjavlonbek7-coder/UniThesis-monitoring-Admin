import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  average,
  currentStageIndex,
  daysUntil,
  isCompleted,
  isOverdue,
  matches,
  paginate,
  parseCsvText,
  reportRows,
  STUDENT_STATUS,
  studentStatus,
  supervisorLoad,
  toCsv,
  TOPIC_STATUS,
} from '../src/utils/helpers.js';
import { MIN_ORIGINALITY, STAGES } from '../src/constants/thesis.js';

const ROOT = process.cwd();

const makeStages = (statuses) => STAGES.map((st, idx) => ({
  key: st.key,
  status: statuses[idx] || 'pending',
  deadline: new Date(Date.now() + (idx + 1) * 86400000).toISOString(),
  approvedAt: statuses[idx] === 'approved' ? new Date().toISOString() : null,
}));

test('CSV export neutralizes spreadsheet formula injection payloads', () => {
  const csv = toCsv([
    { Name: '=cmd|"/c calc"!A0', Notes: '+SUM(1,2)', Formula: '@evil', Minus: '-1+1', Tab: '\tmalicious' },
  ]);
  const [, row] = csv.split('\r\n');
  assert.match(row, /"'=cmd/);
  assert.match(row, /"'\+SUM/);
  assert.match(row, /"'@evil/);
  assert.match(row, /"'-1\+1/);
  assert.match(row, /"'\tmalicious/);
});

test('parseCsvText handles Uzbek headers, semicolon/comma delimiters, and quoted values', () => {
  const sample = '\ufeffF.I.Sh.;Email;Guruh;OTM;Daraja;Telefon\n"Aliyev, Bekzod";B.Aliyev@Student.UZ;941-22;TATU;bachelor;+998901234567\n';
  const rows = parseCsvText(sample);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fullName, 'Aliyev, Bekzod');
  assert.equal(rows[0].email, 'B.Aliyev@Student.UZ');
  assert.equal(rows[0].group, '941-22');
  assert.equal(rows[0].type, 'bachelor');
});

test('paginate clamps out-of-range pages and computes totals accurately', () => {
  const items = Array.from({ length: 25 }, (_, i) => i + 1);
  const p1 = paginate(items, 1, 10);
  assert.deepEqual(p1.items, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(p1.totalPages, 3);

  const pOverflow = paginate(items, 99, 10);
  assert.equal(pOverflow.page, 3);
  assert.deepEqual(pOverflow.items, [21, 22, 23, 24, 25]);

  const empty = paginate([], 2, 10);
  assert.equal(empty.page, 1);
  assert.equal(empty.totalPages, 1);
  assert.deepEqual(empty.items, []);
});

test('student thesis lifecycle and overdue status calculation behave deterministically', () => {
  const unassigned = { id: 'stu1', type: 'bachelor', topicId: null, stages: makeStages(['active']) };
  assert.equal(studentStatus(unassigned), 'noTopic');

  const reviewStudent = { id: 'stu2', type: 'bachelor', topicId: 'top1', stages: makeStages(['approved', 'review']) };
  assert.equal(currentStageIndex(reviewStudent), 1);
  assert.equal(isCompleted(reviewStudent), false);
  assert.equal(studentStatus(reviewStudent), 'review');

  const overdueStages = makeStages(['approved', 'active']);
  overdueStages[1].deadline = new Date(Date.now() - 3 * 86400000).toISOString();
  const overdueStudent = { id: 'stu3', type: 'master', topicId: 'top2', stages: overdueStages };
  assert.equal(isOverdue(overdueStudent), true);
  assert.equal(studentStatus(overdueStudent), 'overdue');

  const doneStudent = { id: 'stu4', type: 'bachelor', topicId: 'top3', stages: makeStages(Array(7).fill('approved')) };
  assert.equal(isCompleted(doneStudent), true);
  assert.equal(studentStatus(doneStudent), 'done');
});

test('supervisorLoad, average, search matching, and reportRows stay accurate', () => {
  const state = {
    supervisors: [{ id: 'sv1', name: 'Karimov Alisher', quota: 3 }],
    topics: [{ id: 'top1', title: 'AI Monitoring Tizimi', supervisorId: 'sv1' }],
    students: [
      { id: 's1', name: 'Valiyev Diyor', university: 'TATU', group: '941-22', type: 'bachelor', topicId: 'top1', supervisorId: 'sv1', progress: 40, originality: 78, stages: makeStages(['approved', 'active']) },
      { id: 's2', name: 'Xasanov Otabek', university: 'TATU', group: '942-22', type: 'master', topicId: null, supervisorId: null, progress: 0, originality: null, stages: makeStages(['active']) },
    ],
  };

  assert.equal(supervisorLoad(state, 'sv1'), 1);
  assert.equal(average([40, 0]), 20);
  assert.equal(matches('valiyev', 'Valiyev Diyor', '941-22'), true);
  assert.equal(MIN_ORIGINALITY.bachelor, 70);
  assert.equal(MIN_ORIGINALITY.master, 80);
  assert.ok(TOPIC_STATUS.archived);
  assert.ok(STUDENT_STATUS.overdue);

  const report = reportRows(state, state.students);
  assert.equal(report.length, 2);
  assert.equal(report[0]['Mavzu'], 'AI Monitoring Tizimi');
  assert.equal(report[1]['Mavzu'], '—');
  assert.equal(daysUntil(new Date().toISOString()), 0);
});

test('Firebase security rules and Cloud Functions enforce UID-based multi-admin RBAC without hardcoded emails', () => {
  const firestoreRules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  const storageRules = fs.readFileSync(path.join(ROOT, 'storage.rules'), 'utf8');
  const functionsCode = fs.readFileSync(path.join(ROOT, 'functions', 'index.js'), 'utf8');

  const legacyEmail = ['usmonaliyevjavlonbek7', 'gmail.com'].join('@');
  assert.equal(firestoreRules.includes(legacyEmail), false);
  assert.equal(storageRules.includes(legacyEmail), false);
  assert.equal(functionsCode.includes(legacyEmail), false);

  assert.match(firestoreRules, /function isSuperAdmin\(\)/);
  assert.match(firestoreRules, /function isAdmin\(\)/);
  assert.match(firestoreRules, /function isActiveStudent\(\)/);
  assert.match(firestoreRules, /match \/admins\/\{adminId\}/);
  assert.match(firestoreRules, /match \/settings\/\{settingId\}/);
  assert.match(firestoreRules, /match \/activityLogs\/\{logId\}/);
  assert.match(firestoreRules, /match \/auditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);
  assert.match(firestoreRules, /match \/assignmentHistory\/\{historyId\}[\s\S]*allow delete: if false;/);
  assert.match(firestoreRules, /'archived'/);

  assert.match(storageRules, /function isAdminClaim\(\)/);
  assert.match(storageRules, /15 \* 1024 \* 1024/);
  assert.match(storageRules, /pdf\|doc\|docx/);

  assert.match(functionsCode, /bootstrapSuperAdmin/);
  assert.match(functionsCode, /manageAdminAccount/);
  assert.match(functionsCode, /timingSafeEqual/);
});

test('Student Portal and Admin Panel share unified Storage and transactional Firestore flows without hardcoded credentials', () => {
  const adminFb = fs.readFileSync(path.join(ROOT, 'src', 'lib', 'firebase.js'), 'utf8');
  const legacyEmail = ['usmonaliyevjavlonbek7', 'gmail.com'].join('@');
  assert.equal(adminFb.includes(legacyEmail), false);
  assert.match(adminFb, /isSuperAdminRole/);

  const studentCtxPath = path.join(ROOT, 'student-portal', 'src', 'store', 'StudentContext.jsx');
  const studentFbPath = path.join(ROOT, 'student-portal', 'src', 'lib', 'firebase.js');
  if (fs.existsSync(studentCtxPath) && fs.existsSync(studentFbPath)) {
    const studentCtx = fs.readFileSync(studentCtxPath, 'utf8');
    const studentFb = fs.readFileSync(studentFbPath, 'utf8');
    assert.equal(studentCtx.includes(legacyEmail), false);
    assert.match(studentCtx, /runTransaction/);
    assert.match(studentCtx, /uploadDocumentToStorage/);
    assert.match(studentCtx, /activityLogs/);
    assert.match(studentFb, /getFirestore/);
  }
});

test('No Firebase service account secrets or live API keys exist in example templates', () => {
  const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  const cfgExample = fs.readFileSync(path.join(ROOT, 'firebase-applet-config.example.json'), 'utf8');
  const templates = [envExample, cfgExample];
  const studentEnvPath = path.join(ROOT, 'student-portal', '.env.example');
  const studentCfgPath = path.join(ROOT, 'student-portal', 'firebase-applet-config.example.json');
  if (fs.existsSync(studentEnvPath)) templates.push(fs.readFileSync(studentEnvPath, 'utf8'));
  if (fs.existsSync(studentCfgPath)) templates.push(fs.readFileSync(studentCfgPath, 'utf8'));

  const keyPrefix = ['AIza', 'Sy'].join('');
  const keyRegex = new RegExp(keyPrefix);
  const pkRegex = new RegExp(['BEGIN', 'PRIVATE', 'KEY'].join(' '));
  for (const content of templates) {
    assert.doesNotMatch(content, keyRegex);
    assert.doesNotMatch(content, /VITE_ADMIN_EMAIL/);
    assert.doesNotMatch(content, pkRegex);
  }
});
