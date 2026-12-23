# saoirineu

A Firebase-backed knowledge and membership app for a Santo Daime community: member
records, churches, events and registrations (e.g. the European Gathering / Encontro
Europeu), records of works and donations, and sacrament stock control. It is live at
<https://portal.santodaime.it> as "Portal Integração ICEFLU", in Portuguese, English, Spanish
and Italian.

New here? Read [AGENTS.md](AGENTS.md) for how to work in this repository, then
[docs/roadmap.md](docs/roadmap.md) for what needs doing.

## Stack

- **Frontend** — React 18 + Vite + TypeScript SPA, React Router, TanStack Query, Tailwind
  CSS. Deployed as a static site to GitHub Pages. Lives in [`frontend/`](frontend/).
- **Backend** — Firebase: Auth (Google / Email), Firestore, Storage, and Cloud Functions
  (TypeScript) in [`functions/`](functions/). Security rules in
  [`firestore.rules`](firestore.rules) and [`storage.rules`](storage.rules).
- **Scripts** — Node maintenance and import scripts in [`scripts/`](scripts/).
- Firebase project: `sao-irineu`.

## Repository layout

| Path | What |
|---|---|
| `frontend/` | React SPA (see [`frontend/README.md`](frontend/README.md)) |
| `frontend/src/lib/` | Firebase/Firestore access, domain types, normalization helpers |
| `frontend/src/pages/` | Route-level screens + nearby `pages/<domain>/form.ts` helpers |
| `functions/` | Cloud Functions: email, event registrations, the Sacrament ledger, account administration |
| `tests/rules/` | Security-rules tests, run on emulators |
| `scripts/` | Backup, member import, repair scripts, and the mail relay (`portal-mail/`) |
| `docs/` | How each area works, operations, roadmap, brand assets |
| `data/`, `ontologia/`, `vocabularios/` | Placeholders for the ontology project first planned; only their READMEs are in git |
| `firestore.rules`, `storage.rules` | Security rules |
| `Makefile` | Dev server + deploy/maintenance targets |

## Getting started

Needs Node 22, the version CI and the Cloud Functions use.

```bash
cd frontend
npm install
cp .env.example .env.local   # fill in the Firebase config
```

Run the dev server (from the repo root):

```bash
make serve          # http://localhost:5174  (npm --prefix frontend run dev)
```

It works on the **live** Firebase project: what you save there is real.

Public Firebase config is injected at build time. In CI it comes from GitHub Actions
Repository Variables; locally from `.env.local`. See
[`frontend/README.md`](frontend/README.md) for the full variable list. Private keys, SMTP
credentials, and tokens are **not** `VITE_*` — they live in Firebase Secrets / GitHub
Secrets / gitignored local files.

## Build, test, lint

```bash
cd frontend
npm run build       # tsc -b && vite build  (primary validation)
npm run test        # vitest helper suite
npm run lint        # eslint, runs with --max-warnings 0

cd ../functions
npm run build       # tsc
npm run test        # tsc && node --test
```

`make test`, from the repo root, runs every suite, including the security rules and the mail
queue on emulators. It needs JDK 21 or newer.

## Deploy

The frontend deploys to GitHub Pages via GitHub Actions on every push to `main`, **without
running lint or tests**: run them first. It is served at
<https://portal.santodaime.it>, a custom domain set in the repository's Pages
settings and pointed there by a CNAME (`portal` → `saoirineu.github.io`) in the
santodaime.it cPanel Zone Editor; `saoirineu.github.io` redirects to it. Links in the
emails come from `APP_BASE_URL` in the gitignored `functions/.env.sao-irineu`, and the
domain must stay in Firebase Auth's authorized domains. Backend pieces deploy via the
Makefile:

```bash
make firestore-rules    # deploy Firestore rules
make storage-rules      # deploy Storage rules
make firebase-rules     # both rule sets
make deploy-functions   # build + deploy Cloud Functions
make deploy-backend     # rules + functions
```

The order matters for some changes. See [docs/operations.md](docs/operations.md), which also
lists the Cloud Functions, the secrets and the scripts.

Email is **not** sent over SMTP. Cloud Functions use Mailjet's HTTPS API and, as the second
route, a PHP relay on the santodaime.it hosting; for santodaime.it mailboxes the relay comes
first. The relay lives in [`scripts/portal-mail/`](scripts/portal-mail/) and is uploaded through
cPanel, so changing it is not part of `make deploy-functions` — see
[docs/email-delivery.md](docs/email-delivery.md).

## Docs & conventions

- [AGENTS.md](AGENTS.md) — canonical working conventions (architecture boundaries, build/test
  commands, sensitive areas). Read this before contributing.
- [docs/roadmap.md](docs/roadmap.md) — known bugs, engineering work and open requests.
- [docs/operations.md](docs/operations.md) — deploying, Cloud Functions, secrets, scripts,
  backups.
- [docs/arquitetura-frontend.md](docs/arquitetura-frontend.md) — frontend structure, pages and
  who can open them (in Portuguese).
- [docs/firestore-schema.md](docs/firestore-schema.md) — Firestore collections and rules (in
  Portuguese).
- [docs/email-delivery.md](docs/email-delivery.md) — how portal email is sent, why it does
  not use SMTP, and how to rotate the relay secret.
- [docs/events.md](docs/events.md) — events, registrations, the leader's and the payment's
  approval, consents.
- [docs/work-records.md](docs/work-records.md) — records of completed works ("lavori fatti"):
  church managers, Daime deduction, rollout steps, limitations.
- [docs/iceflu-donations.md](docs/iceflu-donations.md) — donations churches sent to ICEFLU
  Brazil, with receipts: access, storage, rollout, limitations.
- [docs/activity-log-design.md](docs/activity-log-design.md) and
  [docs/view-as-design.md](docs/view-as-design.md) — designs not built yet.
- [VOCABULARY.md](VOCABULARY.md) — the English names in the code and the terms people use.
- [docs/archive/](docs/archive/) — completed/retired tracking docs.
