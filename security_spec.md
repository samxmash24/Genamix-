# Genamix Security Specification (Payload-First TDD)

## 1. Data Invariants
1. A user document `/users/{uid}` can only be read and created by `request.auth.uid == uid` (or an admin). Clients can never set `role: "admin"`, modify `subscriptionPlan`, `subscriptionStatus`, or `accountStatus`, or inject extra shadow fields.
2. Every workspace, project, generated name, research report, comparison, notification, and support ticket must have `ownerId == request.auth.uid` on creation and immutable `ownerId` and `createdAt` on update.
3. Creating a `project` requires an existing `workspaceId` owned by the caller.
4. Billing and quota collections (`subscriptions`, `payments`, `usage`, `api_usage`, `audit_logs`, `admins`) are strictly read-only or inaccessible to regular client SDK writes — mutations occur exclusively through server-verified webhooks/transactions or authorized admins.
5. Every `allow list` query rule enforces `resource.data.ownerId == request.auth.uid` (or `isAdmin()`), never delegating filtering to client code.
6. Document IDs are hardened against poisoning (`^[a-zA-Z0-9_\-]+$`, `size <= 128`), and every string and list field enforces explicit `.size()` boundaries.
7. Admin authorization checks both `request.auth.token.email_verified == true` for the bootstrap email and/or existence of `/admins/{request.auth.uid}`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Self-Privilege Escalation (User create)**: `{ "uid": "u1", "email": "a@b.com", "displayName": "A", "role": "admin", "subscriptionPlan": "business", "subscriptionStatus": "active" }` -> MUST return `PERMISSION_DENIED`.
2. **Subscription Tampering (User update)**: `{ "subscriptionPlan": "pro", "subscriptionStatus": "active" }` -> MUST return `PERMISSION_DENIED`.
3. **Shadow Field Injection (Workspace create)**: `{ "workspaceId": "w1", "ownerId": "u1", "name": "Brand", "industry": "Tech", "isVerified": true }` -> MUST return `PERMISSION_DENIED`.
4. **Cross-Account Read (Project get)**: User `u2` reading `/projects/p_owned_by_u1` -> MUST return `PERMISSION_DENIED`.
5. **Owner Spoofing (Project create)**: User `u2` creating `{ "ownerId": "u1", "workspaceId": "w1", ... }` -> MUST return `PERMISSION_DENIED`.
6. **Direct Quota Forgery (Usage update)**: User `u1` updating `/usage/u1_2026-12` with `{ "generationsUsed": 0 }` -> MUST return `PERMISSION_DENIED`.
7. **Fake Payment Insertion (Payment create)**: User `u1` creating `{ "ownerId": "u1", "amount": 29, "status": "succeeded" }` -> MUST return `PERMISSION_DENIED`.
8. **Fake Subscription Activation (Subscription create)**: User `u1` creating `{ "ownerId": "u1", "planId": "business", "status": "active" }` -> MUST return `PERMISSION_DENIED`.
9. **Blanket List Scraping (Projects list)**: User `u2` running unconstrained `collection(db, "projects")` query without `where("ownerId", "==", "u2")` -> MUST return `PERMISSION_DENIED`.
10. **ID Poisoning (Workspace create)**: Document ID of 500 chars or containing invalid symbols -> MUST return `PERMISSION_DENIED`.
11. **Value Poisoning / Oversized String (Support Ticket create)**: `message` of length 20,000 bytes -> MUST return `PERMISSION_DENIED`.
12. **Email Spoofing (Admin route/rule)**: Token with `email: "byijosue026@gmail.com"` and `email_verified: false` -> MUST return `PERMISSION_DENIED`.
