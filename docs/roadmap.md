# Roadmap

What to fix and build next, from a review of the code and the docs on 2026-12-22.

- **Size:** S is a contained change, M touches several places or needs a decision, L is a
  project of its own.
- **Numbers do not change.** Delete a task when it is done, and give a new one the next free
  number, so that "task 3" keeps its meaning in other docs and in commits.
- This repository is public. Security and privacy work is tracked outside it, and nothing here
  should name members or quote internal notes.

## Start here

1. Tasks 42 and 43: the two bugs left, both small.
2. Task 11: the backup leaves out most of the data.

## Bugs

| # | Problem | Size |
| --- | --- | --- |
| 42 | Nobody tells a person that their payment deadline has passed | S |
| 43 | Pages show wrong information until the data has loaded | S |

The next free task number is 44.

### 42. A payment deadline that has passed

An event admin can set a registration to "Prazo expirado" (`payment-overdue`), which frees its
place. No email goes out, and the person's page does not say it either: if the leader had
approved, it still reads "awaiting payment verification", and before the leader answers it shows
no status at all. An `archived` registration has the same problem. Found by reading the code.

*Fix:* `registrationOutcome()` in
[registrationSummary.ts](../frontend/src/pages/events/registrationSummary.ts) should look at these
two statuses before the leader's answer, with a text for each in the four languages. To decide:
whether to email the person too, and what they should do next. They cannot send another proof of
payment until an event admin sets the registration back to `pending`.

### 43. Wrong information while loading

- **Home** says "form not submitted" and invites the person to fill in their profile until the
  profile has loaded, even if it was approved long ago. If loading fails, it stays that way.
- **The room types** of an event show all their places as free until the counters have loaded, and
  if they cannot be read. Nobody gets into a full type because of this: the places are checked
  again when the form is sent.

*Fix:* wait for the data, and say so when it cannot be read. `useSystemRole()` already returns
`loading`, but [DashboardPage.tsx](../frontend/src/pages/DashboardPage.tsx) does not use it. In
[EventRegistrationPage.tsx](../frontend/src/pages/EventRegistrationPage.tsx) the total capacity
stands in for the missing counters.

## Engineering

| # | Task | Size |
| --- | --- | --- |
| 11 | **Back up everything.** `make backup` covers `users`, `churches`, `beverageBatches` and `trabalhos`, without subcollections. Missing: events and registrations, members, donations, the Sacrament ledger, managers, catalogs, settings, consents and all the files in Storage. Firestore's own scheduled backups stay off, by choice (2026-12-25) | M |
| 12 | **A repair script for the works' Daime movements**, like `recount-event-capacity.mjs`. A movement that failed to be written stays missing ([work-records.md](work-records.md#ledger-and-stock)) | M |
| 14 | **Recount places when an event's places change.** Today only the script does it | S |
| 15 | **Delete replaced registration files.** Uploading a new document leaves the old one in Storage | S |
| 17 | **Remove dead code**: `BeveragePage.tsx`, the rules for `pessoas`, `hinarios`, `hinos`, `conceitos` and `beverageBatches`, the old-format branch in `reviewToken.ts` (its sunset was 2026-11-01), `migrate.js` with its three make targets, `retire-eg-collections.js`, and the `encontro-europeu` static route in `vite.config.ts` (it leads to the 404 page) | S |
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
