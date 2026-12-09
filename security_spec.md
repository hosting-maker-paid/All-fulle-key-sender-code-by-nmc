# Security Specification & Payload TDD

## 1. Data Invariants
1. Every document in `/users/{userId}` must belong strictly to the authenticated, email-verified user (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. `uid` and `createdAt` are immutable once created (`incoming().uid == existing().uid` and `incoming().createdAt == existing().createdAt`).
3. Client-forged timestamps outside a strict ±60s window around `request.time` are rejected (`isValidServerTimestamp` on `createdAt`/`updatedAt`).
4. No unverified or cross-user reads/listings are permitted on `/users/{userId}` (PII isolation).
5. All strings strictly enforce length caps matching `firebase-blueprint.json` (`uid <= 128`, `email <= 200`, `displayName <= 120`, `photoURL <= 500`, `activeKey <= 64`).

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated write to `/users/uid1`: denied by `isSignedIn()`.
2. Unverified email (`email_verified: false`) writing to `/users/uid1`: denied by `isVerifiedUser()`.
3. Cross-user read `/users/otherUid`: denied by `isOwner(userId)`.
4. Blanket collection query `list` on `/users`: denied (no `allow list`).
5. Identity spoofing (`uid: "victimUid"` inside `/users/attackerUid`): denied by `incoming().uid == request.auth.uid`.
6. Ghost/shadow field injection (`isAdmin: true` or `role: "vip"`): denied by `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
7. Oversized `userId` path variable (>128 chars or invalid chars): denied by `isValidId(userId)`.
8. Oversized `displayName` (>120 chars) or `activeKey` (>64 chars): denied by `.size()` bounds.
9. Client-forged backdated/future `createdAt` timestamp on create (outside `request.time ± 60s`): denied by `isValidServerTimestamp(incoming().createdAt)`.
10. Mutating immutable `uid` or `createdAt` during update: denied by `affectedKeys().hasOnly(['email', 'displayName', 'photoURL', 'activeKey', 'updatedAt'])`.
11. Deleting another user's profile: denied (delete disabled for clients).
12. Write to undeclared collection `/secrets/1`: denied by default-deny catch-all `match /{document=**}`.
