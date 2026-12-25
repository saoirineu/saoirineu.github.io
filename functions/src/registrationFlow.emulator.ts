// A registration from the form to the final confirmation, and a member's profile sent back and
// submitted again, through the real functions, against the Firestore emulator. Every request
// the functions make is intercepted, so nothing is emailed. Not part of `npm test` (it needs
// the emulator); from the repo root: make test-functions

import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

import { getFirestore, Timestamp, type DocumentSnapshot } from 'firebase-admin/firestore';

import {
  leaderRespond,
  leaderView,
  onEventRegistration,
  onRegistrationBothApproved,
  onRegistrationCapacityChange,
  onRegistrationLeaderChange,
  onUserApprovalDecision,
  onUserApprovalPending,
  paymentRespond,
  paymentView,
  resendLeaderReviewCallable,
  retryQueuedMail
} from './index';
import { IMMEDIATE_RETRY_DELAY_MS } from './mailQueue';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Refusing to run against a real project: FIRESTORE_EMULATOR_HOST is not set.');
}

Object.assign(process.env, {
  APP_BASE_URL: 'https://portal.example',
  LEADER_TOKEN_SECRET: 'test-secret',
  MAILJET_API_KEY: 'test-key',
  MAILJET_SECRET_KEY: 'test-secret',
  MAIL_RELAY_TOKEN: 'test-token'
});
for (const level of ['log', 'warn', 'error'] as const) mock.method(console, level, () => undefined);
// The queue's pause between two attempts has its own tests; waiting for it here proves nothing.
const { setTimeout } = globalThis;
mock.method(globalThis, 'setTimeout', (callback: () => void, ms?: number, ...rest: []) =>
  setTimeout(callback, ms === IMMEDIATE_RETRY_DELAY_MS ? 0 : ms, ...rest));

// ---- Email, intercepted -----------------------------------------------------

type Mail = { to: string[]; subject: string; text: string };
let mailUp = true;
let inbox: Mail[] = [];

globalThis.fetch = (async (input: unknown, init?: { body?: unknown }) => {
  const url = String(input);
  const body = JSON.parse(String(init?.body));
  if (!mailUp) throw new TypeError('fetch failed');
  if (url === 'https://api.mailjet.com/v3.1/send') {
    const [message] = body.Messages;
    inbox.push({ to: message.To.map((to: { Email: string }) => to.Email), subject: message.Subject, text: message.TextPart });
    return new Response(JSON.stringify({ Messages: [{ Status: 'success' }] }));
  }
  if (url === 'https://www.santodaime.it/portal-mail/relay.php') {
    inbox.push({ to: body.to, subject: body.subject, text: body.text });
    return new Response('{"ok":true}');
  }
  throw new Error(`Unexpected request to ${url}`);
}) as typeof fetch;

/** The emails since the last call, as "recipient: subject". */
function newMail(): string[] {
  return inbox.splice(0).map(mail => `${mail.to.join(', ')}: ${mail.subject}`);
}

type Link = { id: string; token: string; eventId: string };

/** The review link in the latest email to this address. */
function linkSentTo(address: string): Link {
  const mail = [...inbox].reverse().find(({ to }) => to.includes(address));
  const match = mail?.text.match(/https:\/\/portal\.example\/(?:leader|payment)-review\/([^?]+)\?t=([^&]+)&e=(\S+)/);
  assert.ok(match, `no review link was sent to ${address}`);
  return { id: match[1], token: match[2], eventId: decodeURIComponent(match[3]) };
}

// ---- The registration and its triggers --------------------------------------

const db = getFirestore();
const eventId = 'lavori-2027';
const ref = db.doc(`events/${eventId}/registrations/r1`);
const params = { eventId, id: ref.id };
const LEADER = 'leader@example.com';
const PAYMENTS = 'amministrazione@stellazzurra.org';

let seen: DocumentSnapshot | undefined;
let deliveries = 0;

/** Runs the triggers for the latest write, and for the writes they make in turn. */
async function settle() {
  for (;;) {
    const before = seen;
    const after = await ref.get();
    if (before?.updateTime && after.updateTime && before.updateTime.isEqual(after.updateTime)) return;
    seen = after;
    const event = { id: `event-${(deliveries += 1)}`, params };
    const change = { ...event, data: { before: before ?? { data: () => undefined }, after } };
    await Promise.all([
      before ? onRegistrationLeaderChange.run(change as never) : onEventRegistration.run({ ...event, data: after } as never),
      onRegistrationBothApproved.run(change as never),
      onRegistrationCapacityChange.run(change as never)
    ]);
  }
}

async function register(fields: Record<string, unknown> = {}) {
  await ref.set({
    locale: 'it',
    firstName: 'Anna',
    lastName: 'Bianchi',
    userId: 'anna',
    email: 'anna@example.com',
    church: 'Chiesa',
    centerLeader: 'Bruno',
    centerLeaderEmail: LEADER,
    status: 'pending',
    submittedAt: Timestamp.now(),
    ...fields
  });
  await settle();
}

async function edit(fields: Record<string, unknown>) {
  await ref.update(fields);
  await settle();
}

const registration = async () => (await ref.get()).data() ?? {};

const answer = async (link: Link, response: { decision?: string; interviewOutcome?: string; comment?: string }) => {
  await leaderRespond.run({ data: { ...link, ...response } } as never);
  await settle();
};

/** The button on the registrations page, which shows the address saved on the registration. */
const resend = async (uid: string | null, extra: Record<string, unknown> = {}) => {
  const address = (await registration()).centerLeaderEmail;
  return resendLeaderReviewCallable.run({ data: { ...params, address, ...extra }, auth: uid ? { uid } : undefined } as never);
};

const refusedFor = (reason: string) => (error: unknown) => {
  assert.equal((error as { details?: { reason?: string } }).details?.reason, reason);
  return true;
};

beforeEach(async () => {
  const used = [`events/${eventId}/registrations`, `events/${eventId}/capacity`, 'mailQueue', 'mailThrottle', 'settings'];
  await Promise.all(used.map(async path => Promise.all((await db.collection(path).listDocuments()).map(doc => doc.delete()))));
  await Promise.all([
    db.doc(`events/${eventId}`).set({ title: { it: 'Lavori' }, capacityMode: 'total', totalSlots: 10 }),
    db.doc('users/anna').set({ email: 'anna.account@example.com' }),
    db.doc('users/organizer').set({ systemRoles: ['eventadmin'] })
  ]);
  mailUp = true;
  inbox = [];
  seen = undefined;
});

// ---- Tests ------------------------------------------------------------------

test('approved by the leader and by the administration, a registration is confirmed', async () => {
  await register();
  const link = linkSentTo(LEADER);
  assert.deepEqual(newMail(), [`${LEADER}: Registration approval request — Anna Bianchi`]);

  await answer(link, { decision: 'approved' });
  const payment = linkSentTo(PAYMENTS);
  assert.deepEqual(newMail(), ['anna@example.com: Iscrizione approvata — Lavori', `${PAYMENTS}: Payment verification — Anna Bianchi`]);
  assert.equal((await registration()).status, 'pending');

  await paymentRespond.run({ data: { ...payment, decision: 'approved' } } as never);
  await settle();
  assert.deepEqual(newMail(), ['anna@example.com: Iscrizione confermata — Lavori']);
  assert.equal((await registration()).status, 'approved');
});

test('approved after an interview, a registration goes on to the payment and is confirmed', async () => {
  await register();
  const link = linkSentTo(LEADER);
  newMail();

  await answer(link, { decision: 'approved-interview' });
  assert.deepEqual(newMail(), ['anna@example.com: Iscrizione in sospeso — Lavori']);

  await answer(link, { interviewOutcome: 'approved' });
  const payment = linkSentTo(PAYMENTS);
  assert.deepEqual(newMail(), ['anna@example.com: Iscrizione approvata — Lavori', `${PAYMENTS}: Payment verification — Anna Bianchi`]);
  const { leaderApproval, interview } = await registration();
  assert.equal(leaderApproval, 'approved');
  assert.equal(interview.required, 'standard');
  assert.equal(interview.status, 'approved');

  await paymentRespond.run({ data: { ...payment, decision: 'approved' } } as never);
  await settle();
  assert.deepEqual(newMail(), ['anna@example.com: Iscrizione confermata — Lavori']);
  assert.equal((await registration()).status, 'approved');
});

test('refused after an interview, the person is told and no payment is asked for', async () => {
  await register();
  const link = linkSentTo(LEADER);
  await answer(link, { decision: 'approved-interview' });
  newMail();

  await answer(link, { interviewOutcome: 'rejected' });
  assert.deepEqual(newMail(), ['anna@example.com: Iscrizione rifiutata — Lavori']);
  assert.equal((await registration()).leaderApproval, 'rejected');
});

test('what the leader writes with the request for an interview reaches the person, and only that', async () => {
  await register();
  const link = linkSentTo(LEADER);
  newMail();

  await answer(link, { comment: 'Non lo conosco.' });
  assert.deepEqual(newMail(), []);

  await answer(link, { decision: 'approved-interview', comment: ' Chiama Bruno,\nla sera. ' });
  assert.match(inbox[0].text, /fare il colloquio\.\n\nIndicazioni del dirigente per il colloquio:\n\nChiama Bruno,\nla sera\.\n\n─/);
  assert.doesNotMatch(inbox[0].text, /conosco\./);
  assert.deepEqual(newMail(), ['anna@example.com: Iscrizione in sospeso — Lavori']);

  // While the interview is awaited, asking for it again sends the new text.
  await answer(link, { decision: 'approved-interview', comment: 'Domenica alle 10.' });
  assert.match(inbox[0].text, /colloquio:\n\nDomenica alle 10\.\n\n─/);
  newMail();

  await answer(link, { interviewOutcome: 'approved', comment: 'È andata bene.' });
  assert.equal(inbox.some(mail => mail.text.includes('andata bene')), false);

  const { leaderComments } = (await leaderView.run({ data: link } as never)) as { leaderComments: { text: string; forPerson: boolean }[] };
  assert.deepEqual(leaderComments.map(({ text, forPerson }) => [text, forPerson]), [
    ['Non lo conosco.', false],
    ['Chiama Bruno,\nla sera.', true],
    ['Domenica alle 10.', true],
    ['È andata bene.', false]
  ]);
});

test('one registration cannot make the portal write to a person more than ten times a day', async () => {
  await register();
  const link = linkSentTo(LEADER);
  newMail();
  for (let i = 0; i < 10; i += 1) await answer(link, { decision: 'approved-interview', comment: `Testo ${i}` });
  assert.equal(newMail().length, 10);

  await assert.rejects(async () => answer(link, { decision: 'approved-interview', comment: 'Ancora' }), refusedFor('rate-limited'));
  assert.deepEqual(newMail(), []);
  assert.equal((await registration()).leaderComments.length, 10);
  // A comment for the event admins sends nothing, so it still goes through.
  await answer(link, { comment: 'Per gli organizzatori' });
  assert.equal((await registration()).leaderComments.length, 11);
});

test('a corrected leader address gets a link that works, and the old one stops', async () => {
  await register({ centerLeaderEmail: 'laeder@example.com' });
  const old = linkSentTo('laeder@example.com');
  newMail();

  await edit({ centerLeaderEmail: LEADER });
  const link = linkSentTo(LEADER);
  assert.deepEqual(newMail(), [`${LEADER}: Registration approval request — Anna Bianchi`]);

  await assert.rejects(async () => leaderView.run({ data: old } as never), { code: 'permission-denied' });
  await answer(link, { decision: 'approved' });
  assert.equal((await registration()).leaderApproval, 'approved');
});

test('an edit that keeps the leader sends nothing, and their link keeps working', async () => {
  await register();
  const link = linkSentTo(LEADER);
  newMail();

  await edit({ church: 'Altra chiesa', centerLeaderEmail: ' Leader@Example.com ' });
  assert.deepEqual(newMail(), []);
  const view = (await leaderView.run({ data: link } as never)) as { church: string };
  assert.equal(view.church, 'Altra chiesa');
});

test('a link still waiting to go out is dropped when the address is corrected', async () => {
  mailUp = false;
  await register({ centerLeaderEmail: 'laeder@example.com' });
  assert.deepEqual(newMail(), []);

  mailUp = true;
  await edit({ centerLeaderEmail: LEADER });
  assert.deepEqual(newMail(), [`${LEADER}: Registration approval request — Anna Bianchi`]);

  const waiting = await db.collection('mailQueue').where('status', '==', 'pending').get();
  assert.equal(waiting.size, 1);
  await waiting.docs[0].ref.update({ nextAttemptAt: Timestamp.fromMillis(0) });
  await retryQueuedMail.run({} as never);
  assert.deepEqual(newMail(), []);
  assert.equal((await waiting.docs[0].ref.get()).data()?.status, 'cancelled');
});

test('one person cannot make the portal write to more than five leaders a day for an event', async () => {
  await register({ centerLeaderEmail: 'leader1@example.com' });
  for (let i = 2; i <= 7; i += 1) await edit({ centerLeaderEmail: `leader${i}@example.com` });
  assert.equal(newMail().length, 5);
});

test('after an interview was asked for, only an event admin can send the link to another address', async () => {
  await register();
  await answer(linkSentTo(LEADER), { decision: 'approved-interview' });
  newMail();

  await edit({ centerLeaderEmail: 'other@example.com' });
  assert.deepEqual(newMail(), []);

  // The page was opened before the change: the admin has not seen the new address.
  await assert.rejects(async () => resend('organizer', { address: LEADER }), refusedFor('address-changed'));
  await assert.rejects(async () => resend('organizer', { address: undefined }), refusedFor('address-changed'));
  assert.deepEqual(newMail(), []);

  assert.deepEqual(await resend('organizer'), { status: 'sent', email: 'other@example.com' });
  await answer(linkSentTo('other@example.com'), { interviewOutcome: 'approved' });
  assert.equal((await registration()).leaderApproval, 'approved');
});

test('naming oneself as the leader sends no link and tells the administration, until it is corrected', async () => {
  await register({ centerLeaderEmail: 'anna.account+leader@example.com' });
  assert.equal((await registration()).leaderReviewBlocked, 'self-nominated');
  const [notice] = inbox;
  assert.match(notice.text, /https:\/\/portal\.example\/admin\/events\/lavori-2027\/registrations/);
  assert.deepEqual(newMail(), ['info@santodaime.it, stellazzurra@santodaime.it: Registration needs a reference church — Anna Bianchi']);

  await edit({ centerLeaderEmail: LEADER });
  assert.deepEqual(newMail(), [`${LEADER}: Registration approval request — Anna Bianchi`]);
  const corrected = await registration();
  assert.equal('leaderReviewBlocked' in corrected || 'leaderReviewBlockedAt' in corrected, false);

  await edit({ centerLeaderEmail: 'anna@example.com' });
  assert.equal((await registration()).leaderReviewBlocked, 'self-nominated');
  assert.deepEqual(newMail(), ['info@santodaime.it, stellazzurra@santodaime.it: Registration needs a reference church — Anna Bianchi']);
});

test('a late trigger does not mark a registration whose address was corrected meanwhile', async () => {
  await register();
  newMail();
  const stale = await ref.get();
  const selfNamed = { ref, data: () => ({ ...stale.data(), centerLeaderEmail: 'anna@example.com' }) };
  await onRegistrationLeaderChange.run({ id: 'late', params, data: { before: stale, after: selfNamed } } as never);
  assert.equal('leaderReviewBlocked' in (await registration()), false);
  assert.deepEqual(newMail(), []);
});

test('only event admins may send a link again', async () => {
  await register();
  newMail();
  await assert.rejects(async () => resend(null), { code: 'unauthenticated' });
  await assert.rejects(async () => resend('anna'), { code: 'permission-denied' });
  await db.doc('users/organizer').set({ systemRoles: ['useradmin'] });
  await assert.rejects(async () => resend('organizer'), { code: 'permission-denied' });
  assert.deepEqual(newMail(), []);

  for (const role of ['eventadmin', 'admin', 'superadmin']) {
    await db.doc('users/organizer').set({ systemRole: role });
    assert.deepEqual(await resend('organizer'), { status: 'sent', email: LEADER }, role);
  }
});

test('a link sent again works, and the first one keeps working', async () => {
  await register();
  const first = linkSentTo(LEADER);
  newMail();
  await resend('organizer');
  const second = linkSentTo(LEADER);
  await leaderView.run({ data: first } as never);
  await answer(second, { decision: 'approved' });
  assert.equal((await registration()).leaderApproval, 'approved');
  await assert.rejects(async () => resend('organizer'), refusedFor('answered'));
});

test('a link goes to the applicant only when an event admin confirms they lead their church', async () => {
  await register({ centerLeaderEmail: 'anna@example.com' });
  newMail();
  await assert.rejects(async () => resend('organizer'), refusedFor('self-nominated'));
  assert.deepEqual(newMail(), []);

  assert.deepEqual(await resend('organizer', { confirmSelfNominated: true }), { status: 'sent', email: 'anna@example.com' });
  await settle();
  assert.deepEqual(newMail(), ['anna@example.com: Registration approval request — Anna Bianchi']);
  assert.equal('leaderReviewBlocked' in (await registration()), false);
});

test('the refusals an event admin can meet are told apart', async () => {
  await assert.rejects(async () => resend('organizer'), refusedFor('not-found'));
  await register({ centerLeaderEmail: '' });
  await assert.rejects(async () => resend('organizer'), refusedFor('no-address'));

  await edit({ centerLeaderEmail: LEADER });
  newMail();
  for (let i = 0; i < 5; i += 1) await resend('organizer');
  await assert.rejects(async () => resend('organizer'), refusedFor('rate-limited'));
  assert.equal(newMail().length, 5);
});

test('a room type with a slash in its name does not stop the count of the others', async () => {
  const rooms = [{ name: 'Camera 3/4', capacity: 4 }, { name: 'Tenda', capacity: 2 }];
  await db.doc(`events/${eventId}`).set({ title: { it: 'Lavori' }, capacityMode: 'rooms', rooms });
  await register({ capacityBucket: 'Tenda' });
  const counters = await db.collection(`events/${eventId}/capacity`).get();
  assert.deepEqual(counters.docs.map(doc => [doc.id, doc.data().reserved, doc.data().available]), [['Tenda', 1, 1]]);
});

/**
 * The room type the leader's page and the payment page show for a registration with this
 * counter, each before and after the answer.
 */
async function roomsShown(capacityBucket: string) {
  await register({ capacityBucket });
  const shown = [];
  const leader = linkSentTo(LEADER);
  shown.push(await leaderView.run({ data: leader } as never));
  shown.push(await leaderRespond.run({ data: { ...leader, decision: 'approved' } } as never));
  await settle();
  const payment = linkSentTo(PAYMENTS);
  shown.push(await paymentView.run({ data: payment } as never));
  shown.push(await paymentRespond.run({ data: { ...payment, decision: 'approved' } } as never));
  await settle();
  return (shown as { capacityBucket: string | null }[]).map(view => view.capacityBucket);
}

test('the review pages show no room type for an event that counts its places in one total', async () => {
  assert.deepEqual(await roomsShown('total'), [null, null, null, null]);
});

test('the review pages name the room type of an event that has them', async () => {
  await db.doc(`events/${eventId}`).set({ title: { it: 'Lavori' }, capacityMode: 'rooms', rooms: [{ name: 'Tenda', capacity: 2 }] });
  assert.deepEqual(await roomsShown('Tenda'), ['Tenda', 'Tenda', 'Tenda', 'Tenda']);
});

test('a renamed room type keeps the registrations made for it, and the review pages show the new name', async () => {
  const rooms = (name: string) => db.doc(`events/${eventId}`).set({ title: { it: 'Lavori' }, capacityMode: 'rooms', rooms: [{ id: 'Tenda', name, capacity: 2 }] });
  await rooms('Tenda');
  await ref.parent.doc('earlier').set({ capacityBucket: 'Tenda', status: 'approved' });
  await rooms('Tenda grande');
  assert.deepEqual(await roomsShown('Tenda'), ['Tenda grande', 'Tenda grande', 'Tenda grande', 'Tenda grande']);
  const counters = await db.collection(`events/${eventId}/capacity`).get();
  assert.deepEqual(counters.docs.map(doc => [doc.id, doc.data().reserved, doc.data().available]), [['Tenda', 2, 0]]);
});

/** The places taken and free, as the registration form reads them. */
async function places(): Promise<unknown[]> {
  const counter = (await db.doc(`events/${eventId}/capacity/total`).get()).data() ?? {};
  return [counter.reserved, counter.available];
}

test('a refusal gives the place back, and an approval after it takes the place again', async () => {
  await register({ capacityBucket: 'total' });
  const leader = linkSentTo(LEADER);
  assert.deepEqual(await places(), [1, 9]);

  await answer(leader, { decision: 'rejected' });
  assert.deepEqual(await places(), [0, 10]);
  // Still pending: the leader may change their mind, and an event admin decides the status.
  assert.equal((await registration()).status, 'pending');
  await answer(leader, { decision: 'approved' });
  assert.deepEqual(await places(), [1, 9]);

  const payment = linkSentTo(PAYMENTS);
  const checkPayment = async (decision: string) => {
    await paymentRespond.run({ data: { ...payment, decision } } as never);
    await settle();
  };
  await checkPayment('rejected');
  assert.deepEqual(await places(), [0, 10]);
  await checkPayment('approved');
  assert.deepEqual(await places(), [1, 9]);
  assert.equal((await registration()).status, 'approved');
});

test('while email is down, sending a link again leaves one waiting, not several', async () => {
  await register();
  newMail();
  mailUp = false;
  assert.deepEqual(await resend('organizer'), { status: 'queued', email: LEADER });
  assert.deepEqual(await resend('organizer'), { status: 'queued', email: LEADER });
  assert.equal((await db.collection('mailQueue').where('status', '==', 'pending').get()).size, 1);
});

/** Saves these fields on Anna's profile and runs the triggers for that write. */
async function saveProfile(fields: Record<string, unknown>) {
  const profile = db.doc('users/anna');
  const before = await profile.get();
  await profile.update(fields);
  const event = { id: `event-${(deliveries += 1)}`, params: { uid: profile.id }, data: { before, after: await profile.get() } };
  await Promise.all([onUserApprovalPending.run(event as never), onUserApprovalDecision.run(event as never)]);
}

test('a profile submitted again after a revision request says so to the admins, with the note', async () => {
  const submit = async (identityDocumentPrimaryName: string) => {
    await saveProfile({ approvalStatus: 'pending', approvalSubmittedAt: Timestamp.now(), identityDocumentPrimaryName });
    assert.equal(inbox.length, 1);
    return inbox.splice(0)[0];
  };

  const first = await submit('first.jpg');
  assert.ok(first.to.includes('info@santodaime.it'));
  assert.ok(first.text.startsWith('A user profile is ready for administrative approval.\n'));

  // As the review page saves a revision request: the note, then the status.
  await saveProfile({ adminNote: 'The photo is too dark to read.' });
  await saveProfile({ approvalStatus: 'needs-info' });
  assert.deepEqual(newMail(), ['anna.account@example.com: Your ICEFLU membership needs revision — Portal Integração ICEFLU']);

  const second = await submit('second.jpg');
  assert.deepEqual([second.to, second.subject], [first.to, first.subject]);
  assert.deepEqual(second.text.split('\n').slice(0, 2), [
    'Submitted again after a revision request.',
    'Note from the administration: The photo is too dark to read.'
  ]);
  assert.ok(second.text.includes('Identity document: second.jpg'));
});
