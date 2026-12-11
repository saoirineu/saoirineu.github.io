# Design — Using the app as another user (superadmin testing)

Status: **planned, not started** (2026-12-12). The requester wants it, but not now.

> We should have easier ways to test the app for superadmins. Mainly add the ability for the
> superadmin to use it as if he is another user (change in how the app is shown and how it
> works based on such user: credentials, church manager, etc). Also: ability for the superadmin
> to use it as a user with other credentials.

## How identity works today

- **In the app, three hooks decide what each person sees:**
  - `useAuth` (13 files): the signed-in account;
  - `useSystemRole` (10 files): roles from `users/{uid}.systemRoles`, see `lib/systemRole.ts`;
  - `useChurchManager` (4 files): the church grant in `churchManagers/{uid}`.

  `useChurchRecordAccess` and the nav menu build on them. `DevModeProvider` is an existing
  superadmin-only toggle, cleared when the superadmin role is lost; it is the model for the
  preview state below.
- **In the database, the rules decide what each account may do.** They use the account
  really signed in: `request.auth`, plus reads of `users/{uid}` and `churchManagers/{uid}`.

Two levels follow from that, with different risks.

## A. "Vedi come…" (view as): build first

A superadmin picks either of these:
- a **real user**: their roles, church grant and profile, read from `users/{uid}` and
  `churchManagers/{uid}`;
- a **made-up profile**: a set of roles, a managed church, an approval status, and Italian or
  not.

The app then shows menus, pages, filters and church-manager views exactly as that person would
see them.

**Implementation**
- An `EffectiveIdentityProvider` sits behind the three hooks. While a preview is on, it returns
  the previewed identity; otherwise, the real one.
- Firebase Auth is untouched: Firestore still authenticates as the superadmin.
- Pages that query by the signed-in uid or email (own profile, own registrations) must use the
  effective identity. The 13 `useAuth` callers need a pass to find them.
- **Saving is off while a preview runs.** Save buttons are disabled, and one central guard
  refuses every mutation as a backstop. For example, React Query's mutation cache throws while
  a preview is active.
- A fixed banner says "Stai vedendo come X — Esci". The preview lives in `sessionStorage`, so
  it ends with the tab. Like dev mode, it also ends on sign-out or when the superadmin role is
  lost.

**Why it is safe**
- The database still sees the superadmin, so nothing a preview does can exceed the
  superadmin's own rights.
- Nothing is recorded under someone else's name.
- If a save slipped past the guard, it would be the superadmin's own, allowed write.

**Limits**
- A preview shows what a person sees, not whether the rules would let them save.
- Callables still run as the superadmin.
- Previewing a real person shows their profile. Superadmins can already read it. Once the
  activity log exists ([activity-log-design.md](activity-log-design.md)), log each preview
  session (who previewed whom, and when).

Effort: about 1–2 days.

## B. "Entra come…" (really signed in as a test account)

This is for end-to-end tests: submitting forms, receiving the emails, and the rules
themselves.

**Implementation**
- A callable mints a sign-in token for the chosen account:
  `createCustomToken(uid, { impersonatedBy: superadminUid })`. Only superadmins can call it.
- It refuses any account without `users/{uid}.testAccount == true`, a flag the rules let only
  superadmins set. **Real people are never signed into: use A for them.**
- Every session is logged.
- **Manual IAM step:** the functions' runtime service account needs the *Service Account
  Token Creator* role on itself (to sign tokens).
- The browser signs in with the token, which replaces the superadmin's session. "Esci" signs
  out; the superadmin then signs back in. Use session persistence, so that closing the tab
  ends it.
- Open question: check on the emulator that a custom-token session carries the account's
  `email_verified`. `isSignedIn()` in the rules requires it.

**Test personas.** For example: Test membro, Test gestore (managing a "Chiesa di prova"),
Test custode, Test useradmin. A superadmin panel sets their roles, church grant and approval
status. Their addresses are `+test` aliases of an inbox the team reads, so their emails
arrive somewhere harmless.

**Test data.** In production, test personas would write into the real database: works,
donations and transfers would show in outstanding amounts and totals. Either:
- flag the test church and its stocks (`test: true`) and leave them out of totals and reports;
  or, better,
- **offer B only in a staging copy of the portal**, where it carries no risk to real data or
  real people.

Effort: about 1–2 days, plus the IAM step and the personas' setup.

## Recommendation

1. Build A first: it covers "how the app is shown" for any user, real or made-up, at no risk
   to data.
2. Build B only if A isn't enough, and preferably only in staging.
3. For rule-level tests with zero production risk, the local emulator setup already runs the
   whole app (Firestore and Storage emulators, `tests/rules`). The same personas could be
   seeded there.
