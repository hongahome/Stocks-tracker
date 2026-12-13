# Security Specification — Single-Stock Discipline War Room

## 1. Data Invariants
1. **Strict Owner Isolation**: All private financial data (`/users/{userId}` and subcollections `blueprints`, `experimentTrades`, `reclaimWatch`, `customQuotes`) is strictly readable and writable ONLY when `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.uid == userId`.
2. **Master Gate Parent Existence**: No subcollection record (`blueprints`, `experimentTrades`, `reclaimWatch`, `customQuotes`) can be read or written unless the parent `/users/{userId}` document exists.
3. **Zero PII in Firestore**: No emails, phone numbers, or addresses are stored in Firestore documents; identity binding relies exclusively on `ownerUid == request.auth.uid`.
4. **Immutable Ownership & Timestamps**: `ownerUid` and `createdAt` are immutable after document creation. Server `request.time` is strictly enforced on `createdAt` (create) and `updatedAt` (create/update).
5. **Terminal State Locking**: Once a `BlueprintCardDoc` reaches `stage == 'exited'`, subsequent updates are forbidden. `ExperimentTradeDoc` and `StoppedReclaimDoc` are append-only/deletable (updates forbidden).
6. **Strict Schema & Bounds**: Every string has `.size()` bounds; every ID matches `^[a-zA-Z0-9_\-]+$`; `watchlist` array is bounded `<= 50` with string type check on element 0; no ghost/shadow keys permitted.
7. **Public Market Temperature Log (`/marketTemperatures/{entryId}`)**: Publicly readable (`get` / `list` gated by `resource.data.isPublic == true`) with date-keyed IDs (`YYYY-MM-DD`); writable ONLY by email-verified signed-in users (`isVerifiedUser()`), with `authorUid == request.auth.uid` on create and author-or-admin (`hongahome@gmail.com`) enforcement + strict `affectedKeys().hasOnly(...)` on update and delete. `twTemp`/`usTemp` bounded `0..100`, `drawdown60dPct` bounded `-100..100`, and `leadingSectors`/`laggingSectors` strictly bounded to 3 string items (1–40 chars each).

## 2. The "Dirty Dozen" Attack Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/uid_owner` with `auth == null` -> DENIED.
2. **Cross-User Read (IDOR)**: `GET /users/uid_victim/blueprints/bp_1` authenticated as `uid_attacker` -> DENIED.
3. **Unverified Email Write**: `CREATE /users/uid_attacker` with `auth.token.email_verified == false` -> DENIED.
4. **Identity Spoofing on Create**: `CREATE /users/uid_attacker/blueprints/bp_1` with `{ ownerUid: "uid_victim", ... }` -> DENIED.
5. **Shadow / Ghost Field Injection**: `CREATE /users/uid_owner` with all valid fields plus `{ isAdmin: true }` -> DENIED via `keys().hasOnly(...)`.
6. **Client Forged Timestamp**: `CREATE /users/uid_owner` with `{ createdAt: Timestamp(2020-01-01) }` (`!= request.time`) -> DENIED.
7. **ID Poisoning Attack**: `CREATE /users/uid_owner/blueprints/<200-char-invalid-chars!@#>` -> DENIED via `isValidId(cardId)`.
8. **Immutable Owner Mutation on Update**: `UPDATE /users/uid_owner/blueprints/bp_1` changing `ownerUid` -> DENIED via `affectedKeys().hasOnly(...)` + immutability guard.
9. **Terminal State Resurrection**: `UPDATE /users/uid_owner/blueprints/bp_exited` where `existing().stage == 'exited'` attempting to change `stage` back to `'bought'` -> DENIED.
10. **Settled Ledger Tampering**: `UPDATE /users/uid_owner/experimentTrades/exp_1` attempting to modify `pnlNtd` -> DENIED (`allow update: if false`).
11. **Value Poisoning / Denial of Wallet**: `UPDATE /users/uid_owner/blueprints/bp_1` with `note` of 5,000 characters or `watchlist` of 500 items -> DENIED via `isValidBlueprintCard()` / `isValidUserProfile()`.
12. **Orphaned Subcollection Write**: `CREATE /users/uid_new/blueprints/bp_1` before parent `/users/uid_new` exists -> DENIED via Master Gate `parentUserExists(userId)`.
