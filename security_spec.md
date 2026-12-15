# Case Assist Security Specification (Phase 0)

## 1. Data Invariants
1. A user profile at `/users/{userId}` can only be created with `role == "citizen"` unless the caller is a verified Admin, preventing self-assigned privilege escalation to `lawyer`, `police`, or `admin`.
2. A complaint at `/complaints/{complaintId}` cannot be created on behalf of another user (`complainantId == request.auth.uid`), and its `createdAt` / `updatedAt` timestamps must match `request.time`.
3. Once a complaint reaches a terminal state (`Resolved` or `Closed`), non-admin updates are blocked.
4. Subcollection records (`/complaints/{complaintId}/messages/{messageId}` and `/complaints/{complaintId}/timeline/{eventId}`) inherit access strictly from the parent `/complaints/{complaintId}` via `get()`/`existsAfter()`, ensuring only the complainant, verified counsel/police authorized for the case, or Admin can read or write.
5. List queries on `/complaints` are enforced rule-side against `resource.data` (`complainantId == request.auth.uid`, or verified Lawyer/Police scope, or Admin).

## 2. Adversarial Test Vectors ("Dirty Dozen")
1. **Privilege Escalation on Signup**: Citizen creates `/users/{uid}` with `role: "admin"` -> MUST FAIL (`PERMISSION_DENIED`).
2. **Self-Role Upgrade**: Citizen updates own `/users/{uid}` changing `role` to `"police"` -> MUST FAIL (`PERMISSION_DENIED`).
3. **Shadow Ghost Field Injection**: Citizen creates complaint with extra undocumented field `isPoliceApproved: true` -> MUST FAIL (`hasOnly` check).
4. **Identity Spoofing on Complaint**: User A creates complaint with `complainantId: "userB"` -> MUST FAIL (`complainantId == request.auth.uid`).
5. **Path ID Poisoning**: User creates complaint with 300-char ID or invalid characters `../admin` -> MUST FAIL (`isValidId`).
6. **Oversized Payload / Denial of Wallet**: User submits 100KB `summary` or 50-item `legalSections` array -> MUST FAIL (`size()` caps).
7. **Array Element Type Poisoning**: User submits `legalSections: [12345]` -> MUST FAIL (`legalSections[0] is string`).
8. **Timestamp Forgery**: User submits backdated `createdAt` or `updatedAt` != `request.time` -> MUST FAIL (`request.time` check).
9. **Terminal State Bypass**: User updates a `Closed` complaint's `status` back to `Submitted` -> MUST FAIL.
10. **Cross-Tenant Complaint Snooping**: Citizen B reads or lists Citizen A's complaint -> MUST FAIL.
11. **Unverified Email Spoofing**: Request with `email_verified: false` tries to write -> MUST FAIL.
12. **Orphaned Subcollection Message**: User writes message into `/complaints/nonexistent/messages/m1` -> MUST FAIL (`Master Gate`).
