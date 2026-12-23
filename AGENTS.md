# AGENTS

## Purpose

This repository contains ICEFLU Italia's integration portal: a Vite/React/TypeScript frontend in `frontend/`, Firebase Cloud Functions in `functions/`, the Firestore and Storage rules at the root, and documentation in `docs/`.

Agents working here should optimize for small, verified changes and preserve user work already in progress.

## Architecture

- The frontend is the primary runtime surface.
- Keep Firebase Auth and Firestore access in `frontend/src/lib/`.
- Keep route pages thin: query orchestration, mutations, and composition in the page; form mapping and large JSX sections in nearby modules.
- Reuse shared normalization helpers such as `frontend/src/lib/firestoreData.ts` instead of duplicating Firestore shaping logic.
- See `docs/arquitetura-frontend.md` for detailed frontend structure and examples.
- See `docs/firestore-schema.md` when changing collections or document fields.

## Build And Test

- `make serve` starts the frontend dev server.
- `cd frontend && npm run build` is the primary validation command.
- `cd frontend && npm run test` runs the Vitest helper suite.
- `cd frontend && npm run lint` must stay clean; it runs with `--max-warnings 0`.
- `cd functions && npm run test` builds the Cloud Functions and runs their unit tests.
- `make test-rules` runs the security-rules suite on emulators (JDK 21 or newer). Run it for every change to `firestore.rules` or `storage.rules`.
- `make test-functions` runs the functions' unit tests, then the mail queue and an event registration from the form to the confirmation, on the Firestore emulator with email intercepted. Run it for every change to how an email or a registration moves forward.
- `make test` runs every suite. A push to `main` runs lint and `make test` on GitHub, and publishes the site only if they pass.
- `make firestore-rules` deploys Firestore rules.
- `make storage-rules` deploys Firebase Storage rules.
- `make firebase-rules` deploys both Firestore and Storage rules.
- `make deploy-functions` builds and deploys Cloud Functions.
- `make deploy-backend` deploys Firestore rules, Storage rules, and Cloud Functions.
- `make mailjet-secrets` pushes the Mailjet API key, secret and webhook token to Secret Manager (see Safety).
- `make mailjet-webhooks` points Mailjet's bounce, block, spam and unsubscribe reports at the `mailjetEvents` function.
- `make mail-relay-secret` pushes the fallback relay's shared secret (see Safety).
- [docs/operations.md](docs/operations.md) has the deploy order, the Cloud Functions, the secrets and the scripts.

## Conventions

- Prefer strict typing over `any` casts.
- Write UI copy in the four site languages (pt, en, es, it), through the page's copy object. Only the two events admin pages are still in Portuguese alone. Keep the existing Tailwind-heavy styling approach.
- Show dates through `frontend/src/lib/dateFormat.ts` and edit them with `components/DateInput.tsx`: dd/MMM/yyyy in pt/es/it, MMM/dd/yyyy in en, following the site language rather than the browser's. Avoid `toLocaleString` and visible native `type="date"` inputs. Store dates as YYYY-MM-DD. On touch screens DateInput's invisible native input lies over the field and takes the tap itself, because iOS Safari opens its picker only for the input the finger touched.
- Type decimal amounts into `type="text" inputMode="decimal"` fields read with `parseDecimal` (`pages/works/form.ts`), never `type="number"` with `parseFloat`: on an iPhone set to a region with a decimal point, Safari drops a typed comma, so 2,5 L was saved as 25 L. Whole numbers may keep `type="number"`.
- Store pure form/payload helpers beside their page domain, using the `pages/<domain>/form.ts` pattern.
- Add tests around pure helpers before expanding refactors; current baseline lives beside the helper modules as `*.test.ts`.
- Link to existing docs instead of duplicating them in new instruction files.

## Safety

- The GitHub repository is public. Never put members' data, internal notes, credentials or unpatched security findings in a tracked file, a commit message or an issue. `docs/reunioes/`, `docs/security/`, `docs/credentials/`, `data/members/`, `backup/` and `TODO.md` are gitignored for that reason: do not copy from them into tracked files.
- Keep changes focused; do not reformat unrelated files.
- Check local changes before editing active feature files.
- Active work area: the generic events engine (`frontend/src/lib/events.ts`, `frontend/src/lib/eventRegistrations.ts`, `frontend/src/lib/leaderReview.ts`, `frontend/src/pages/events/`, `EventRegistrationPage.tsx`, `EventsAdminPage.tsx`, `LeaderReviewPage.tsx`). Check recent git history before editing these. (The bespoke European Gathering code was retired in June 2026 — EG is now the `events/encontro-europeu-2026` instance.) Read [docs/events.md](docs/events.md) first: it says how a registration moves forward and where it gets stuck today.
- Work records (`trabalhos`, `WorksPage.tsx`, `pages/works/`, `lib/churchManagers.ts`, `lib/workTypes.ts`) book Daime through the `onWorkSacramentChange` Cloud Function, which owns `sacramentTransactions/work-{workId}`. Never write those movements from the client; the rules keep the ledger custodian-only. Read [docs/work-records.md](docs/work-records.md) for the access model and known limitations.
- The Sacramento area (`sacramentStocks`, `sacramentItems`, `sacramentTransactions`, `SacramentPage.tsx`, `pages/sacrament/`) is written by the `custodian` role only: unlike everywhere else, admin and superadmin do not include it. `canEditSacrament()` in `lib/systemRole.ts` mirrors `isCustodian()` in `firestore.rules`; keep them in step.
- Donations to ICEFLU Brazil (`icefluDonations`, `DonationsPage.tsx`, `pages/donations/`, `lib/donations.ts`) share that access model through `providers/useChurchRecordAccess.ts`. Their receipts live in Storage under `churches/{churchId}/donations/{donationId}/`, and the Storage rules refuse overwrites so a reviewed donation's proof cannot be swapped. Works and donations share a definitive lock (`finalizedAt`/`finalizedBy`): once set, managers can neither edit nor delete the record and only admins lift it; a donation's lock also emails the treasurer through `onDonationSentToTreasurer`. See [docs/iceflu-donations.md](docs/iceflu-donations.md).
- Do not modify generated files unless they change as a result of a validated command.
- Cloud Functions send email through two routes: Mailjet's HTTPS API, and the PHP relay installed on the santodaime.it cPanel (`scripts/portal-mail/`). santodaime.it mailboxes get the relay first, everyone else Mailjet first, and each falls back to the other (`functions/src/mailRouting.ts`). Updates to the relay are uploaded by hand through cPanel, and its shared secret must match in Secret Manager and the hosting config. Send mail only through `deliverOrQueue()` (the mail queue, with retries and guards). Read [docs/email-delivery.md](docs/email-delivery.md) before touching mail delivery or anything under `scripts/portal-mail/`. `make test-functions` runs the queue against the Firestore emulator.
- Use route-level lazy loading and domain splits before accepting bundle growth.

## Key Paths

- `frontend/src/lib/`: Firebase and Firestore access helpers
- `frontend/src/pages/`: route-level screens and nearby helper modules
- `frontend/src/components/`: reusable UI shell components
- `frontend/src/providers/`: auth and shared context state
- `functions/src/`: Cloud Functions (`index.ts`) and their pure, tested helpers
- `tests/rules/`: security-rules tests
- `scripts/`: maintenance scripts, which act on the live project
- `docs/`: architecture, schema, and agent-facing reference docs

## Docs

- Update this file when commands, architectural boundaries, or sensitive areas change.
- Known bugs, engineering work and open requests are in [docs/roadmap.md](docs/roadmap.md). Delete a task there when it is done, and fix the docs that mention it.
- Prefer linking `docs/arquitetura-frontend.md`, `docs/firestore-schema.md`, and `docs/agentes-e-customizacoes.md` instead of copying their content here.
- Planned, not started (2026-12-12): an activity log with undo ([docs/activity-log-design.md](docs/activity-log-design.md)) and superadmin "view as" testing ([docs/view-as-design.md](docs/view-as-design.md)). Start from those designs and their safeguards.
