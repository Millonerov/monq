# Monq Security Specification & Invariants

## 1. Data Invariants
1. **Identity Isolation**: Private user documents (`/users/{userId}`) containing email, subscription state, and Telegram ID are strictly readable and writable only by `request.auth.uid == userId`. Public creator cards reside in `/users_public/{userId}` with zero PII.
2. **Permanent Telegram Handle Integrity**: A `/telegram_links/{handleKey}` document binds a Telegram `@username` permanently to its `ownerUid`. No other user may overwrite or steal an existing handle.
3. **Track & Playlist Ownership**: Users can only create tracks/playlists with `ownerUid == request.auth.uid` and cannot mutate `ownerUid` or `createdAt` after creation. Private tracks/playlists (`isPublic == false`) are strictly invisible to non-owners in both `get` and `list` queries.
4. **Fixed 199 Stars Subscription Invariant**: Every `/subscriptions/{userId}` record strictly enforces `amountStars == 199`, `currency == 'XTR'`, and `status == 'active'`, ensuring client writes cannot spoof pricing or currency.
5. **Decommissioned Legacy Collections**: Legacy `/donations/{donationId}` and `/creator_stats/{creatorKey}` collections are hard-locked (`allow read, write: if false;`) after moving exclusively to Telegram Stars subscriptions.
6. **Subcollection Master Gate**: `/users/{userId}/likes/{trackId}` verifies `isOwner(userId)` and bounded fields.

## 2. Dirty Dozen Attack Payloads (All Must Yield PERMISSION_DENIED)
1. **Unauthenticated Track Create**: Anonymous request creating `/tracks/t1` -> Denied by `isSignedIn()`.
2. **Identity Spoofing on Track**: Signed-in user A creates `/tracks/t2` with `ownerUid: "userB"` -> Denied by `data.ownerUid == request.auth.uid`.
3. **Private Playlist Scrape**: User B queries `/playlists` without `isPublic == true` filter -> Denied by `allow list` checking `resource.data.isPublic == true || resource.data.ownerUid == request.auth.uid`.
4. **PII Leak Attempt**: User B reads `/users/userA` -> Denied by `isOwner(userId)`.
5. **Shadow Ghost Field Injection**: User A adds `isAdmin: true` or `isVerified: true` to `/users/userA` -> Denied by `data.keys().hasOnly(...)`.
6. **Subscription Price Tampering**: User A creates `/subscriptions/userA` with `amountStars: 0` or `currency: "USD"` -> Denied by `data.amountStars == 199 && data.currency == 'XTR'`.
7. **Immutable Field Overwrite**: User A updates `/playlists/p1` changing `ownerUid` or `createdAt` -> Denied by `incoming().ownerUid == existing().ownerUid` & `affectedKeys().hasOnly(...)`.
8. **ID Poisoning**: Creating `/tracks/` with 300-char ID or invalid characters (`../hack`) -> Denied by `isValidId(trackId)`.
9. **Resource Exhaustion (1MB String)**: Creating `/tracks/t3` with 500KB `title` -> Denied by `title.size() <= 140`.
10. **Unbounded Array Injection**: Updating `/playlists/p1` with `trackIds` array of 500 items -> Denied by `trackIds.size() <= 100`.
11. **Timestamp Forgery**: Creating `/track_comments/c1` with backdated `createdAt` (`!= request.time`) -> Denied by `incoming().createdAt == request.time`.
12. **Telegram Handle Hijack**: User B updates `/telegram_links/monq` owned by User A -> Denied by `existing().ownerUid == request.auth.uid`.
