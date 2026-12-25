# Operations

How to deploy the portal, what runs on the server, and which scripts to use. Checked against
the code and the live project (`sao-irineu`) on 2026-12-22.

## Deploying

| What | How |
| --- | --- |
| Website | push to `main`. GitHub Actions runs lint and `make test`, builds `frontend/` and publishes it to <https://portal.santodaime.it>. If anything fails, the site stays as it was |
| Firestore and Storage rules | `make firebase-rules`, after `make test-rules` |
| Cloud Functions | `GOOGLE_CLOUD_QUOTA_PROJECT=sao-irineu make deploy-functions`. Without the variable the deploy can fail with a 429 from a quota shared with other projects |
| Mail relay | by hand, through cPanel: [email-delivery.md](email-delivery.md#installing-or-updating-the-relay) |

`make up` and `make aup` commit everything with the message "up" and push, so on `main` they
publish the site. `make aup` also adds untracked files.

### The order matters

- **New function code that reads a new field goes first**, then the rules that accept the
  field, then the website that writes it. `make deploy-backend` does the rules first, so for
  such a change run the steps separately.
- **Rules and website go out together** when the new rules refuse what the old page writes, or
  the other way round. Someone with an old tab open gets an error on saving until they reload.

## Cloud Functions

All of them are in [functions/src/index.ts](../functions/src/index.ts); the logic that can be
tested alone is in the modules beside it. Triggers run in `europe-west1`, everything else in
`us-central1`.

| Function | Runs when | Does |
| --- | --- | --- |
| `onUserApprovalPending` | a member submits their profile | tells the notice recipients; when it was submitted before, says so, with the note of a revision request |
| `onUserApprovalDecision` | a profile is approved or sent back | tells the member |
| `onEventRegistration` | a registration is created | sends the leader the review link |
| `onRegistrationLeaderChange` | the leader's address on a registration is corrected before anyone answered | sends the new address its own link |
| `onRegistrationBothApproved` | leader and payment are both approved | approves the registration, tells the person |
| `onRegistrationCapacityChange` | a registration changes | recounts the event's places |
| `onWorkSacramentChange` | a work record changes | keeps its Daime movements in the ledger |
| `onSacramentTransferEntry` | a transfer reaches a stock | tells the local church |
| `onDonationSentToTreasurer` | a donation is sent to the treasurer | emails the treasurer |
| `retryQueuedMail` | every 5 minutes | sends the mail that is due |
| `mailjetEvents` | Mailjet reports a problem | records it, resends if it can |
| `leaderView`, `leaderRespond` | the leader's page | needs the emailed link |
| `paymentView`, `paymentRespond` | the payment page | needs the emailed link |
| `resendLeaderReviewCallable` | an event's registrations page | sends the leader the link again; needs `eventadmin`, `admin` or `superadmin` |
| `sendVerificationEmailCallable` | someone confirms their address | sends the confirmation email |
| `resendVerificationEmailCallable`, `listUnverifiedSignupsCallable`, `mailjetUsageCallable`, `mailDeliveryLogCallable` | `/admin/users` | needs `useradmin` or `superadmin` |
| `deleteUserAccountCallable` | `/admin/users` | needs `superadmin`; cannot be undone |

Three addresses are fixed in the code, so changing one takes a deploy: `BASELINE_NOTIFY` (always
told about new members; others are added in `/admin/users`), `PAYMENT_ADMIN_EMAIL` and
`TREASURER_EMAIL`.

### Configuration and secrets

| Name | Where | Set with |
| --- | --- | --- |
| `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `MAILJET_WEBHOOK_TOKEN` | Secret Manager | `make mailjet-secrets` |
| `MAIL_RELAY_TOKEN` | Secret Manager and the hosting's `relay-config.php`, same value | `make mail-relay-secret` |
| `LEADER_TOKEN_SECRET` | Secret Manager | `make leader-token-secret` |
| `APP_BASE_URL` | `functions/.env.sao-irineu`, not in git | the address used in email links; default <https://portal.santodaime.it> |
| `VITE_*` | GitHub repository variables; `.env.local` on your machine | public by design ([frontend/README.md](../frontend/README.md)) |

The `make` commands read `docs/credentials/`, which is not in git. A changed secret takes effect
at the next deploy of the functions. Changing `LEADER_TOKEN_SECRET` cancels every review link
already sent.

## Tests

| Command | What it runs | Needs |
| --- | --- | --- |
| `make test` | everything below except the last row | JDK 21 or newer |
| `make test-rules` | security rules, on emulators | JDK 21 or newer |
| `make test-functions` | the functions: their helpers, then the mail queue and an event registration from the form to the confirmation, on an emulator | JDK 21 or newer |
| `npm --prefix functions test` | the functions' helpers alone | |
| `npm --prefix frontend test` | frontend helpers, with the placeholder settings in `frontend/.env.test` | |
| `node --test scripts/members/*.test.mjs` | the member import; not part of `make test` | `npm --prefix scripts install` |

None of them touches the live project or sends email. With an older JDK on the path,
`tests/with-jdk21.sh` looks for a newer one. The emulators use ports 8080 and 9199: if another
project's emulators are running on the machine, they stop with "Port 8080 is not open".

The publishing workflow ([pages.yml](../.github/workflows/pages.yml)) runs lint and `make test`
with the version of the Firebase CLI written in it.

## Scripts

They act on the **live** project, with your own Google credentials
(`gcloud auth application-default login`). Run `npm --prefix scripts install` once.

| Script | Does | Writes? |
| --- | --- | --- |
| `make backup` | copies some collections to `backup/`, not in git | no |
| `recount-event-capacity.mjs` | recounts the places of every event. Run `npm --prefix functions run build` first | with `--write` |
| `audit-privileges.mjs` | lists roles and approvals that no admin action explains | no |
| `make leader-link` | prints a new review link for a leader ([events.md](events.md#review-links)) | no |
| `upload-documents.mjs` | publishes PDFs (statute, privacy notice, consent forms) in Storage `docs/` | **yes, at once** |
| `make mailjet-webhooks` | points Mailjet's reports at `mailjetEvents` | in Mailjet |
| `events/seed-event.mjs` | writes the European Gathering again from constants, **replacing later edits** | with `--live` |
| `members/build-members.mjs`, `fix-estero.mjs`, `update-normalized-schema.mjs` | prepare the members file from the association's spreadsheets | local files, not in git |
| `members/seed-members.mjs` | loads that file into `members` | with `--live` |
| `migrate.js`, `retire-eg-collections.js` | finished migrations, kept for reference. Do not run | |

### Backups are partial

`make backup` copies `users`, `churches`, `beverageBatches` and `trabalhos`, without their
subcollections. Events, registrations, members, donations, the Sacrament ledger, consents and
every uploaded file are **not** included (task 11 in [roadmap.md](roadmap.md)). The copies hold
personal data: keep them off shared disks.

Since 2026-12-25 the live database has delete protection. It cannot be deleted as a whole until
someone turns that off
(`firebase firestore:databases:update '(default)' --delete-protection DISABLED`). Single
documents are not protected.

## Updating dependencies

Each of `frontend/`, `functions/`, `scripts/` and `tests/rules/` has its own lock file: run
`npm audit` in all four. Some versions are held by `overrides` in `package.json`, so do not run
a plain `npm audit fix` in `functions/` or `scripts/`: it would take other packages back to
older versions. Update the packages the audit names (`npm update <package>`), then run
`make test`. An update in `functions/` reaches the live functions only with a deploy.

## When something goes wrong

- **An email did not arrive:** the panel in `/admin/users`, then
  [email-delivery.md](email-delivery.md#diagnosing).
- **An event shows the wrong number of places:** `recount-event-capacity.mjs`.
- **A work's Daime did not leave the stock:** change the quantity in the record, save, and
  change it back ([work-records.md](work-records.md#ledger-and-stock)).
- **A registration is stuck:** [events.md](events.md#a-registration-step-by-step).
