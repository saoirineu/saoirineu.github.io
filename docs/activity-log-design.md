# Design — Activity log and undo

Status: **planned, not started** (2026-12-12). The requester wants it, but not now.

> Ideally, we should have a log of actions taken in the app and the possibility to revert them.
> We should be careful not to mess the database and the app with such functionality.

The design has three layers, built in order. Each one is useful without the next:

0. a free safety net for the whole database;
1. a read-only activity log, which cannot change any data;
2. undo, limited to a short list of collections, with the safeguards below.

## 0. Safety net first (state on 2026-12-12)

- **Point-in-time recovery: off, and stays off.** Firestore gives it no free allowance; it is
  billed from the first byte. The requester accepts it only if it is free.
- **Scheduled backups: none.** Backup storage and restores have no free allowance either.
- **Delete protection: off.** It is free, and it only blocks deleting the whole database.
- **Local backups: stale and partial.** `make backup` (`scripts/backup.js`) last ran on
  2026-06-20. It covers `users`, `churches`, `beverageBatches` and `trabalhos`, but not the
  Sacrament ledger, `icefluDonations`, `churchManagers`, `events` or `catalogs`.

The free safety net:
- Extend `scripts/backup.js` to every collection and subcollection, and run it before any risky
  deploy or bulk change. Reads count against the free 50,000 a day. The requester runs it:
  Claude's production reads through firebase-admin are refused in auto mode.
- Turn on delete protection.

Until both exist, a bad undo, a bad migration or a bad rules change cannot be rolled back.

## 1. Activity log (read-only)

**What it records.** A Cloud Function records every write to an allowlist of collections in
`activityLog`. It never changes the document it observes.

- **Logged:** `users`, `churches`, `churchManagers`, `trabalhos`, `icefluDonations`,
  `sacramentStocks`, `sacramentItems`, `sacramentTransactions`, `catalogs/*`, `events/*` and
  `events/*/registrations/*`.
- **Not logged:** `mailQueue`, `mailEvents`, the events' `capacity` counters, and
  `activityLog` itself (logging it would loop).

**How.** Use `onDocumentWrittenWithAuthContext`, which firebase-functions 7.4 provides. It
passes the writer as `authType` + `authId`, which tells a person's write apart from one made by
our own functions (for example `onWorkSacramentChange` writing `work-*` movements).

- Open question: check on the emulator how an end user's client write is reported.
- If it doesn't give the uid reliably, fall back to `createdBy`/`updatedBy` fields that the
  rules force to equal `request.auth.uid`.

**Entry shape.** The entry id is the event id. Triggers can be delivered more than once, so
this makes a repeat overwrite the same entry rather than add a duplicate. Fields:

- `path`, `collection`, `docId`, `op` (`create` | `update` | `delete`);
- `changes` (updates only): `{ field: { before, after } }`;
- `before` (deletes only): the whole document, so an undo can recreate it;
- `actor`: `{ type, uid }`;
- `at`: the commit time;
- `group`: a hash of the actor and the commit time. Writes saved in one batch share a commit
  time, so a transfer's exit, entry, new batch and possible new stock read as one action.

Keep entries well under Firestore's 1 MiB document limit: an update stores only the fields
that changed.

**Access.** The rules let superadmins read `activityLog` and nobody write it. Only the admin
SDK writes it, so entries cannot be forged from the client.

**Privacy.** Profiles hold personal data, and the log would copy it.
- Store only the fields that changed.
- Decide which profile fields are masked in the log (document numbers, birth date, address).
- Keep entries for 12 months. Delete old ones with a scheduled function: TTL deletes have no
  free allowance, while function deletes fall within the free 20,000 a day.
- `deleteUserAccountCallable` also deletes the entries about that person.

**Viewer.** `/admin/activity`, superadmin only. It filters by collection, person and date, and
each action expands into its field-by-field changes.

**Cost.** One function run and one write per logged write. At the portal's volume (hundreds of
writes a day at most) that stays within the free allowances.

## 2. Undo

Undo restores the state before a logged action. These safeguards keep it from damaging data:

1. **It never overwrites later work.** Each document must still be exactly as the action left
   it. Otherwise the undo is refused, and the screen shows what changed since.
2. **It runs with the clicker's own permissions, not admin powers.** It runs in the browser,
   in a Firestore transaction, as the person clicking. The rules therefore still enforce every
   invariant: Sacrament stays custodian-only, a transport refund must match its rate, a
   reviewed donation keeps its receipt. Nothing goes through the admin SDK, which bypasses the
   rules.
3. **All or nothing, with a preview.** A grouped action is undone in one transaction, after a
   preview of every document and field that will change.
4. **Undo is logged.** The undo is itself an action, so it can be undone.
5. **Records the server maintains are never edited directly.** This covers
   `sacramentTransactions/work-*`, the capacity counters, `mailQueue`, `mailEvents`, and
   fields that functions write on `users`. Undo the source document instead, and let the
   existing functions recompute: undoing a work record makes `onWorkSacramentChange` rewrite
   its Daime movements.

**Shown as not reversible:**
- emails already sent;
- sign-ins, passwords and deleted Auth accounts;
- uploaded receipts (the Storage rules refuse overwrites on purpose);
- anything outside Firestore.

**Side effects to check before enabling undo per collection.** An undo is a write, so it fires
the same triggers as any write. Some of them send email:

- `onUserApprovalPending`, `onUserApprovalDecision`;
- `onEventRegistration`, `onRegistrationBothApproved`;
- `onSacramentTransferEntry`: undoing a deleted transfer recreates its entry, which would email
  the leader again.

Each of those collections needs either a guard (the trigger ignores writes marked as undo) or
a warning in the preview.

**Server timestamps.** Restoring a document restores its old `updatedAt`. Rules that require
`updatedAt == request.time` would refuse it, so the restored document carries a fresh
timestamp instead.

**First allowlist:** `churches`, `trabalhos`, `icefluDonations` (not their receipts),
`sacramentStocks`, `sacramentItems`, plain (non-work) `sacramentTransactions`, and profile
fields of `users`. Extend it only after a period of use.

**Tests.** For each allowlisted collection, emulator tests that check:
- an undo restores the earlier state;
- an undo is refused when the document changed since;
- the rules still refuse what they refuse today, for example an admin undoing a Sacrament
  change.

## Effort

- Safety net: under an hour.
- Activity log: about 1–2 days, including the viewer.
- Undo: about 2–3 days for the first allowlist.

Related: [view-as-design.md](view-as-design.md) (testing as other users), which plans to log
its sessions here.
