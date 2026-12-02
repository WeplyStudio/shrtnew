# Security Specification: NusaDomain Firestore Rules

## 1. Data Invariants
1. **Authentication & Verification**: All reads and writes require a signed-in user (`request.auth != null`) with `request.auth.token.email_verified == true`.
2. **Subdomain Ownership & Admin Hierarchy**: A subdomain document at `/subdomains/{subdomainId}` can only be created if `ownerId == request.auth.uid` and `ownerEmail == request.auth.token.email`. It can only be read, listed, updated, or deleted by its owner (`resource.data.ownerId == request.auth.uid`) or a verified administrator (`isAdmin()`).
3. **Master Gate for DNS Records**: A DNS record at `/subdomains/{subdomainId}/records/{recordId}` can only be read or mutated if the parent `/subdomains/{subdomainId}` exists and belongs to `request.auth.uid` (or the user is `isAdmin()`).
4. **Immutable Ownership & Timestamps**: `ownerId`, `ownerEmail`, `subdomain`, `rootDomain`, `fullDomain`, and `createdAt` cannot be altered during updates. `createdAt` on create and `updatedAt` on update must match `request.time`.
5. **Strict Schema & Size Boundaries**: Every string field enforces strict `.size()` limits matching `firebase-blueprint.json`, and every write validates exact key sets via `.keys().hasAll()` and `.keys().hasOnly()`.

## 2. The "Dirty Dozen" Payloads
1. **Identity Spoofing on Subdomain Create**: Creating `/subdomains/toko-nusadomain-id` with `ownerId: "victim-uid"` when `request.auth.uid == "attacker-uid"`.
2. **Unverified Email Admin Spoof**: Calling admin update with `email: "weply.my.id@gmail.com"` where `email_verified == false`.
3. **Shadow Field Injection**: Updating `/subdomains/toko-nusadomain-id` with an extra key `isSuperAdmin: true`.
4. **Resource Poisoning (1MB String)**: Setting `targetValue` to a 10,000-character string exceeding `maxLength: 255`.
5. **ID Poisoning**: Creating a document with ID containing spaces or special characters outside `^[a-zA-Z0-9_\-]+$`.
6. **Timestamp Forgery**: Creating a subdomain with a client-supplied past timestamp instead of `request.time`.
7. **Orphaned DNS Record Creation**: Creating `/subdomains/nonexistent/records/rec1` when parent `/subdomains/nonexistent` does not exist.
8. **Cross-Tenant Subcollection Hijack**: Creating a DNS record under another user's subdomain `/subdomains/victim-sub/records/rec1`.
9. **Immutable Field Mutation**: Updating `subdomain` or `createdAt` on an existing `/subdomains/{subdomainId}` document.
10. **PII / Blanket List Scraping**: Executing an unfiltered `list` query on `/subdomains` as a non-admin user to harvest `ownerEmail` values of other users.
11. **Enum Bypass**: Setting `recordType` to `"INVALID_TYPE"` or `status` to `"hacked"`.
12. **Score Out-of-Bounds**: Setting `securityScore` to `999` or `-50` outside `[0, 100]`.
