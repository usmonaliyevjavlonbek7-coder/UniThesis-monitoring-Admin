# UniThesis Firebase Security Specification

## 1. Data Invariants
1. **Strict UID-Based RBAC (Zero Hardcoded Emails)**: No single email address is hardcoded in security rules, Cloud Functions, or frontend code. Administrator access is determined exclusively by UID-matched records in `/admins/{uid}` and `/users/{uid}` with `role in ['super_admin', 'admin']` and `isActive == true`.
2. **No Self-Assigned Privileged Roles & Hijack-Proof First Super Admin**: A regular user cannot self-assign `super_admin`, `admin`, `supervisor`, or `student` privileges. First Super Admin setup occurs strictly server-side via secret-protected Cloud Function (`bootstrapSuperAdmin`) or trusted Admin SDK/Console provisioning. Subsequent admins are onboarded only via `/invites/{inviteId}` or direct `/admins/{uid}` provisioning by an active `super_admin`.
3. **Active Account Enforcement (Blocking System)**: Blocked accounts (`isActive == false` on `/admins/{uid}`, `/users/{uid}`, or `/students/{id}`) cannot claim invites, reserve topics, submit applications, upload documents, submit stages for review, or write notifications/activities.
4. **PII Isolation**: Emails and phone numbers live strictly in `/admins/{adminId}`, `/users/{userId}`, `/invites/{inviteId}`, `/students/{id}/private/contact`, and `/supervisors/{id}/private/contact`, readable only by the owner or active admin.
5. **Immutable Ownership, Audit Logs & History**: `createdAt`, `uploadedAt`, `studentUid`, `authorUid`, and `/auditLogs/*` are immutable after creation; `/auditLogs/*` cannot be updated or deleted by any client. `/assignmentHistory/*` cannot be deleted.
6. **Assignment & Quota Integrity**: Topic reservations and assignments use Firestore transactions (`runTransaction`), guaranteeing zero race conditions and enforcing `activeCount <= quota` and valid state transitions.

## 2. The "Dirty Dozen" Payloads (Expected `PERMISSION_DENIED`)
1. **Unauthenticated read on `/students`**: Anonymous client attempts `getDocs(collection(db, 'students'))`.
2. **Self-assigned `super_admin` or `admin` privilege**: Any Google user attempts `setDoc(doc(db, 'admins', uid), { role: 'super_admin' })` or `setDoc(doc(db, 'users', uid), { role: 'admin' })` without a valid matching unused invite.
3. **Role escalation via Update**: Authenticated `admin` or `student` updates `/users/{uid}` or `/admins/{uid}` changing `role` to `'super_admin'`.
4. **Blocked account write**: Blocked student or blocked admin (`isActive: false`) attempts to submit `/applications/{id}`, `/documents/{id}`, or mutate `/topics/{id}`.
5. **Shadow field injection on Topic create**: Client sends `topics/{id}` with extra ghost field `isVerified: true`.
6. **ID poisoning**: Client attempts write to `/topics/` with a 200-character ID containing invalid characters (`../../hack`).
7. **PII scraping across users**: Non-admin user attempts `getDoc` on `/admins/{uid}` or `/students/studentB/private/contact`.
8. **Unverified email bypass**: Auth token with `email_verified: false` attempts to claim an invite or create an application.
9. **Student tampering with progress/originality/isActive**: Student updates `/students/{studentId}` attempting to set `progress: 100` or `isActive: true`.
10. **Audit log tampering**: `super_admin` or ordinary user attempts to update or delete `/auditLogs/{logId}`.
11. **Backdated timestamp spoofing**: Client creates a comment, `activityLogs`, or `auditLogs` entry with `createdAt` backdated instead of `request.time`.
12. **List query scraping on notifications or admins**: Student A attempts `getDocs(collection(db, 'notifications'))` without `recipientUid == request.auth.uid` or `getDocs(collection(db, 'admins'))`.
