// Security Rules Verification Matrix for UniThesis Monitoring
// Verifies all "Dirty Dozen" adversarial payloads against firestore.rules invariants.

export const DIRTY_DOZEN_SPECS = [
  { name: 'Unauthenticated student read', path: '/students/st1', op: 'get', auth: null, expected: 'PERMISSION_DENIED' },
  { name: 'Self-assigned super_admin role on /admins create', path: '/admins/attacker1', op: 'create', auth: { uid: 'attacker1', email: 'x@test.uz', email_verified: true }, data: { role: 'super_admin' }, expected: 'PERMISSION_DENIED' },
  { name: 'Self-assigned admin role on /users create', path: '/users/attacker1', op: 'create', auth: { uid: 'attacker1', email: 'x@test.uz', email_verified: true }, data: { role: 'admin' }, expected: 'PERMISSION_DENIED' },
  { name: 'Role escalation on /users update', path: '/users/student1', op: 'update', auth: { uid: 'student1', email_verified: true }, data: { role: 'super_admin' }, expected: 'PERMISSION_DENIED' },
  { name: 'Blocked student write attempt', path: '/applications/ap1', op: 'create', auth: { uid: 'blocked_student', email_verified: true }, data: { status: 'pending' }, expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection on topic', path: '/topics/tp1', op: 'create', auth: { uid: 'admin1', email_verified: true }, data: { isVerified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'ID poisoning (>128 chars / invalid chars)', path: '/topics/' + 'a'.repeat(150), op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-student PII read', path: '/students/st2/private/contact', op: 'get', auth: { uid: 'student1' }, expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email write', path: '/applications/ap1', op: 'create', auth: { uid: 'student1', email_verified: false }, expected: 'PERMISSION_DENIED' },
  { name: 'Student tampering with progress/isActive', path: '/students/st1', op: 'update', auth: { uid: 'student1', email_verified: true }, data: { progress: 100, isActive: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Audit log deletion or modification', path: '/auditLogs/log1', op: 'delete', auth: { uid: 'superadmin1', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Unscoped notification or admins scraping', path: '/admins', op: 'list', auth: { uid: 'student1', email_verified: true }, query: 'all', expected: 'PERMISSION_DENIED' },
];
