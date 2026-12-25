# Events and registrations

How the events engine works today: what an event is made of, what happens to a registration
from the form to the final confirmation, and what to watch for. Checked against the code on
2026-12-23.

- Fields of each document: [firestore-schema.md](firestore-schema.md).
- Why it was built this way: [the archived design record](archive/events-eventadmin-design.md).
- Known problems and planned work: [roadmap.md](roadmap.md). The numbers below, such as
  "task 14", refer to it.

The European Gathering has no code of its own: it is the event `encontro-europeu-2026`, and
`/european-gathering` redirects to it.

## Who does what

| Person | Where | What |
| --- | --- | --- |
| Event admin (`eventadmin`; `admin` and `superadmin` include it) | `/admin/events`, `/admin/events/:slug/registrations` | creates and publishes events, sees every registration, changes its status, approves or refuses the payment |
| Member with an approved ICEFLU profile | Home, `/events/:slug` | registers, corrects the registration while it is pending, and finds it again once the event is closed |
| Leader of the reference church | `/leader-review/:id`, from an emailed link, no account needed | approves, asks for an interview first, or refuses |
| Administration mailbox | `/payment-review/:id`, from an emailed link, no account needed | checks the proof of payment and approves or refuses it |

## The event

One document, `events/{slug}`. The slug is the document id, so it is unique and cannot be
changed later. The page checks the form with `validateEventInput()` in
[events.ts](../frontend/src/lib/events.ts).

- **Status.** `draft`, `published`, `closed` or `archived`. Home lists the published events to
  approved members. A closed event takes no more registrations, but the people registered still
  find it on Home: its page shows what they sent, where it stands, the programme, the directions
  and the bank details. Only event admins can open a draft or an archived event.
- **Places.** Either a total for the event (`capacityMode: 'total'`), or room types
  (`'rooms'`), each with its places, price per place and night, and whether meals and linen
  are included. A type can be renamed at any time: the registrations and the counters hold its
  `id`, the name it was first saved with. Do not remove a type that people have registered for:
  their places stop counting, and correcting the registration asks them for another type. An
  event last saved before 2026-12-23 may have a type with a slash in its name, which nobody can
  register for: open the event in the form and save it.
- **A type renamed before 2026-12-25** lost the registrations made under its old name, and they
  still do not count. If nobody has registered under the new name, remove the type, add it again
  with the old name and the same places and prices, and run the recount below. It can then be
  renamed safely.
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
2. Publish it, and file a trial registration with a test account and an address you can read.
3. If you change the places or the room types after people have registered, run
   `node scripts/recount-event-capacity.mjs --write`. The counters are recounted only when a
   registration changes (task 14). Renaming a room type needs none of this.
4. When registrations end, set it to `closed`. Approvals and refusals go on as before, but the
   people registered can no longer correct anything or send another proof of payment: publish
   the event again if someone has to. Archive it only when nobody needs its page any more.

The rules take a registration, or a correction of one, only while the event is `published`.

## A registration, step by step

| Step | What happens | Where |
| --- | --- | --- |
| 1. The person submits | The files are uploaded under the new registration's id, then the registration is written as `pending`. If the write fails, the files are deleted | `createEventRegistration()` in [eventRegistrations.ts](../frontend/src/lib/eventRegistrations.ts) |
| 2. The leader is emailed | A link signed for that registration and that leader's address, in the person's language. If the person corrects the address before anyone has answered, the new address gets its own link | `onEventRegistration`, `onRegistrationLeaderChange` |
| 3a. The leader approves | `leaderApproval: 'approved'`. The person is told, any consent sent with the registration becomes approved, and the administration is asked to check the payment | `leaderRespond` |
| 3b. The leader asks for an interview | `leaderApproval: 'approved-interview'`, `interview.status: 'awaiting'`. The person is told to contact their centre, with what the leader writes on how to do the interview. The leader records the outcome later, through the same link. It counts as their answer, and the registration goes on as in 3a or 3c | `leaderRespond` |
| 3c. The leader refuses | `leaderApproval: 'rejected'`. The person is told | `leaderRespond` |
| 4. The payment is approved | `paymentApproval: 'approved'`, by the administration's link or by an event admin | `paymentRespond`, or the registrations page |
| 5. Both have approved | The status becomes `approved` and the person gets the final confirmation | `onRegistrationBothApproved` |

The functions are in [functions/src/index.ts](../functions/src/index.ts). The leader's choices
are worked out in [leaderDecision.ts](../functions/src/leaderDecision.ts), which has unit
tests. It also accepts `approved-psychologist`, but the leader's page no longer offers it.

**What the leader writes.** Pressing "Introductory interview required" opens a box for the
instructions. The text goes to the person in that email and on the event's page (`forPerson` in
`leaderComments`), and until the outcome is recorded the leader can send another. The comments
box below it is for the event admins and is not emailed. The registrations page shows both,
including the instructions written as comments before 2026-12-25, which the person never got.

**After a refusal**, by the leader or of the payment, the place is free at once. The status stays
`pending` until an event admin changes it, so the leader can still change their mind and the
person can still send another proof of payment. An approval then takes the place again, even if
the event has filled up in the meantime: the event admin settles it.

**Registrations stopped before 2026-12-23.** Until then, the outcome of an interview did not
count as the leader's answer, and the registration went no further. The registrations page
shows those as "aprovado (entrevista) · pós-entrevista: aprovado" (or "rejeitado"). To move one
on, the leader opens their link again and presses "Approve" or "Reject".

### Status and places

`pending`, `under-review` and `approved` hold a place. `payment-overdue`, `rejected` and
`archived` do not, nor does a `pending` registration that was refused: to keep its place, set it
to `under-review`. The person is not told when their registration becomes `payment-overdue` or
`archived` (task 42). `onRegistrationCapacityChange` recounts `events/{id}/capacity` from the
registrations each time a status, an answer or a room type changes. No member can write those
counters.

The person can correct a registration only while it is `pending`. With any other status its page
shows it without the form, as when the event is closed. To let them change something, set it back
to `pending`.

The form refuses a registration when the counter says the event, or the room type, is full. It
is a check, not a reservation: two people taking the last place at the same moment can both
get in, and the event admin settles it.

### Review links

A link stops working 60 days after it was issued
([reviewToken.ts](../functions/src/reviewToken.ts)), and as soon as the leader's address on the
registration changes.

To send the leader a new one, press **Reenviar link ao dirigente** on the registrations page.
It goes to the address shown there, at most five times a day, and only while the leader still
has something to answer. If the person has changed the address since the page was opened,
nothing is sent and the page shows the new one.

Once a leader has asked for an interview, a corrected address gets no link by itself:
otherwise the person could choose who records the outcome. An event admin checks the address
and presses the button.

To hand a link over some other way, print one:

```bash
make leader-link ID=<registrationId> EMAIL=<leaderEmail> EVENT=<slug> BASE=https://portal.santodaime.it
```

`EMAIL` must be the address saved on the registration. The command needs
`docs/credentials/leader-token.env`, which is not in git. There is no such command for the
payment link: approve the payment from the registrations page instead.

If someone gives their own address as the leader's, no link is sent. The registrations page
marks the registration (`leaderReviewBlocked`), and the people who receive the portal's notices
are emailed. When the person corrects the address, the mark goes and the leader gets the link.
If they do lead their church, the button sends it to them after asking for a confirmation.

### Emails

| Email | To | Stops being retried when |
| --- | --- | --- |
| Request to review | the leader | the leader has answered, or the address has changed |
| The leader's decision, with the instructions for the interview | the person | the decision changes |
| Payment to check | the administration (one fixed address for every event) | the payment is approved or refused |
| Final confirmation | the person | the status is no longer `approved` |
| Someone named themselves as leader | the notice recipients | the mark is removed |

They all go through the mail queue ([email-delivery.md](email-delivery.md)). One person can
trigger at most five leader requests a day per event, corrected addresses included, and a leader
can answer a person's registration at most ten times a day.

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

- **There are no opening and closing dates** for registrations. An event opens and closes by
  its status.
- **One registration per person and event.** Opening the event's page again shows the
  registration already sent.
- **The two admin pages are in Portuguese only** (task 30).

## Tests

- Contribution, places and form checks: `eventRegistrations.test.ts`, `events.test.ts` and
  `pages/events/form.test.ts` in the frontend; renamed, added and removed room types in
  `pages/events/roomTypes.test.ts`.
- Where a registration stands, and what its page shows without the form:
  `pages/events/registrationSummary.test.ts`.
- The leader's decision, the links, the counters and what the review pages show:
  `functions/src/*.test.ts`.
- A registration from the form to the final confirmation, through the real functions, with the
  interview, a refusal, a corrected address and a link sent again:
  [registrationFlow.emulator.ts](../functions/src/registrationFlow.emulator.ts)
  (`make test-functions`). Email is intercepted.
- Who may read, write and upload what: [tests/rules](../tests/rules/README.md).
- Not covered: the pages themselves (task 21).
