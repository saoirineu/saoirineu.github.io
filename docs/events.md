# Events and registrations

How the events engine works today: what an event is made of, what happens to a registration
from the form to the final confirmation, and what to watch for. Checked against the code on
2026-12-22.

- Fields of each document: [firestore-schema.md](firestore-schema.md).
- Why it was built this way: [the archived design record](archive/events-eventadmin-design.md).
- Known problems and planned work: [roadmap.md](roadmap.md). The numbers below, such as
  "task 1", refer to it.

The European Gathering has no code of its own: it is the event `encontro-europeu-2026`, and
`/european-gathering` redirects to it.

## Who does what

| Person | Where | What |
| --- | --- | --- |
| Event admin (`eventadmin`; `admin` and `superadmin` include it) | `/admin/events`, `/admin/events/:slug/registrations` | creates and publishes events, sees every registration, changes its status, approves or refuses the payment |
| Member with an approved ICEFLU profile | Home, `/events/:slug` | registers, and corrects the registration while it is pending |
| Leader of the reference church | `/leader-review/:id`, from an emailed link, no account needed | approves, asks for an interview first, or refuses |
| Administration mailbox | `/payment-review/:id`, from an emailed link, no account needed | checks the proof of payment and approves or refuses it |

## The event

One document, `events/{slug}`. The slug is the document id, so it is unique and cannot be
changed later. The page checks the form with `validateEventInput()` in
[events.ts](../frontend/src/lib/events.ts).

- **Status.** `draft`, `published`, `closed` or `archived`. Only event admins can open an event
  that is not `published`. Home lists the published ones to approved members.
- **Places.** Either a total for the event (`capacityMode: 'total'`), or room types
  (`'rooms'`), each with its places, price per place and night, and whether meals and linen
  are included.
- **Contribution for the works.** Either by how many works the person attends and whether they
  are a visitor, a fardado or an ICEFLU member (`worksMode: 'byCount'`), or a price per work
  that depends on its category (healing work or official calendar) and on the membership the
  person declares (`'byMembership'`). In the second mode every work needs a category.
- **Deposit.** A percentage of the total, shown to the person. It is not stored.
- **Consent.** `standard` asks for the signed informed consent of first-timers and of anyone
  without one approved in the last 12 months. `noviceOnly` asks first-timers only.
- **Documents.** Links to the programme and the directions, one per language.

### Setting up an event

1. Create it in `/admin/events` as a draft: title in the four languages, works, places,
   prices, payment details.
2. Give room types names **without a slash**. "Camera 3-4 posti" works; "Camera 3/4 posti"
   makes every registration for that type fail (task 3).
3. Publish it, and file a trial registration with a test account and an address you can read.
4. If you change the places or the room types after people have registered, run
   `node scripts/recount-event-capacity.mjs --write`. The counters are recounted only when a
   registration changes (task 14).

## A registration, step by step

| Step | What happens | Where |
| --- | --- | --- |
| 1. The person submits | The files are uploaded under the new registration's id, then the registration is written as `pending`. If the write fails, the files are deleted | `createEventRegistration()` in [eventRegistrations.ts](../frontend/src/lib/eventRegistrations.ts) |
| 2. The leader is emailed | A link signed for that registration and that leader's address, in the person's language | `onEventRegistration` |
| 3a. The leader approves | `leaderApproval: 'approved'`. The person is told, any consent sent with the registration becomes approved, and the administration is asked to check the payment | `leaderRespond` |
| 3b. The leader asks for an interview | `leaderApproval: 'approved-interview'`, `interview.status: 'awaiting'`. The person is told to contact their centre. The leader records the outcome later, through the same link | `leaderRespond` |
| 3c. The leader refuses | `leaderApproval: 'rejected'`. The person is told | `leaderRespond` |
| 4. The payment is approved | `paymentApproval: 'approved'`, by the administration's link or by an event admin | `paymentRespond`, or the registrations page |
| 5. Both have approved | The status becomes `approved` and the person gets the final confirmation | `onRegistrationBothApproved` |

The functions are in [functions/src/index.ts](../functions/src/index.ts). The leader's choices
are worked out in [leaderDecision.ts](../functions/src/leaderDecision.ts), which has unit
tests. It also accepts `approved-psychologist`, but the leader's page no longer offers it.

**Where this breaks today**

- **After an interview, the registration stops** (task 1). Recording a positive outcome leaves
  `leaderApproval` at `approved-interview`, so steps 4 and 5 never start. Until it is fixed,
  the leader can press "Approve" after recording the outcome: the page shows the first set of
  buttons again, and that approval starts step 4.
- **Correcting the leader's email sends nothing** (task 2). The link already sent stops
  working, because it is signed for the old address, and the new address gets none. Send one
  by hand with `make leader-link` (below).
- **A refusal does not free the place** (task 4). The status stays `pending` until an event
  admin changes it.

### Status and places

`pending`, `under-review` and `approved` hold a place. `payment-overdue`, `rejected` and
`archived` do not. `onRegistrationCapacityChange` recounts `events/{id}/capacity` from the
registrations each time a status or a room type changes. No member can write those counters.

The form refuses a registration when the counter says the event, or the room type, is full. It
is a check, not a reservation: two people taking the last place at the same moment can both
get in, and the event admin settles it.

### Review links

A link carries the time it was issued and stops working after 60 days
([reviewToken.ts](../functions/src/reviewToken.ts)). To issue a new one for a leader:

```bash
make leader-link ID=<registrationId> EMAIL=<leaderEmail> EVENT=<slug> BASE=https://portal.santodaime.it
```

`EMAIL` must be the address saved on the registration. The command needs
`docs/credentials/leader-token.env`, which is not in git. There is no such command for the
payment link: approve the payment from the registrations page instead.

If someone gives their own address as the leader's, no link is sent. The registration is
marked `leaderReviewBlocked` and the people who receive the portal's notices are emailed.

### Emails

| Email | To | Stops being retried when |
| --- | --- | --- |
| Request to review | the leader | the leader has answered |
| The leader's decision | the person | the decision changes |
| Payment to check | the administration (one fixed address for every event) | the payment is approved or refused |
| Final confirmation | the person | the status is no longer `approved` |
| Someone named themselves as leader | the notice recipients | the mark is removed |

They all go through the mail queue ([email-delivery.md](email-delivery.md)). One person can
trigger at most five leader requests a day per event.

## Contribution

`calculateEventContribution()` works it out in the browser and stores the breakdown on the
registration. The review pages show the stored figure.

- **Counted in total places:** nights × the lodging rate (or the meals rate, for people who
  come for the meals only), plus the works, plus extra linen if asked for.
- **By room type:** nights × the type's price per place, plus nights × the meals rate if the
  type has no meals, plus extra linen only if the type has none, plus the works.

## Consent

Signed consents are kept per person in `users/{uid}/consents`, not per event, so one approved
form serves every event for 12 months. A person can send it from Home or with a registration.
It is approved by a user admin, or by the leader's approval when it came with the
registration. The blank form follows the person's age: the minor's form until 18, after which
that consent stops counting. See [consents.ts](../frontend/src/lib/consents.ts).

## Other limits

- **Closing an event hides it from the people registered** (task 5). They see "event not
  found", because the rules let members read published events only.
- **There are no opening and closing dates** for registrations. An event opens and closes by
  its status.
- **One registration per person and event.** Opening the event's page again shows the
  registration already sent.
- **The two admin pages are in Portuguese only** (task 30).

## Tests

- Contribution, places and form checks: `eventRegistrations.test.ts`, `events.test.ts` and
  `pages/events/form.test.ts` in the frontend.
- The leader's decision, the links, the counters and what the review pages show:
  `functions/src/*.test.ts`.
- Who may read, write and upload what: [tests/rules](../tests/rules/README.md).
- Not covered: the functions that send the emails and move a registration from one step to the
  next. Tasks 1 and 2 went unnoticed for that reason.
