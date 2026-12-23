# H.M TRADERS — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Workspace Ownership**: Every document lives under `/workspaces/{workspaceId}` where `workspaceId == request.auth.uid`. No user can read, list, create, update, or delete another user's workspace or subcollections.
2. **Verified Email Mandate**: All read and write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Master Gate Relational Sync**: Every subcollection document (`products`, `parties`, `invoices`, `salesReturns`, `purchases`, `payments`, `expenses`) verifies via `get()` that `/workspaces/{workspaceId}` exists and its `ownerId == request.auth.uid`, and enforces `ownerId == request.auth.uid` on both incoming and existing documents.
4. **PII Isolation**: Customer and supplier contact details (`phone`, `address`, `contactPerson`) inside `/workspaces/{workspaceId}/parties/{partyId}` are strictly restricted to the verified workspace owner (`isWorkspaceOwner`). No blanket `isSignedIn()` reads exist.
5. **Anti-Update-Gap & Strict Keys**: Every `create` enforces `hasAll` + `hasOnly` with exact schema keys, every `update` wraps logic inside `isValid[Entity](incoming())` and explicit `affectedKeys().hasOnly(...)` action branches, and `ownerId` + `createdAt` are immutable after creation.
6. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
7. **Denial-of-Wallet & Path Hardening**: All single-document operations validate `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), all strings enforce explicit `.size()` caps matching `firebase-blueprint.json`, and all line-item arrays enforce `.size() <= 100`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `get(/workspaces/uid_1/products/prod_1)` with `auth == null`.
2. **Unverified Email Spoof**: `create(/workspaces/uid_1)` with `auth.uid == "uid_1"` and `auth.token.email_verified == false`.
3. **Cross-Tenant PII Leak**: `get(/workspaces/uid_1/parties/party_raees)` with `auth.uid == "uid_2"`, `email_verified == true`.
4. **Cross-Tenant List Scrape**: `list(/workspaces/uid_1/invoices)` with `auth.uid == "uid_2"`.
5. **Identity Spoofing on Create**: `create(/workspaces/uid_1/products/prod_x)` with `{ ownerId: "uid_2", ... }`.
6. **Shadow Field Injection**: `create(/workspaces/uid_1/products/prod_x)` including ghost field `{ isAdmin: true, ... }`.
7. **Immutable Field Tampering**: `update(/workspaces/uid_1/invoices/inv_1)` attempting to change `ownerId` or `createdAt`.
8. **Client-Forged Timestamp**: `create(/workspaces/uid_1/expenses/exp_1)` with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
9. **Path ID Poisoning**: `create(/workspaces/uid_1/products/bad$id..123)` containing invalid characters or `> 128` chars.
10. **Oversized String DoW**: `create(/workspaces/uid_1/parties/party_big)` with `notes` string of length `5000` (`maxLength: 500`).
11. **Unbounded Array Poisoning**: `create(/workspaces/uid_1/invoices/inv_big)` with `items.length == 150` (`> 100`) or invalid non-map `items[0] = "evil"`.
12. **Orphan Subcollection Write**: `create(/workspaces/uid_new/products/prod_1)` before `/workspaces/uid_new` parent document exists.
