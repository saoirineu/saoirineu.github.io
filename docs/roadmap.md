# Roadmap

What to fix and build next, from a review of the code and the docs on 2026-12-22.

- **Size:** S is a contained change, M touches several places or needs a decision, L is a
  project of its own.
- **Numbers do not change.** Delete a task when it is done, and give a new one the next free
  number, so that "task 3" keeps its meaning in other docs and in commits.
- This repository is public. Security and privacy work is tracked outside it, and nothing here
  should name members or quote internal notes.

## Start here

1. Tasks 1, 2 and 3: each one can stop an event registration, and only someone who knows the
   workaround gets it moving again.
2. Task 9: a security update of the development server.
3. Task 10: today a push to `main` publishes the site without running a single test.

## Bugs

| # | Problem | Size |
| --- | --- | --- |
| 1 | A registration approved after an interview goes no further | S |
| 2 | Correcting the leader's email leaves the registration without a valid link | M |
| 3 | A "/" in a room type's name blocks registrations for it | S |
| 4 | A refused registration keeps its place | S |
| 5 | Closing an event hides it from the people registered | M |
| 6 | Emptying an optional field does not save | S |
| 7 | The "who initiated me" suggestions are always empty for members | S |
| 8 | What the leader writes, and blocked reviews, are not shown to anyone | S |

### 1. Approval after an interview

When the leader records a positive interview, `computeLeaderResponse()` in
[leaderDecision.ts](../functions/src/leaderDecision.ts) changes `interview` and leaves
`leaderApproval` at `approved-interview`. The payment email and the final confirmation both
wait for `approved`, so neither is sent. A negative interview has the same problem: the person
is not told. Reproduced with the compiled function.

*Fix:* have the outcome also set `leaderApproval` to `approved` or `rejected`, and extend its
unit tests. Then look for registrations with `interview.status` set and `leaderApproval` still
at `approved-interview`: they are stuck.
*Until then:* the leader can press "Approve" after recording the outcome.

### 2. Correcting the leader's email

The review link is signed for the leader's address, and it is emailed only when the
registration is created. If the person corrects the address, the old link stops working and no
new one goes out. Reproduced with the compiled token code.

*Fix:* send a new link when `centerLeaderEmail` changes before the leader has answered, within
the same daily allowance, and add a "resend the link" button to the registrations page.
*Until then:* `make leader-link` ([events.md](events.md#review-links)).

### 3. A slash in a room type's name

Each room type is counted in a document named after it, `events/{id}/capacity/{name}`, and a
"/" makes that path invalid. "Camera 3/4 posti" is a natural name to type. Reproduced with the
paths the page and the server build: both throw an error.

*Fix:* refuse "/" in `validateEventInput()` ([events.ts](../frontend/src/lib/events.ts)) with a
message that says why. Better still, give room types an id of their own, which also lets them
be renamed.

### 4. A refused registration keeps its place

A refusal by the leader or of the payment is recorded, but the status stays `pending`, which
holds a place until an event admin changes it.

*To decide:* should the leader's refusal set the status to `rejected` by itself?

### 5. Closing an event

Only event admins can read an event that is not `published`. Once an event is `closed`, the
people registered see "event not found" instead of their registration, in the weeks when they
need it most. Reproduced on the emulator.

*Fix:* let the rules serve `closed` events too, and have the page show the registration without
the form. Until then, leave an event published until it is over.

### 6. Emptying an optional field

`updateChurch()` ([works.ts](../frontend/src/lib/works.ts)) and `updateEvent()`
([events.ts](../frontend/src/lib/events.ts)) drop empty values instead of deleting the field.
The page says "saved" and the old value stays. It matters most for a church leader's email,
which keeps receiving transfer confirmations. `updateStock()`, `updateItem()` and
`updateTransaction()` in [sacrament.ts](../frontend/src/lib/sacrament.ts) follow the same
pattern. Found by reading.

*Fix:* write `deleteField()` for a field the form emptied, as `updateDonation()` does.

### 7. "Who initiated me"

`fetchInitiatorNames()` ([users.ts](../frontend/src/lib/users.ts)) lists every user profile.
The rules rightly refuse that to members, so the suggestions never appear for them. Reproduced
on the emulator.

*Fix:* suggest from a small list that members may read, or drop the suggestions.

### 8. The leader's comments, and blocked reviews

The leader's page asks them to write how to do the interview, but only that page shows the
comment: neither the person nor the event admins see it. A registration blocked because the
person named themselves as leader (`leaderReviewBlocked`) is not marked in the admin list
either; the notice recipients get one email.

*Fix:* show both in `/admin/events/:slug/registrations`, and put the comment in the email that
tells the person about the interview.

## Engineering

| # | Task | Size |
| --- | --- | --- |
| 9 | **Update Vite** to 7.3.8 in `frontend/` and 8.3.7 in `tests/rules/`. The versions in use have a critical flaw in the development server, and `make serve` opens that server to the local network. The published site is not affected | S |
| 10 | **Run lint and tests before publishing.** [pages.yml](../.github/workflows/pages.yml) only builds. Add lint and the frontend and functions tests as a first step, then the rules suite, which needs JDK 21 and the emulators | S |
| 11 | **Back up everything.** `make backup` covers `users`, `churches`, `beverageBatches` and `trabalhos`, without subcollections. Missing: events and registrations, members, donations, the Sacrament ledger, managers, catalogs, settings, consents and all the files in Storage. Consider Firestore's own scheduled backups | M |
| 12 | **A repair script for the works' Daime movements**, like `recount-event-capacity.mjs`. A movement that failed to be written stays missing ([work-records.md](work-records.md#ledger-and-stock)) | M |
| 13 | **Test the functions that move a registration forward** against the emulator, as `make test-mail-queue` does for the queue. Tasks 1 and 2 would have shown up | M |
| 14 | **Recount places when an event's places change.** Today only the script does it | S |
| 15 | **Delete replaced registration files.** Uploading a new document leaves the old one in Storage | S |
| 16 | **Clear the other dependency alerts**: `websocket-driver` 0.8.3, `minimatch` 11.0.8, `glob` 14.0.6, `cross-spawn` 7.1.1, `fast-xml-parser` 5.12.1. Do not run a plain `npm audit fix` in `functions/` or `scripts/`: their versions are held by overrides | S |
| 17 | **Remove dead code**: `BeveragePage.tsx`, the rules for `pessoas`, `hinarios`, `hinos`, `conceitos` and `beverageBatches`, the old-format branch in `reviewToken.ts` (its sunset was 2026-11-01), `migrate.js` with its three make targets, `retire-eg-collections.js`, and the `encontro-europeu` static route in `vite.config.ts` (it leads to the 404 page) | S |
| 18 | **Stop tracking `frontend/vite.config.js`.** It is generated from `vite.config.ts` by the build, and Vite loads the `.js` first, so an edit to the `.ts` does nothing in `make serve` until the next build | S |
| 19 | **Constants written twice.** Quota defaults, free places, notice recipients, the portal's name and the statuses that hold a place are repeated in the frontend, the functions and the rules. A test that compares them would be enough | M |
| 20 | **Split the largest files** when next working on them: `functions/src/index.ts` (1,700 lines), `WorksSections.tsx`, `ProfileSections.tsx`, `AdminUsersPage.tsx` | M |
| 21 | **Component tests.** Only pure helpers are tested; no page is | L |

## Asked for, not built

| # | Request | Size |
| --- | --- | --- |
| 22 | Review of the churches' own registrations | M |
| 23 | Membership of the portal for people who are not ICEFLU Italia members | L |
| 24 | Logging in on behalf of a church. `churchManagers` is the starting point | L |
| 25 | Verification of works by `iceflu@santodaime.it`, with a reviewer role and a notice | M |
| 26 | Activity log with undo: [design](activity-log-design.md) | L |
| 27 | Superadmin "view as": [design](view-as-design.md) | L |
| 28 | Pages that update by themselves when someone else saves | M |
| 29 | Events: a deposit as a fixed amount per kind of member, instead of a percentage | M |
| 30 | Events: the two admin pages in the four languages; they are in Portuguese only. Some error messages elsewhere are in English only | S |
| 31 | Events: room types without a limit of places, such as camper and tent | S |
| 32 | Events: an approval address and a reference church for each event. Today one address checks every event's payments | M |
| 33 | Events: upload the programme and directions in the form, instead of pasting links | S |
| 34 | Let admins correct a profile before approving it, with an email to the member | M |
| 35 | Mark the churches added by members, so that an admin can check them. Nothing records who added one | S |
| 36 | Send the transfer confirmations from `stock@santodaime.eu` ([what it takes](iceflu-donations.md#transfer-confirmation-email-2026-12-11-second-note)) | M |
| 37 | Ask the hosting provider to exempt `/portal-mail/` from its bot protection, which blocks the relay now and then | S |
| 38 | A fuller model for churches and their addresses, and a complete registry of them | M |

## Waiting for an answer

From ICEFLU Italia:

- Is the draft list of work types right, and which ones are in the official calendar?
  `DEFAULT_WORK_TYPES` in [workTypes.ts](../frontend/src/lib/workTypes.ts) was not taken from
  an ICEFLU source.
- Should "official calendar or not" come from the work type's group, as it does now?
- Do free places apply to the members of ICEFLU churches too? They do now; the note spoke of
  fardati.
- Is the price per place of a room type per night? That is how it is charged now.

From the project's owners:

- Which licence? The repository is public and has none, so by default nobody else may reuse
  the code.
- When a church and a person's profile disagree about who belongs where, which one is right?
