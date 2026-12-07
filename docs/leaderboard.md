# Opt-in leaderboard

The community leaderboard is separate from local recording. ClickPulse remains offline for activity data until a user explicitly joins with an invitation code and nickname.

## Data boundary

When joined, the client may upload only:

- the member's chosen nickname and optional processed avatar;
- the Shanghai calendar date;
- absolute daily keyboard and mouse totals;
- the membership token needed to authenticate the request.

The client does not upload typed text, specific key identities, application names, pointer positions, minute-level events, the local SQLite database, or historical lifetime totals. Avatars are cropped locally, re-encoded as WebP without source metadata, and bounded to 200 KiB before upload.

The leaderboard offers three rankings from the same Shanghai-calendar daily totals: today, Monday through Sunday, and an all-time cumulative ranking. The cumulative ranking sums only the daily totals a member has already synced to the service, so it covers each member from their first upload and cannot include local history that was never uploaded; the client still does not upload lifetime totals. Titles (称号) apply only to the today and week boards, because a cumulative board never resets. A client that reaches a service deployment predating this ranking hides the cumulative tab and falls back to today instead of failing, so app and service can be updated in either order. Absolute daily values make retries idempotent. When one uploaded day is lower than the stored total, the service keeps that stored day as a whole, uploads the rest of the batch, and reports the kept dates back to the client. A day is kept or accepted as a unit, so a day whose keyboard count rose while its mouse count fell is kept at the stored values for both counters; an upload only fails when a value is implausibly large or the payload is malformed.

Membership credentials are generated randomly. The server stores only their SHA-256 hashes. Invitation codes are also stored only as hashes and can expire, have limited active-member capacity, or be revoked. Joining occupies one slot; leaving releases that slot so a still-valid invitation can be used again. The maintainer creates and manages them through the password-protected `/admin` page; plaintext codes are returned only once at creation. A member can remove their avatar or leave the leaderboard; leaving deletes the member, daily totals, and avatar from the service.

## Member activity

Joined members can open another member's activity detail: a 30-day view of the same absolute daily keyboard and mouse totals that already feed the ranking, plus a short summary (total events, active days, and peak day). This is a detail view of already-public aggregate numbers, not a new data source — the client still never uploads per-key, per-app, or per-minute information.

This detail is **off by default** for every member. A member must explicitly enable it in their leaderboard profile; the server enforces the flag on every request and returns an error for members who have not opted in. A member can always view their own detail regardless of the flag.

## Service boundary

The API runs independently at `clickpulse.fangdutex.cn` with a dedicated PostgreSQL database, process, port, deployment directory, and private avatar directory. It does not share the pinyin application's database or files. See [`server/README.md`](../server/README.md) for deployment details.

Server-side rate limits and anomaly bounds discourage accidental or casual abuse. Administrator login uses a memory-hard password hash, a short-lived secure cookie, same-origin checks, and rate limiting. A desktop client ultimately controls the numbers it reports, so this is a community feature rather than a cheat-proof competition.

## Data repair

Leaderboard data is repair-only from the desktop client's point of view: a member who reinstalls the application can sign back in with a recovery code, but only the server-side daily totals survive. The `/admin` page therefore exposes a **member data** view (成员数据) for the maintainer:

- search members by nickname, ordered by most recent sync, with today and week totals, device count, and the last sync time;
- inspect one member's last 30 days of daily values and its signed-in devices;
- overwrite a single day with an exact keyboard and mouse total when a member's numbers are visibly wrong;
- sign out a stale device that keeps consuming an old token;
- reissue all recovery codes for a member and show the plaintext once, which is the fastest fix when a member lost their codes;
- merge a duplicate membership into the kept one. A merge keeps the larger value of each day, deletes the duplicate member together with its devices and remaining totals, and returns its invitation slot; the administrator must type the duplicate nickname to confirm.

Every repair is logged as a warning on the server. Rewriting a day bypasses the client's monotonic check by design, so it changes both the local member view and the ranking on the next page load.
