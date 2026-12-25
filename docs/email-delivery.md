# Email delivery

Every portal email — signup confirmation, ICEFLU approval and needs-revision
notices, admin notices, leader review requests, payment verification — goes
through the same Cloud Functions queue. Each attempt uses two routes: the
**Mailjet Send API v3.1** over HTTPS, and the **PHP relay on the santodaime.it
cPanel account**. If one route fails, the attempt tries the other.

## Which route each recipient gets

`routeGroups()` in `functions/src/mailRouting.ts` splits an email's recipients
in two:

- **santodaime.it addresses** (info@, stellazzurra@, portal@ …) go to the relay
  first and to Mailjet if the relay fails. Those mailboxes are on the same
  Serverplan server as the relay, so local delivery is immediate. That server's
  inbound filter kept a Mailjet test to portal@ deferred for hours on
  2026-12-11.
- **Every other address** goes to Mailjet first and to the relay if Mailjet
  fails.

Each email in the queue records which route reached each recipient in
`deliveries` (`{ to, via, at }`). When one group gets the email and the other
fails on both routes, the attempt throws a `PartialDeliveryError`. The queue
then removes the delivered recipients from `to` and retries only the rest, so
nobody gets the email twice. Logs mark each group with `MAIL_SENT_VIA_MAILJET`
or `MAIL_SENT_VIA_RELAY` followed by the queue id, and each failed first try
with `MAIL_MAILJET_FAILED` or `MAIL_RELAY_FAILED`.

## Footer

`withDeliveryFooter()` (`functions/src/mailFooter.ts`) adds a closing block to
every email at send time, on both routes. In Italian, Portuguese, Spanish and
English, it asks people to add info@santodaime.it to their contacts and to mark
the email «Not spam» if it landed in spam. For Gmail, those are the strongest
signals that the portal's mail is wanted.

## Mailjet configuration

- From and Reply-To are both `info@santodaime.it`, the inbox people already use,
  with the display name `Portal Integração ICEFLU`. The relay sends the same
  headers, so a message looks the same whichever path delivered it.
- The [Send API v3.1](https://dev.mailjet.com/docs/email-api/send-api-v31/send-basic-email)
  request contains one plain-text message with all recipients in `To`. Open and
  click tracking are disabled to preserve confirmation and review links.
- The `info@santodaime.it` sender must be Active for the API key. Keep a single
  SPF TXT record at `santodaime.it`, with value
  `v=spf1 +mx +a +ip4:86.107.32.140/24 include:spf.mailjet.com ~all`. Set the TXT
  record at `mailjet._domainkey.santodaime.it` to the value in the Mailjet SPF/DKIM
  Authentication tab. Keep the hosting's `default._domainkey` and the existing
  DMARC policy. Verify SPF and DKIM directly against `ns1.dnshigh.com` and in
  Mailjet with `GET /v3/REST/dns` and `POST /v3/REST/dns/{dns_ID}/check`.
- Before the first deploy, send one real API test with the portal payload. Check
  the received message for SPF and DKIM passes, DKIM alignment with
  `santodaime.it`, absence of Mailjet branding, and the From and Reply-To headers.
  The 2026-12-11 test reached Gmail about two seconds after the API call, with
  `dkim=pass header.i=@santodaime.it` and `dmarc=pass`. SPF passes for Mailjet's
  own bounce domain (`bnc3.mailjet.com`), so DMARC aligns through DKIM alone.
- Judge delivery by the received message, not by Mailjet's per-message status.
  On this account `GET /v3/REST/message/{id}` and the dashboard kept showing
  "queued" for minutes after the message was already in the inbox. Mailjet's
  SPF/DKIM page can also flip between OK and Error from one check to the next
  while the published records stay correct, probably because Serverplan's
  nameservers answer its checker only intermittently. Compare the records with
  `dig` against `ns1.dnshigh.com` before changing them.

## Mailjet credentials and rotation

`MAILJET_API_KEY` and `MAILJET_SECRET_KEY` are Cloud Functions secrets. Put the
pair in `docs/credentials/mailjet.env` (gitignored), one `NAME=value` assignment
per line. To install or rotate them, update that file, check that the credentials
can see the Active sender with `GET /v3/REST/sender`, and run:

```bash
make mailjet-secrets
GOOGLE_CLOUD_QUOTA_PROJECT=sao-irineu make deploy-functions
```

A redeploy makes the functions pick up the new secret versions. If the previous
credentials are still valid, retire them after confirming that the new versions
send successfully. Keep key values out of logs and git.

## Email health panel

User administrators see an "Email: sending and delivery" panel in /admin/users.

- **Usage.** Today's Mailjet messages against the daily allowance, and the last
  30 days against the monthly one.
- **Mailjet's statuses.** Where the last 30 days' messages stand now: delivered,
  waiting on the recipient's server (deferred), soft or hard bounced, blocked,
  reported as spam, unsubscribed. A green or amber line says whether any of them
  is a delivery problem.
- **Details** (a dialog, loaded on first open):
  - what the mail queue did with the last 30 days' emails;
  - how many recipients each route reached;
  - Mailjet's 30 latest bounce, block, spam and unsubscribe reports. Each report
    shows the address, the kind of email, what it means and Mailjet's own reason.

`mailjetUsageCallable` reads Mailjet's daily counters
(`GET /v3/REST/statcounters`, `CounterResolution=Day`) on each load, so messages
sent outside the portal count too. The usage bars add up each day's `Total`,
which counts every message Mailjet accepted, whatever happened to it next. The
status counts add up the `Message…Count` fields. `mailDeliveryLogCallable`
reads `mailQueue` and `mailEvents`, which are both closed to clients.

- Mailjet's API reports neither the plan nor the reset date. The allowance
  (200 a day, 6,000 a month on the free plan) lives in
  `functions/src/mailjetUsage.ts`. Change it there when the plan changes.
- The days are UTC days, as in Mailjet's statistics. Mailjet counts its month
  from the account's renewal date, so the panel shows the last 30 days, which
  never count less than Mailjet's own month.
- Any refusal from Mailjet sends that attempt to the other route, but a message
  that Mailjet accepts and then holds is not retried elsewhere. Mailjet's page
  says the free plan can hold mail beyond the daily allowance
  ([Failure modes](#failure-modes)); we have not seen it happen, so act on the
  "Close to the limit" badge before it gets there.

## Mailjet's delivery reports

Mailjet's Event API posts every **bounce**, **block**, **spam** complaint and
**unsub**scribe to the `mailjetEvents` HTTP function. `make mailjet-webhooks`
registers the four callbacks, grouped (`Version: 2`), at
`https://us-central1-sao-irineu.cloudfunctions.net/mailjetEvents`. The URL
carries `MAILJET_WEBHOOK_TOKEN` as Basic auth credentials, which keeps it out of
request logs. The function refuses any other caller with 401.

- Each report becomes one `mailEvents` document, with the id
  `{event}-{Message_GUID}`, so a report Mailjet retries is stored once. Every
  Mailjet message carries its queue id as `CustomID`, which links the report to
  its email (`queueId`, `kind`).
- A **block** that is not about spam or an unknown user sends that recipient
  the email again through the relay, if the email was sent and has not expired.
  The report records `resent: 'relay'` or `'failed'`.
- Logs: `MAIL_EVENT_BOUNCE|BLOCKED|SPAM|UNSUB {queueId}`,
  `MAIL_RESENT_VIA_RELAY`, `MAIL_RESEND_FAILED`.
- Gmail does not report spam-folder placement or complaints per message. Spam
  reports come from Outlook/Hotmail, Yahoo and other feedback loops. Gmail's
  aggregate view is Google Postmaster Tools, which needs a DNS verification and
  shows little at the portal's volume.

To rotate the token: change `MAILJET_WEBHOOK_TOKEN` in
`docs/credentials/mailjet.env`, run `make mailjet-secrets`, redeploy the
functions, then run `make mailjet-webhooks`.

## Why not SMTP

Until 2026-08-03 the functions sent through Gmail. That day the SMTP secrets
were switched to the organization's own mailbox (`mail.santodaime.it:465`,
`info@santodaime.it`) so that approval emails carrying tokenized action links
would come from the organization's domain rather than a personal account.

It never delivered a single message. Serverplan filters mail by source IP and
refuses Google Cloud's egress, with two different symptoms:

| Region | Symptom |
| --- | --- |
| `us-central1` (callables) | Connects, authenticates, then `550 X-Warning: <ip> is listed at SPauthBL` at `RCPT TO` |
| `europe-west1` (Firestore triggers) | TCP connection dropped outright; nodemailer times out |

The mailbox itself is healthy — the same credentials complete
`EHLO`/`AUTH`/`MAIL FROM`/`RCPT TO` from an ordinary connection. It is purely
source-IP filtering, so only Serverplan can lift it.

Things that were tried and did **not** help:

- **Moving the callables to `europe-west1`.** Reverted; that region is worse
  (packets dropped rather than refused).
- **Blaming DNS.** DKIM, SPF, DMARC and PTR are all valid. The `_dmarc` record
  added on 2026-08-03 is unrelated: `p=none` is a monitor-only *receiver*
  policy and cannot reject a submission or drop a connection. It looked guilty
  only because it landed the same morning as the SMTP switch.

## How the fallback relay works

`santodaime.it` and `mail.santodaime.it` resolve to the same machine
(`86.107.32.140`), so a PHP script on the hosting account hands mail to the
local MTA. No cloud IP appears in the path, the message is DKIM-signed on the
way out, and SPF already authorizes that server.

```
Cloud Function ──HTTPS POST──> https://www.santodaime.it/portal-mail/relay.php
  (X-Relay-Token header)              │
                                      └── PHP mail() ──> local Exim ──> recipient
```

- Caller: `sendPortalMail()` in [`functions/src/index.ts`](../functions/src/index.ts),
  after a Mailjet failure.
- Endpoint source: [`scripts/portal-mail/relay.php`](../scripts/portal-mail/relay.php).
- Deployed at `public_html/portal-mail/` on the cPanel account.

The relay is POST-only, compares the shared secret with `hash_equals`, validates
every recipient with `FILTER_VALIDATE_EMAIL` (which also blocks header
injection), caps sending at 120 messages/hour, and appends an audit line per
request. Logs and rate-limit state live in `~/portal-mail-data/`, above the
document root, so they are never web-readable.

## Installing or updating the relay

The two files are uploaded through **cPanel → File Manager →
`public_html/portal-mail/`**:

| File | In git? | Contents |
| --- | --- | --- |
| `relay.php` | yes | the endpoint |
| `relay-config.php` | **no — gitignored** | the shared secret |

After editing `relay.php`, re-upload it. Nothing else is needed; there is no
build step on the hosting side.

## Rotating the relay's shared secret

The token exists in **two places that must match** for the fallback to work:

1. `MAIL_RELAY_TOKEN` in Firebase Secret Manager
2. `RELAY_TOKEN` in `relay-config.php` on the hosting

To rotate:

```bash
# 1. put the new value in docs/credentials/mail-relay.env (gitignored)
make mail-relay-secret          # pushes it to Secret Manager
GOOGLE_CLOUD_QUOTA_PROJECT=sao-irineu make deploy-functions
# 2. update relay-config.php with the same value and re-upload it
```

Secrets only take effect after a redeploy — the functions keep using the
version they were deployed with.

## Failure modes

`sendPortalMail()` requires both an HTTP 2xx and a per-message `success` from
Mailjet. Timeouts, network errors, HTTP errors (including rate limits), and
missing or rejected message results all trigger the relay. The portal records
which provider accepted the message. Mailjet's `success` confirms acceptance by
the provider. The [Free plan can queue mail beyond its 200-per-day allowance](https://documentation.mailjet.com/hc/en-us/articles/19154256993051-Understanding-Mailjet-Free-Plan-Limits).
If the API accepts it for later delivery, the relay does not run. Check the
Mailjet message history for delivery, provider-side queues and bounces.

Since September 2026 the hosting's bot protection intermittently refuses requests
from Google Cloud before they reach `relay.php`: some get a `403` page titled
"Visitor anti-robot validation", others never open a connection (`fetch failed`
after ~10 s). The relay's own log has no line for those requests. A support
ticket to Serverplan asks them to exempt `/portal-mail/` from that protection.

The relay must return HTTP 2xx. If both routes fail, `sendPortalMail()` throws
and the queue records the failure for retry. Portal features send through
`deliverOrQueue()`.

## The mail queue

Every portal email goes through `deliverOrQueue()`
([`functions/src/mailQueueRuntime.ts`](../functions/src/mailQueueRuntime.ts)),
which writes it to `mailQueue/{id}` and tries it at once. Account confirmation and the
Firestore-trigger emails (membership decisions, admin notices, review requests) get a
second try two seconds later. Emails sent while a leader answers a review skip the
second immediate attempt to keep that page quick. `retryQueuedMail` runs every five
minutes and tries pending emails when they are due. Attempts made on the spot do not
advance the schedule:

| After failed attempt | 1 | 2 | 3 | 4 | 5 | 6+ |
| --- | --- | --- | --- | --- | --- | --- |
| Most emails | 2 min | 5 min | 10 min | 15 min | 30 min | hourly |
| Confirmation email | 10 min | 20 min | 30 min | hourly | | |

An email stops being retried when:

- **a provider accepts it** (`status: sent`);
- **it no longer applies** (`cancelled`): before every attempt a guard re-checks the
  data, so a late email never contradicts it — a decision email only goes out if the
  profile still has that status, an admin notice only while the submission is still
  pending, a review request only until the leader or the administration has answered
  (and, for a leader, while the registration still names that address),
  a confirmation link only while the address is unconfirmed, a Sacrament transfer
  confirmation only while the transfer exists, and a donation's request to the treasurer
  (`treasurer-approval`, to amministrazione.iceflu@santodaime.it, see
  [iceflu-donations.md](iceflu-donations.md)) only while the donation is still sent;
- **it expires** (`failed`, logged as `MAIL_GAVE_UP`): after 24 hours for a
  confirmation link, 7 days for leader and payment review requests, 3 days otherwise.

Queueing is idempotent for triggers (the document id comes from the event id, so a
redelivered event does not send twice), and each attempt is claimed in a transaction,
so the immediate attempt and a scheduled retry never send the same email together.
If a provider accepts an email and the response is lost, the relay fallback or a
later retry may send it again. A rare duplicate is preferred to a lost email.

The queue is closed to every client in the rules: queued emails contain confirmation
and review links.

### What is sent

`kind` in the queue, the logs and the admin panel:

| Kind | To |
| --- | --- |
| `verification` | someone who signed up |
| `approval-pending` | the notice recipients: two fixed addresses, plus those chosen in `/admin/users` |
| `user-approved`, `user-needs-info` | the member |
| `leader-review` | the leader named in an event registration |
| `leader-self-nominated` | the notice recipients |
| `applicant-outcome`, `registration-approved` | the person registered |
| `payment-review` | the administration address |
| `transfer-confirmation` | the leader, or the church, that receives a European transfer |
| `treasurer-approval` | the treasurer |

### Allowances per person

`consumeMailAllowance()` limits what one account can make the portal send, because the
relay takes at most 120 messages an hour for the whole domain. Counters are in
`mailThrottle`. Past the limit nothing is queued.

| What | Limit |
| --- | --- |
| Confirmation emails, the admin's resend included | 6 an hour per account |
| Notices of a submitted profile | 5 a day per account |
| Requests to a leader | 5 a day per account and event |
| A leader's link sent again by an event admin | 5 a day per registration |
| A leader's answers, which may carry a text of theirs | 10 a day per person registered and event |

### Account confirmation

A person waiting on the login page should not depend on retries, so:

1. The callable queues our confirmation email (one per account, a newer link
   replaces an older one), tries it at once and, if refused, once more two seconds
   later. The page says the email is being sent and can take up to 30 seconds.
2. If ours still did not leave, the login page asks Firebase to send its own
   confirmation email right away (plainer, in English, from
   `noreply@sao-irineu.firebaseapp.com`). Ours keeps retrying in the background after
   10, 20 and 30 minutes, then hourly, and stops as soon as the address is
   confirmed — usually through Firebase's link — so most people get one email.
3. The modal then says one of four things:
   - **sent** (ours left): check your inbox and spam;
   - **fallback sent** (ours refused twice, Firebase's left): our mail server is
     temporarily overloaded, an alternative email came from
     noreply@sao-irineu.firebaseapp.com, and ours will follow after 10, 20, 30 minutes
     and then hourly until the account is confirmed;
   - **queued** (Firebase refused too): our mail server is temporarily overloaded,
     nothing to do, ours is retried after 10, 20, 30 minutes and then hourly;
   - **failed** (nothing went out, nothing queued): try again in a few minutes, or
     wait longer if too many requests were made.
4. The resend button waits a minute after every attempt (five after "too many
   requests"): Firebase refuses links requested in quick succession, which is how both
   routes failed together on 2026-09-14.

### From the admin panel

`/admin/users` lists the signups that never confirmed their address (user
administrators and superadmins). For each one, `listUnverifiedSignupsCallable` also
reads `mailQueue/verification-{uid}`, so the panel says whether our confirmation
email was sent (and when), is being retried (refusals so far, next attempt and
the last delivery error on hover), was given up on after 24 hours, or was never queued.
The panel refreshes every minute while any of them is pending. Firebase's fallback
email leaves no record, so it never appears there.

**Resend email** calls `resendVerificationEmailCallable`: a fresh link through the
same queue, replacing the one still waiting, with the same quick second try. It
shares the person's hourly allowance (6 links per account), and it cannot send
Firebase's fallback, which needs the person's own session. The button reports
*sent*, *refused just now and retried automatically*, *already confirmed*, or why
nothing was sent (too many emails this hour, links requested too quickly, account
gone).

## Diagnosing

```bash
# is the endpoint alive? (405 = up and refusing GET, as designed)
curl -s -o /dev/null -w '%{http_code}\n' https://www.santodaime.it/portal-mail/relay.php

# which Mailjet attempts failed, which route accepted mail, and what did the queue do?
gcloud logging read 'textPayload:"MAIL_"' --project sao-irineu --freshness=1h
```

Search by marker. `MAIL_SENT_VIA_MAILJET` and `MAIL_SENT_VIA_RELAY` identify the
route that accepted the email, followed by the queue id. `MAIL_MAILJET_FAILED`
and `MAIL_RELAY_FAILED` record the failure that sent a recipient group to its
second route. Mailjet errors include the HTTP status and a provider error code
when available.

```bash
# emails the queue is retrying, delivered late, cancelled, or gave up on
gcloud logging read 'textPayload:"MAIL_RETRY_SCHEDULED" OR textPayload:"MAIL_DELIVERED_AFTER_RETRY" OR textPayload:"MAIL_CANCELLED" OR textPayload:"MAIL_GAVE_UP"' \
  --project sao-irineu --limit 50 --freshness=1d
```

The queue documents themselves (recipients, subject, attempts, `lastError`) are in
the Firebase console under Firestore → `mailQueue`.

The relay's own audit log is at `~/portal-mail-data/relay.log` on the hosting
(File Manager, one level above `public_html`), one tab-separated line per
request: timestamp, outcome, caller IP, recipients, subject.
