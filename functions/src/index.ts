import { initializeApp } from 'firebase-admin/app';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onDocumentCreated, onDocumentUpdated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret, defineString } from 'firebase-functions/params';

import { computeLeaderResponse, LEADER_DECISIONS, type LeaderDecision } from './leaderDecision';
import { signReviewToken, verifyReviewToken, type TokenVerdict } from './reviewToken';
import { evaluateThrottle, type ThrottleState } from './mailThrottle';
import { isSelfNominatedLeader } from './leaderReference';
import { awaitsLeader, leaderChangedBeforeAnswer, leaderReviewGuard, normalizeLeaderAddress, sameLeader } from './leaderLink';
import { computeCapacityRows, eventCapacityBuckets, holdsPlace } from './eventCapacity';
import { workExitChanges, workExitTransactions } from './workSacrament';
import { buildTransferConfirmationMail, planTransferConfirmation, transferRecipient } from './transferMail';
import { buildTreasurerRequestMail, planTreasurerRequest, TREASURER_EMAIL } from './treasurerMail';
import { buildUserApprovalEmailBody } from './approvalNotice';
import { eventName, eventTitles, namedEvent, registrationMembership, registrationRoom, selectedWorkLabels, subjectWithEvent } from './registrationView';
import { describeSendError, type MailGuard } from './mailQueue';
import { createMailQueue, type PortalMail, type QueueOutcome } from './mailQueueRuntime';
import { assertMailjetSuccess, buildMailjetPayload } from './mailjet';
import { mailjetUsageQuery, summarizeMailjetUsage, USAGE_WINDOW_DAYS } from './mailjetUsage';
import { mailEventId, parseMailjetEvents, shouldResendViaRelay, webhookAuthorized } from './mailjetEvents';
import { summarizeQueue } from './mailHealth';
import { withDeliveryFooter } from './mailFooter';
import { PartialDeliveryError, routeGroups, type Delivery, type MailRoute } from './mailRouting';

initializeApp();

const mailjetApiKey = defineSecret('MAILJET_API_KEY');
const mailjetSecretKey = defineSecret('MAILJET_SECRET_KEY');
// Shared with Mailjet's Event API callbacks (see `make mailjet-webhooks`).
const mailjetWebhookToken = defineSecret('MAILJET_WEBHOOK_TOKEN');
const mailRelayToken = defineSecret('MAIL_RELAY_TOKEN');
// Endpoint on the santodaime.it hosting account (see scripts/portal-mail/).
const MAIL_RELAY_URL = 'https://www.santodaime.it/portal-mail/relay.php';
const leaderTokenSecret = defineSecret('LEADER_TOKEN_SECRET');

/** Everything a mail-sending function needs declared on it. */
const MAIL_SECRETS = [mailjetApiKey, mailjetSecretKey, mailRelayToken];
const appBaseUrl = defineString('APP_BASE_URL', { default: 'https://portal.santodaime.it' });

// Always-on recipients of the "new ICEFLU registration pending" admin notice.
// Admins can add more via the settings/notifications doc (see loadNotificationRecipients).
const BASELINE_NOTIFY = ['info@santodaime.it', 'stellazzurra@santodaime.it'];

// Administration mailbox that verifies the payment for event registrations.
const PAYMENT_ADMIN_EMAIL = 'amministrazione@stellazzurra.org';

type LeaderComment = {
  text: string;
  at: Timestamp;
  /** Written with the request for an interview: the person is emailed it. The others are for the event admins. */
  forPerson?: boolean;
};

// Leader token is scoped to events/{eventId}/registrations/{registrationId}.
function leaderTokenPayload(registrationId: string, leaderEmail: string, eventId: string) {
  return `${eventId}:${registrationId}:${normalizeLeaderAddress(leaderEmail)}`;
}

// Payment token is scoped to the administration mailbox for a given registration.
function paymentTokenPayload(registrationId: string, eventId: string) {
  return `payment:${eventId}:${registrationId}:${PAYMENT_ADMIN_EMAIL}`;
}

function signLeaderToken(registrationId: string, leaderEmail: string, secret: string, eventId: string) {
  return signReviewToken(leaderTokenPayload(registrationId, leaderEmail, eventId), secret, Date.now());
}

function signPaymentToken(registrationId: string, secret: string, eventId: string) {
  return signReviewToken(paymentTokenPayload(registrationId, eventId), secret, Date.now());
}

/** Turns a verdict into the error the review pages can explain to a person. */
function assertTokenAccepted(verdict: TokenVerdict) {
  if (verdict === 'valid') return;
  if (verdict === 'expired') {
    throw new HttpsError(
      'deadline-exceeded',
      'This review link has expired. Ask the portal administration for a fresh one.',
      { reason: 'token-expired' }
    );
  }
  throw new HttpsError('permission-denied', 'Invalid token.');
}

function buildLeaderReviewUrl(registrationId: string, token: string, eventId: string) {
  const base = appBaseUrl.value().replace(/\/$/, '');
  return `${base}/leader-review/${registrationId}?t=${token}&e=${encodeURIComponent(eventId)}`;
}

function buildPaymentReviewUrl(registrationId: string, token: string, eventId: string) {
  const base = appBaseUrl.value().replace(/\/$/, '');
  return `${base}/payment-review/${registrationId}?t=${token}&e=${encodeURIComponent(eventId)}`;
}

type LeaderEmailLocale = 'pt' | 'en' | 'es' | 'it';

function normalizeLeaderEmailLocale(value: unknown): LeaderEmailLocale {
  return value === 'pt' || value === 'en' || value === 'es' || value === 'it' ? value : 'it';
}

// The event is named from its title (it used to say "Encontro Europeu" for every event).
const leaderEmailByLocale: Record<
  LeaderEmailLocale,
  (args: { leaderName: string; reviewUrl: string; event: string }) => string
> = {
  it: ({ leaderName, reviewUrl, event }) =>
    [
      `Caro ${leaderName},`,
      ``,
      `hai ricevuto questa email perché qualcuno che fa riferimento alla vostra chiesa si vuole iscrivere all'evento${namedEvent(event)}, e tu devi approvare o meno tale iscrizione a questo link:`,
      reviewUrl,
      ``,
      `Grazie`,
    ].join('\n'),
  pt: ({ leaderName, reviewUrl, event }) =>
    [
      `Caro(a) ${leaderName},`,
      ``,
      `você recebeu este e-mail porque alguém que faz referência à sua igreja deseja se inscrever no evento${namedEvent(event)}, e cabe a você aprovar ou não essa inscrição neste link:`,
      reviewUrl,
      ``,
      `Obrigado`,
    ].join('\n'),
  en: ({ leaderName, reviewUrl, event }) =>
    [
      `Dear ${leaderName},`,
      ``,
      `you received this email because someone who refers to your church wishes to register for the event${namedEvent(event)}, and it is up to you to approve or not this registration at this link:`,
      reviewUrl,
      ``,
      `Thank you`,
    ].join('\n'),
  es: ({ leaderName, reviewUrl, event }) =>
    [
      `Estimado(a) ${leaderName},`,
      ``,
      `has recibido este correo porque alguien que hace referencia a tu iglesia desea inscribirse en el evento${namedEvent(event)}, y te corresponde aprobar o no dicha inscripción en este enlace:`,
      reviewUrl,
      ``,
      `Gracias`,
    ].join('\n'),
};

function buildLeaderEmailBody(args: { leaderName: string; reviewUrl: string; locale: LeaderEmailLocale; event: string }) {
  return leaderEmailByLocale[args.locale]({ leaderName: args.leaderName, reviewUrl: args.reviewUrl, event: args.event });
}

// Applicant-facing email when the reference church answers, at first or after an interview.
// 'interview' covers both approved-interview and approved-psychologist.
type ApplicantOutcome = 'approved' | 'interview' | 'rejected';

function leaderDecisionToApplicantOutcome(decision: string): ApplicantOutcome | null {
  if (decision === 'approved') return 'approved';
  if (decision === 'approved-interview' || decision === 'approved-psychologist') return 'interview';
  if (decision === 'rejected') return 'rejected';
  return null;
}

// Subjects take the event's name at sending (subjectWithEvent).
const applicantOutcomeEmail: Record<LeaderEmailLocale, Record<ApplicantOutcome, { subject: string; body: string }>> = {
  it: {
    approved: { subject: 'Iscrizione approvata', body: 'La tua iscrizione è stata approvata.' },
    interview: {
      subject: 'Iscrizione in sospeso',
      body: 'La tua iscrizione è in sospeso perché prima devi fare il colloquio conoscitivo preliminare. Entra in contatto col centro di riferimento per fare il colloquio.',
    },
    rejected: {
      subject: 'Iscrizione rifiutata',
      body: 'La tua iscrizione è stata rifiutata; per maggiori chiarimenti cerca il tuo centro di riferimento.',
    },
  },
  pt: {
    approved: { subject: 'Inscrição aprovada', body: 'A sua inscrição foi aprovada.' },
    interview: {
      subject: 'Inscrição em suspenso',
      body: 'A sua inscrição está em suspenso porque primeiro você precisa fazer a entrevista de conhecimento preliminar. Entre em contato com o centro de referência para fazer a entrevista.',
    },
    rejected: {
      subject: 'Inscrição rejeitada',
      body: 'A sua inscrição foi rejeitada; para mais esclarecimentos procure o seu centro de referência.',
    },
  },
  en: {
    approved: { subject: 'Registration approved', body: 'Your registration has been approved.' },
    interview: {
      subject: 'Registration on hold',
      body: 'Your registration is on hold because you first need to have the preliminary introductory interview. Get in touch with your reference center to arrange the interview.',
    },
    rejected: {
      subject: 'Registration rejected',
      body: 'Your registration has been rejected; for further clarification please contact your reference center.',
    },
  },
  es: {
    approved: { subject: 'Inscripción aprobada', body: 'Tu inscripción ha sido aprobada.' },
    interview: {
      subject: 'Inscripción en suspenso',
      body: 'Tu inscripción está en suspenso porque primero debes hacer la entrevista de conocimiento preliminar. Ponte en contacto con tu centro de referencia para hacer la entrevista.',
    },
    rejected: {
      subject: 'Inscripción rechazada',
      body: 'Tu inscripción ha sido rechazada; para más aclaraciones busca tu centro de referencia.',
    },
  },
};

/** Introduces, at the end of the interview email, what the leader wrote about it. */
const interviewNoteIntro: Record<LeaderEmailLocale, string> = {
  it: 'Indicazioni del dirigente per il colloquio:',
  pt: 'Indicações do dirigente para a entrevista:',
  en: 'Instructions from the leader for the interview:',
  es: 'Indicaciones del dirigente para la entrevista:',
};

// Email to the administration mailbox (payment verification), sent after the reference
// church approves. It carries the token-gated link to verify the payment and approve it.
function buildPaymentAdminEmail(args: { name: string; reviewUrl: string }) {
  return [
    `Iscrizione approvata dal dirigente per: ${args.name}.`,
    ``,
    `Ti inviamo il link per verificare che il pagamento sia in ordine e approvarlo:`,
    args.reviewUrl,
    ``,
    `Registration approved by the reference church for: ${args.name}.`,
    `Use the link above to verify the payment and approve it.`,
  ].join('\n');
}

// Final confirmation to the applicant once BOTH the reference church and the
// administration have approved. The subject takes the event's name at sending.
const finalApprovalEmail: Record<LeaderEmailLocale, { subject: string; body: string }> = {
  it: {
    subject: 'Iscrizione confermata',
    body: 'La tua iscrizione è stata approvata sia dal dirigente sia dall\'amministrazione ed è ora confermata. Puoi vederne lo stato nel portale.',
  },
  pt: {
    subject: 'Inscrição confirmada',
    body: 'A sua inscrição foi aprovada tanto pelo dirigente quanto pela administração e está agora confirmada. Você pode ver o status no portal.',
  },
  en: {
    subject: 'Registration confirmed',
    body: 'Your registration has been approved by both the reference church and the administration and is now confirmed. You can see its status in the portal.',
  },
  es: {
    subject: 'Inscripción confirmada',
    body: 'Tu inscripción ha sido aprobada tanto por el dirigente como por la administración y ahora está confirmada. Puedes ver el estado en el portal.',
  },
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Spends one send from a named allowance, or reports that it is used up.
 *
 * The relay caps the whole domain at 120 messages an hour, so an unbounded
 * send path is not just spam — it locks every other portal email out for the
 * rest of the hour. Counters live in a collection no client rule grants access
 * to; only the admin SDK touches them.
 */
async function consumeMailAllowance(key: string, maxInWindow: number, windowMs: number): Promise<boolean> {
  const db = getFirestore();
  const ref = db.collection('mailThrottle').doc(key.replace(/\//g, '_'));

  try {
    return await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(ref);
      const data = snapshot.data();
      const state: ThrottleState | null =
        data && typeof data.windowStart === 'number' && typeof data.count === 'number'
          ? { windowStart: data.windowStart, count: data.count }
          : null;

      const decision = evaluateThrottle({ now: Date.now(), windowMs, maxInWindow, state });
      transaction.set(ref, {
        ...decision.next,
        updatedAt: FieldValue.serverTimestamp()
      });
      return decision.allowed;
    });
  } catch (error) {
    // Let delivery proceed when allowance bookkeeping fails. Both providers enforce limits.
    console.error(`Mail allowance check failed for ${key}`, error);
    return true;
  }
}

/** Hands a message to the PHP relay on the same host as the local MTA. */
async function sendViaMailRelay(message: PortalMail) {
  const response = await fetch(MAIL_RELAY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Relay-Token': mailRelayToken.value(),
      // Node's default agent string reads as a bot to the hosting's protection.
      'User-Agent': 'SaoIrineuPortal/1.0 (+https://saoirineu.github.io)',
    },
    body: JSON.stringify({ to: message.to, subject: message.subject, text: message.text }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Mail relay responded ${response.status}: ${detail.slice(0, 300)}`);
  }
}

/** Hands a message to Mailjet's Send API; throws unless Mailjet accepts it. */
async function sendViaMailjet(message: PortalMail, customId?: string) {
  const apiKey = mailjetApiKey.value();
  const secretKey = mailjetSecretKey.value();
  if (!apiKey || !secretKey) throw new Error('Mailjet credentials are missing');

  const response = await fetch('https://api.mailjet.com/v3.1/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString('base64')}`,
    },
    body: JSON.stringify(buildMailjetPayload(message, customId)),
    redirect: 'error',
    // Leave time for the other route and a quick second attempt in the confirmation callable.
    signal: AbortSignal.timeout(5_000),
  });
  const body: unknown = await response.json().catch(error => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  assertMailjetSuccess(response.status, body);
}

const MAIL_ROUTES: Record<MailRoute, (message: PortalMail, customId?: string) => Promise<void>> = {
  mailjet: sendViaMailjet,
  relay: message => sendViaMailRelay(message),
};

/** Tries a group's two routes in order and returns the one that accepted the email. */
async function sendGroup(message: PortalMail, [first, second]: [MailRoute, MailRoute], customId?: string): Promise<MailRoute> {
  try {
    await MAIL_ROUTES[first](message, customId);
    return first;
  } catch (error) {
    const firstFailure = describeSendError(error);
    console.warn(`MAIL_${first.toUpperCase()}_FAILED ${firstFailure}; trying the ${second}`);
    try {
      await MAIL_ROUTES[second](message, customId);
    } catch (secondError) {
      throw new Error(`${first}: ${firstFailure}; ${second}: ${describeSendError(secondError)}`);
    }
    return second;
  }
}

/**
 * Sends one queued email. santodaime.it mailboxes get the relay first and everyone else
 * gets Mailjet first (see routeGroups); each group falls back to the other route. Reports
 * who got it by which route; when only some recipients got it, throws a
 * PartialDeliveryError so the queue retries the others alone.
 */
async function sendPortalMail(mail: { id?: string; to: string[]; subject: string; text: string }): Promise<Delivery[]> {
  const text = withDeliveryFooter(mail.text);
  const delivered: Delivery[] = [];
  const failures: string[] = [];
  for (const group of routeGroups(mail.to)) {
    try {
      const via = await sendGroup({ to: group.recipients, subject: mail.subject, text }, group.order, mail.id);
      console.log(`MAIL_SENT_VIA_${via.toUpperCase()}${mail.id ? ` ${mail.id}` : ''}`);
      delivered.push(...group.recipients.map(to => ({ to, via })));
    } catch (error) {
      failures.push(describeSendError(error));
    }
  }
  if (failures.length) {
    const reason = failures.join(' | ');
    if (delivered.length) throw new PartialDeliveryError(delivered, reason);
    throw new Error(reason);
  }
  return delivered;
}

const mailQueue = createMailQueue({
  db: getFirestore(),
  send: sendPortalMail,
  isEmailVerified: async uid => {
    try {
      return (await getAuth().getUser(uid)).emailVerified;
    } catch {
      return null; // the account no longer exists
    }
  },
});
const deliverOrQueue = mailQueue.deliverOrQueue;

/** Retries queued emails when neither route accepted them. Nothing due costs one small query. */
export const retryQueuedMail = onSchedule(
  { schedule: 'every 5 minutes', secrets: MAIL_SECRETS, timeoutSeconds: 300 },
  async () => {
    await mailQueue.retryDue();
  }
);

// Recipients of the admin "registration pending" notice: the always-on baseline
// plus the users and extra emails admins configure in settings/notifications
// (managed from the /admin/users panel).
async function loadNotificationRecipients() {
  const db = getFirestore();
  const emails = new Set<string>(BASELINE_NOTIFY);

  const settings = (await db.doc('settings/notifications').get()).data() ?? {};

  const extraEmails = Array.isArray(settings.extraEmails) ? settings.extraEmails : [];
  extraEmails.forEach((email: unknown) => {
    if (typeof email === 'string' && email.trim()) emails.add(email.trim());
  });

  const recipientUserIds = (Array.isArray(settings.recipientUserIds) ? settings.recipientUserIds : [])
    .filter((id: unknown): id is string => typeof id === 'string' && !!id.trim());
  const userDocs = await Promise.all(
    recipientUserIds.map((id: string) => db.collection('users').doc(id).get())
  );
  userDocs.forEach(doc => {
    const email = doc.data()?.email;
    if (typeof email === 'string' && email.trim()) emails.add(email.trim());
  });

  return Array.from(emails);
}

// The portal's name, the same in every language, and its Italian description; the frontend
// keeps both in frontend/src/lib/portalName.ts.
const PORTAL_NAME = 'Portal Integração ICEFLU';
const PORTAL_DESCRIPTION_IT = 'Portale di integrazione delle chiese del Santo Daime in Europa';

function buildVerificationEmailText(link: string): string {
  return [
    PORTAL_NAME,
    PORTAL_DESCRIPTION_IT,
    '',
    '────────────────────────────────',
    `Benvenuto/a nel ${PORTAL_NAME}!`,
    '',
    'Clicca sul link qui sotto per confermare il tuo indirizzo email e attivare il tuo account:',
    link,
    '',
    'Se non hai creato questo account, puoi ignorare questa email.',
    '',
    '────────────────────────────────',
    `Bem-vindo/a ao ${PORTAL_NAME}!`,
    '',
    'Clique no link abaixo para confirmar o seu endereço de e-mail e activar a sua conta:',
    link,
    '',
    'Se não criou esta conta, pode ignorar este e-mail.',
    '',
    '────────────────────────────────',
    `¡Bienvenido/a al ${PORTAL_NAME}!`,
    '',
    'Haz clic en el enlace a continuación para confirmar tu dirección de correo electrónico y activar tu cuenta:',
    link,
    '',
    'Si no creaste esta cuenta, puedes ignorar este correo.',
    '',
    '────────────────────────────────',
    `Welcome to ${PORTAL_NAME}!`,
    '',
    'Click the link below to confirm your email address and activate your account:',
    link,
    '',
    'If you did not create this account, you can ignore this email.',
  ].join('\n');
}

function profileDisplayName(data: FirebaseFirestore.DocumentData): string {
  const composed = `${data.firstName ?? ''} ${data.surname ?? ''}`.trim();
  const name = data.fullName ?? data.displayName ?? composed;
  return typeof name === 'string' ? name.trim() : '';
}

// Italian first: ICEFLU Italia is an Italian association and most members read
// it, so it should be the block they see without scrolling. Then pt, es, en,
// the same order every multilingual email in this file uses.
function buildUserApprovedEmailText(name: string, portalUrl: string): string {
  const hi = name ? ` ${name}` : '';
  return [
    PORTAL_NAME,
    PORTAL_DESCRIPTION_IT,
    '',
    '────────────────────────────────',
    `Ciao${hi},`,
    '',
    'La tua iscrizione a ICEFLU è stata approvata. Il tuo profilo socio è ora attivo. Grazie!',
    '',
    `Accedi al ${PORTAL_NAME}:`,
    portalUrl,
    '',
    '────────────────────────────────',
    `Olá${hi},`,
    '',
    'A sua inscrição no ICEFLU foi aprovada. O seu perfil de associado está agora activo. Obrigado!',
    '',
    `Aceda ao ${PORTAL_NAME}:`,
    portalUrl,
    '',
    '────────────────────────────────',
    `Hola${hi},`,
    '',
    'Su inscripción en ICEFLU ha sido aprobada. Su perfil de socio ya está activo. ¡Gracias!',
    '',
    `Acceda al ${PORTAL_NAME}:`,
    portalUrl,
    '',
    '────────────────────────────────',
    `Hello${hi},`,
    '',
    'Your ICEFLU membership has been approved. Your member profile is now active. Thank you!',
    '',
    `Sign in to ${PORTAL_NAME}:`,
    portalUrl,
  ].join('\n');
}

function buildUserNeedsInfoEmailText(name: string, note: string, profileUrl: string): string {
  const hi = name ? ` ${name}` : '';
  const noteBlock = (label: string) => (note ? ['', `${label}: ${note}`] : []);
  return [
    PORTAL_NAME,
    PORTAL_DESCRIPTION_IT,
    '',
    '────────────────────────────────',
    `Ciao${hi},`,
    '',
    "La tua iscrizione a ICEFLU necessita di revisione prima di poter essere approvata. Aggiorna il tuo profilo e invialo di nuovo per l'approvazione:",
    profileUrl,
    ...noteBlock("Nota dell'amministrazione"),
    '',
    '────────────────────────────────',
    `Olá${hi},`,
    '',
    'A sua inscrição no ICEFLU precisa de revisão antes de poder ser aprovada. Por favor, actualize o seu perfil e envie-o novamente para aprovação:',
    profileUrl,
    ...noteBlock('Nota da administração'),
    '',
    '────────────────────────────────',
    `Hola${hi},`,
    '',
    'Su inscripción en ICEFLU necesita revisión antes de poder ser aprobada. Actualice su perfil y vuelva a enviarlo para aprobación:',
    profileUrl,
    ...noteBlock('Nota de la administración'),
    '',
    '────────────────────────────────',
    `Hello${hi},`,
    '',
    'Your ICEFLU membership needs revision before it can be approved. Please update your profile and submit it again for approval:',
    profileUrl,
    ...noteBlock('Note from the administration'),
  ].join('\n');
}

// Emails the user when an admin decides on their ICEFLU profile: an approval
// confirmation, or a revision request (with the admin's note) for needs-info.
export const onUserApprovalDecision = onDocumentWritten(
  {
    document: 'users/{uid}',
    secrets: MAIL_SECRETS,
  },
  async event => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after) return;

    const afterStatus = after.approvalStatus;
    if (afterStatus === before?.approvalStatus) return;
    if (afterStatus !== 'approved' && afterStatus !== 'needs-info') return;

    const email = typeof after.email === 'string' ? after.email.trim() : '';
    if (!email) return;

    const name = profileDisplayName(after);
    const portalUrl = appBaseUrl.value().replace(/\/$/, '');

    // Sent late, a decision email must still match the profile: an admin may have
    // changed their mind while the relay was refusing mail.
    const guard: MailGuard = { type: 'docField', path: `users/${event.params.uid}`, field: 'approvalStatus', oneOf: [afterStatus] };

    if (afterStatus === 'approved') {
      await deliverOrQueue(
        {
          to: email,
          subject: `Your ICEFLU membership has been approved — ${PORTAL_NAME}`,
          text: buildUserApprovedEmailText(name, portalUrl),
        },
        { kind: 'user-approved', id: `user-decision-${event.id}`, guard, retryAtOnce: true }
      );
      return;
    }

    const note = typeof after.adminNote === 'string' ? after.adminNote.trim() : '';
    const profileUrl = `${portalUrl}/profile`;
    await deliverOrQueue(
      {
        to: email,
        subject: `Your ICEFLU membership needs revision — ${PORTAL_NAME}`,
        text: buildUserNeedsInfoEmailText(name, note, profileUrl),
      },
      { kind: 'user-needs-info', id: `user-decision-${event.id}`, guard, retryAtOnce: true }
    );
  }
);

// When BOTH the reference church (leaderApproval) and the administration
// (paymentApproval) have approved, mark the registration approved and email the
// applicant the final confirmation. Idempotent: once status flips to 'approved'
// the guard stops it from re-firing.
export const onRegistrationBothApproved = onDocumentWritten(
  {
    document: 'events/{eventId}/registrations/{id}',
    secrets: MAIL_SECRETS,
  },
  async event => {
    const after = event.data?.after.data();
    if (!after) return;

    const bothApproved = after.leaderApproval === 'approved' && after.paymentApproval === 'approved';
    if (!bothApproved || after.status === 'approved') return;

    await event.data!.after.ref.update({ status: 'approved' });

    const email = typeof after.email === 'string' ? after.email.trim() : '';
    if (!email) return;

    const locale = normalizeLeaderEmailLocale(after.locale);
    const message = finalApprovalEmail[locale];
    const name = eventName(await registrationEvent(event.data!.after.ref), locale);
    try {
      await deliverOrQueue(
        { to: email, subject: subjectWithEvent(message.subject, name), text: message.body },
        {
          kind: 'registration-approved',
          id: `registration-approved-${event.id}`,
          retryAtOnce: true,
          guard: { type: 'docField', path: `events/${event.params.eventId}/registrations/${event.params.id}`, field: 'status', oneOf: ['approved'] },
        }
      );
    } catch (error) {
      console.error('Failed to queue final approval email', error);
    }
  }
);

export const onUserApprovalPending = onDocumentWritten(
  {
    document: 'users/{uid}',
    secrets: MAIL_SECRETS,
  },
  async event => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after) return;
    if (after.approvalStatus !== 'pending' || before?.approvalStatus === 'pending') return;

    const base = appBaseUrl.value().replace(/\/$/, '');
    // The registration queue, not /admin/users: it opens on the applications
    // waiting for a decision, which is exactly what this notice is about.
    const reviewUrl = `${base}/admin/registrations`;

    // approvalStatus is self-writable between needs-profile and pending, so
    // toggling it is a send primitive. Resubmission is legitimate; a loop is not.
    if (!(await consumeMailAllowance(`approval:${event.params.uid}`, 5, DAY_MS))) {
      console.warn(`Approval notice suppressed for ${event.params.uid}: daily allowance spent`);
      return;
    }

    const recipients = await loadNotificationRecipients();

    await deliverOrQueue(
      {
        to: recipients,
        subject: `ICEFLU portal user approval — ${after.email ?? event.params.uid}`,
        text: buildUserApprovalEmailBody({ uid: event.params.uid, before, after, reviewUrl }),
      },
      {
        kind: 'approval-pending',
        id: `approval-pending-${event.id}`,
        retryAtOnce: true,
        // Pointless once someone has already reviewed the submission.
        guard: { type: 'docField', path: `users/${event.params.uid}`, field: 'approvalStatus', oneOf: ['pending'] },
      }
    );
  }
);

/**
 * Keeps events/{eventId}/capacity in step with the registrations that exist.
 *
 * Capacity used to be incremented by the browser inside the registration
 * transaction, which forced the rules to let clients write the counters — and a
 * rule cannot verify a count, so any member could mark the event full or wipe the
 * reservations. The admin SDK bypasses rules, so the counters can now be written
 * here and nowhere else.
 *
 * Recomputed from scratch rather than adjusted by a delta: a recount cannot drift,
 * and it repairs whatever the old client-side path (or the exploit) left behind.
 */
export const onRegistrationCapacityChange = onDocumentWritten(
  { document: 'events/{eventId}/registrations/{id}' },
  async event => {
    const { eventId } = event.params;
    const db = getFirestore();

    const before = event.data?.before.data();
    const after = event.data?.after.data();
    // Nothing that affects a count changed, so skip the read.
    if (
      before &&
      after &&
      before.status === after.status &&
      before.capacityBucket === after.capacityBucket &&
      holdsPlace(before) === holdsPlace(after)
    ) {
      return;
    }

    const eventSnapshot = await db.doc(`events/${eventId}`).get();
    if (!eventSnapshot.exists) return;

    const buckets = eventCapacityBuckets(eventSnapshot.data());
    if (!buckets.length) return;

    const registrations = await db.collection(`events/${eventId}/registrations`).get();
    const rows = computeCapacityRows(buckets, registrations.docs.map(doc => doc.data()));

    const batch = db.batch();
    for (const row of rows) {
      batch.set(db.doc(`events/${eventId}/capacity/${row.id}`), {
        capacity: row.capacity,
        reserved: row.reserved,
        available: row.available,
        updatedAt: FieldValue.serverTimestamp()
      });
    }
    await batch.commit();
  }
);

/**
 * Books the Daime a recorded work used as exit movements in the Sacrament ledger, one per
 * batch (a work can use up to two since 2026-12-11).
 *
 * Church managers may record works but not write sacramentTransactions, which stay
 * custodian-only; the rules check at write time that each batch belongs to a stock
 * linked to the work's church. The movements live at deterministic ids, so edits
 * and retries rewrite them rather than booking the Daime twice, and deleting the
 * work (or removing a batch) removes its movement.
 */
export const onWorkSacramentChange = onDocumentWritten(
  { document: 'trabalhos/{workId}' },
  async event => {
    const { workId } = event.params;
    const { write, remove } = workExitChanges(
      workExitTransactions(workId, event.data?.before.data()),
      workExitTransactions(workId, event.data?.after.data())
    );
    if (write.length === 0 && remove.length === 0) return;

    const db = getFirestore();
    await db.runTransaction(async transaction => {
      const refs = write.map(([id]) => db.doc(`sacramentTransactions/${id}`));
      const existing = await Promise.all(refs.map(ref => transaction.get(ref)));
      const now = FieldValue.serverTimestamp();
      write.forEach(([, movement], index) => {
        // A rewrite keeps the movement's createdAt.
        if (existing[index].exists) transaction.set(refs[index], { ...movement, updatedAt: now }, { merge: true });
        else transaction.set(refs[index], { ...movement, createdAt: now, updatedAt: now });
      });
      for (const id of remove) transaction.delete(db.doc(`sacramentTransactions/${id}`));
    });
  }
);

/**
 * Emails the receiving church's leader when the custodians transfer Daime from a European
 * stock to a local one (2026-12-11): date, both stocks, type of Sacrament, quantity and the
 * new batch's reference. Fires on the transfer's entry, which the page writes together with
 * the new batch, so the batch exists by then. The leader is the one on the church's record
 * (leaderEmail) of the church charged for the transport, or of the stock's only church.
 * Later corrections of the transfer send nothing; undoing it before the email goes out
 * cancels it.
 */
export const onSacramentTransferEntry = onDocumentCreated(
  {
    document: 'sacramentTransactions/{transactionId}',
    secrets: MAIL_SECRETS,
  },
  async event => {
    const { transactionId } = event.params;
    const entry = event.data?.data();
    const exitId = typeof entry?.transferExitId === 'string' ? entry.transferExitId : '';
    if (!entry || !exitId) return;

    const db = getFirestore();
    const read = async (path: string) => (await db.doc(path).get()).data();
    const sourceStockId = typeof entry.sourceStockId === 'string' ? entry.sourceStockId : '';
    const [exit, sourceStock, destinationStock, batch] = await Promise.all([
      read(`sacramentTransactions/${exitId}`),
      sourceStockId ? read(`sacramentStocks/${sourceStockId}`) : Promise.resolve(undefined),
      read(`sacramentStocks/${entry.stockId}`),
      read(`sacramentItems/${entry.itemId}`),
    ]);

    const plan = planTransferConfirmation({ entry, exit, sourceStock, destinationStock });
    if (!plan.send) {
      if (plan.reason === 'no-church') console.warn(`MAIL_TRANSFER_NO_CHURCH ${transactionId}`);
      // Logged so a transfer that sent nothing can be told apart from one that sent its email.
      else console.log(`MAIL_TRANSFER_SKIPPED ${transactionId} ${plan.reason}`);
      return;
    }

    const church = await read(`churches/${plan.churchId}`);
    // The leader's email, or else the church's own (requester's note, 2026-12-14).
    const recipient = transferRecipient(church);
    if (!recipient) {
      console.warn(`MAIL_TRANSFER_NO_LEADER_EMAIL ${transactionId} church ${plan.churchId} (no church email either)`);
      return;
    }
    if (recipient.to === 'church') console.log(`MAIL_TRANSFER_TO_CHURCH_EMAIL ${transactionId} church ${plan.churchId}`);

    const churchName = typeof church?.name === 'string' ? church.name : plan.churchId;
    const refund = exit?.reimbursement as { churchId?: unknown; amount?: unknown } | undefined;
    const mail = buildTransferConfirmationMail({
      portalName: PORTAL_NAME,
      portalDescription: PORTAL_DESCRIPTION_IT,
      sacramentUrl: `${appBaseUrl.value().replace(/\/$/, '')}/sacrament`,
      leaderName: typeof church?.leaderName === 'string' ? church.leaderName.trim() : '',
      churchName,
      date: typeof entry.date === 'string' ? entry.date : '',
      sourceStockName: typeof sourceStock?.name === 'string' ? sourceStock.name : String(entry.sourceStockName ?? ''),
      destinationStockName: typeof destinationStock?.name === 'string' ? destinationStock.name : '',
      batchId: String(entry.itemId ?? ''),
      batch,
      quantity: typeof entry.quantity === 'number' ? entry.quantity : 0,
      unit: batch?.form === 'gel' ? 'kg' : 'L',
      refund: refund?.churchId === plan.churchId && typeof refund.amount === 'number'
        ? { amount: refund.amount, churchName }
        : undefined,
    });

    // Undoing the transfer deletes this entry, which cancels an email still waiting to go out.
    const guard: MailGuard = { type: 'docField', path: `sacramentTransactions/${transactionId}`, field: 'transferExitId', oneOf: [exitId] };
    await deliverOrQueue(
      { to: recipient.email, subject: mail.subject, text: mail.text },
      { kind: 'transfer-confirmation', id: `transfer-${event.id}`, guard, retryAtOnce: true }
    );
  }
);

// A church manager sent a donation to the treasurer ("Invia al tesoriere per approvazione",
// requester's note of 2026-12-17): ask ICEFLU Italia's administration to approve it.
export const onDonationSentToTreasurer = onDocumentUpdated(
  {
    document: 'icefluDonations/{donationId}',
    secrets: MAIL_SECRETS,
  },
  async event => {
    const { donationId } = event.params;
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    const plan = planTreasurerRequest(before, after);
    if (!plan.send || !after) return;

    const db = getFirestore();
    const [church, sender] = await Promise.all([
      typeof after.churchId === 'string' && after.churchId ? db.doc(`churches/${after.churchId}`).get() : Promise.resolve(null),
      db.doc(`users/${plan.sentBy}`).get(),
    ]);
    const churchData = church?.data();
    const senderData = sender.data();
    const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
    const senderName = [text(senderData?.firstName), text(senderData?.surname)].filter(Boolean).join(' ')
      || text(senderData?.fullName)
      || text(senderData?.displayName);

    const mail = buildTreasurerRequestMail({
      portalName: PORTAL_NAME,
      portalDescription: PORTAL_DESCRIPTION_IT,
      donationsUrl: `${appBaseUrl.value().replace(/\/$/, '')}/donations`,
      donation: after,
      churchName: text(churchData?.name) || text(after.churchName) || String(after.churchId ?? ''),
      sender: { name: senderName, email: text(senderData?.email) },
    });

    console.log(`MAIL_TREASURER_REQUEST ${donationId} sent by ${plan.sentBy}`);
    // Lifting the lock before the email leaves cancels it.
    const guard: MailGuard = { type: 'docField', path: `icefluDonations/${donationId}`, field: 'finalizedBy', oneOf: [plan.sentBy] };
    await deliverOrQueue(
      { to: TREASURER_EMAIL, subject: mail.subject, text: mail.text },
      { kind: 'treasurer-approval', id: `treasurer-${event.id}`, guard, retryAtOnce: true }
    );
  }
);

/** Whether the person registered gave an address of their own as the leader's. */
async function namesThemselvesAsLeader(data: FirebaseFirestore.DocumentData): Promise<boolean> {
  const accountEmail = typeof data.userId === 'string' && data.userId
    ? (await getFirestore().doc(`users/${data.userId}`).get()).data()?.email
    : undefined;
  return isSelfNominatedLeader({ leaderEmail: data.centerLeaderEmail, applicantEmails: [data.email, accountEmail] });
}

/**
 * Marks a registration for the event admins as naming its own applicant as the leader, or
 * lifts the mark. Skipped when the address has changed again since `data` was read: the
 * triggers can run out of order, and that later change has its own.
 */
async function markSelfNomination(
  ref: FirebaseFirestore.DocumentReference,
  data: FirebaseFirestore.DocumentData,
  selfNominated: boolean
) {
  await getFirestore().runTransaction(async transaction => {
    const current = (await transaction.get(ref)).data();
    if (!current || !sameLeader(current, data)) return;
    transaction.update(ref, selfNominated
      ? { leaderReviewBlocked: 'self-nominated', leaderReviewBlockedAt: FieldValue.serverTimestamp() }
      : { leaderReviewBlocked: FieldValue.delete(), leaderReviewBlockedAt: FieldValue.delete() });
  });
}

/** Emails the leader a registration names an eventId-scoped, tokenized review link. */
async function mailLeaderReviewLink(args: {
  ref: FirebaseFirestore.DocumentReference;
  data: FirebaseFirestore.DocumentData;
  eventId: string;
  mail: { id: string; replace?: boolean };
}): Promise<QueueOutcome> {
  const { ref, data, eventId } = args;
  const leaderEmail = String(data.centerLeaderEmail).trim();
  const leaderName = typeof data.centerLeader === 'string' ? data.centerLeader.trim() : '';
  const token = signLeaderToken(ref.id, leaderEmail, leaderTokenSecret.value(), eventId);
  const reviewUrl = buildLeaderReviewUrl(ref.id, token, eventId);
  const locale = normalizeLeaderEmailLocale(data.locale);

  return deliverOrQueue(
    {
      to: leaderEmail,
      subject: `Registration approval request — ${registrantName(data)}`,
      text: buildLeaderEmailBody({ leaderName: leaderName || 'leader', reviewUrl, locale, event: eventName(await registrationEvent(ref), locale) }),
    },
    {
      kind: 'leader-review',
      ...args.mail,
      retryAtOnce: true,
      // Stop once the leader has answered, or the link is out of date.
      guard: leaderReviewGuard(ref.path, data),
    }
  );
}

/**
 * Asks the leader a registration names to review it: when it arrives, and when the leader's
 * address is corrected. `triggerId` keeps a redelivered event from mailing anyone twice.
 */
async function requestLeaderReview(args: {
  ref: FirebaseFirestore.DocumentReference;
  data: FirebaseFirestore.DocumentData;
  eventId: string;
  triggerId: string;
}) {
  const { ref, data, eventId, triggerId } = args;
  if (!normalizeLeaderAddress(data.centerLeaderEmail)) return;

  // The applicant types centerLeaderEmail, so it can point at their own inbox.
  // Flag it for the event admins and send nothing: a self-addressed approval
  // link would make leaderApproval meaningless.
  const selfNominated = await namesThemselvesAsLeader(data);
  if (selfNominated !== (data.leaderReviewBlocked === 'self-nominated')) {
    await markSelfNomination(ref, data, selfNominated);
  }

  // They may also delete and recreate the registration, or change the address, as often
  // as they like, so cap how often one person can make the portal mail anyone about one event.
  const userId = typeof data.userId === 'string' ? data.userId : 'unknown';
  if (!(await consumeMailAllowance(`leader:${eventId}:${userId}`, 5, DAY_MS))) {
    console.warn(`Leader notice suppressed for ${userId} on ${eventId}: daily allowance spent`);
    return;
  }

  if (!selfNominated) {
    await mailLeaderReviewLink({ ref, data, eventId, mail: { id: `leader-review-${triggerId}` } });
    return;
  }

  // Tell a human, rather than leaving the registration silently unreviewed.
  // Whoever handles it decides whether this is fraud or someone who is
  // genuinely their own centre's leader.
  console.warn(`Self-nominated reference leader on ${eventId}/${ref.id}; no review link sent`);
  const name = registrantName(data);
  const registrationsUrl = `${appBaseUrl.value().replace(/\/$/, '')}/admin/events/${encodeURIComponent(eventId)}/registrations`;
  try {
    await deliverOrQueue(
      {
        to: await loadNotificationRecipients(),
        subject: `Registration needs a reference church — ${name}`,
        text: [
          `${name} registered for ${eventId} giving their own address as the reference church leader (${String(data.centerLeaderEmail).trim()}).`,
          ``,
          `No approval link was sent, because it would have gone to the applicant.`,
          `Please ask them for the leader's address. When they correct it in their registration, the link goes to the leader by itself.`,
          `If they do lead their own church, an event administrator can send them the link from this page:`,
          registrationsUrl,
          ``,
          `Registration: ${ref.id}`,
        ].join('\n'),
      },
      {
        kind: 'leader-self-nominated',
        id: `leader-self-nominated-${triggerId}`,
        retryAtOnce: true,
        guard: { type: 'docField', path: ref.path, field: 'leaderReviewBlocked', oneOf: ['self-nominated'] },
      }
    );
  } catch (error) {
    console.error('Failed to queue the self-nomination notice', error);
  }
}

// Leader-review notification for events/{eventId}/registrations (Part 2, §7.5).
export const onEventRegistration = onDocumentCreated(
  {
    document: 'events/{eventId}/registrations/{id}',
    secrets: [...MAIL_SECRETS, leaderTokenSecret],
  },
  async event => {
    const data = event.data?.data();
    if (!data) return;
    await requestLeaderReview({ ref: event.data!.ref, data, eventId: event.params.eventId, triggerId: event.id });
  }
);

/**
 * Sends the review link to the new address when the leader's is corrected before anyone has
 * answered: the link already sent was signed for the old address, and no longer works.
 */
export const onRegistrationLeaderChange = onDocumentUpdated(
  {
    document: 'events/{eventId}/registrations/{id}',
    secrets: [...MAIL_SECRETS, leaderTokenSecret],
  },
  async event => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after || !leaderChangedBeforeAnswer(before, after)) return;
    await requestLeaderReview({ ref: event.data!.after.ref, data: after, eventId: event.params.eventId, triggerId: event.id });
  }
);

function sanitizeInterview(value: unknown) {
  const interview = (value ?? null) as { required?: unknown; status?: unknown; resolvedAt?: unknown } | null;
  if (!interview || !interview.required || interview.required === 'none') {
    return null;
  }

  return {
    required: (interview.required === 'psychologist' ? 'psychologist' : 'standard') as 'standard' | 'psychologist',
    status: (interview.status === 'approved' || interview.status === 'rejected' ? interview.status : 'awaiting') as
      | 'awaiting'
      | 'approved'
      | 'rejected',
    resolvedAt: interview.resolvedAt instanceof Timestamp ? interview.resolvedAt.toMillis() : null
  };
}

/** The contribution as the review pages show it; `meals` only where the registration has it (room types). */
function reviewContribution(data: FirebaseFirestore.DocumentData) {
  const contribution = data.contribution ?? {};
  return {
    nights: contribution.nights ?? 0,
    lodging: contribution.lodging ?? 0,
    ...(typeof contribution.meals === 'number' ? { meals: contribution.meals } : {}),
    spiritualWorks: contribution.spiritualWorks ?? 0,
    extras: contribution.extras ?? 0,
    total: contribution.total ?? 0
  };
}

function registrantName(data: FirebaseFirestore.DocumentData): string {
  return `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim();
}

/** The event a registration belongs to, for its name and its works' names. */
async function registrationEvent(ref: FirebaseFirestore.DocumentReference) {
  const eventRef = ref.parent.parent;
  return eventRef ? (await eventRef.get()).data() : undefined;
}

function sanitizeRegistrationForLeader(id: string, data: FirebaseFirestore.DocumentData, event: FirebaseFirestore.DocumentData | undefined) {
  const comments = Array.isArray(data.leaderComments) ? (data.leaderComments as LeaderComment[]) : [];

  return {
    id,
    firstName: data.firstName ?? '',
    lastName: data.lastName ?? '',
    country: data.country ?? '',
    church: data.church ?? '',
    centerLeader: data.centerLeader ?? '',
    isInitiated: !!data.isInitiated,
    isIcefluMember: !!data.isIcefluMember,
    isNovice: !!data.isNovice,
    attendanceMode: data.attendanceMode ?? null,
    checkIn: data.checkIn ?? null,
    checkOut: data.checkOut ?? null,
    selectedWorks: Array.isArray(data.selectedWorks) ? data.selectedWorks : [],
    selectedWorkLabels: selectedWorkLabels(event, data),
    eventTitle: eventTitles(event),
    capacityBucket: registrationRoom(event, data),
    membership: registrationMembership(data.membership),
    contribution: reviewContribution(data),
    leaderApproval: (data.leaderApproval ?? null) as LeaderDecision | null,
    leaderApprovalRespondedAt: data.leaderApprovalRespondedAt instanceof Timestamp
      ? data.leaderApprovalRespondedAt.toMillis()
      : null,
    interview: sanitizeInterview(data.interview),
    leaderComments: comments.map(comment => ({
      text: comment.text,
      at: comment.at instanceof Timestamp ? comment.at.toMillis() : null,
      forPerson: comment.forPerson === true
    }))
  };
}

async function loadRegistrationForLeader(args: { id: unknown; token: unknown; eventId?: unknown }) {
  if (typeof args.id !== 'string' || !args.id) {
    throw new HttpsError('invalid-argument', 'Registration id is required.');
  }

  if (typeof args.token !== 'string' || !args.token) {
    throw new HttpsError('invalid-argument', 'Token is required.');
  }

  if (typeof args.eventId !== 'string' || !args.eventId) {
    throw new HttpsError('invalid-argument', 'Event id is required.');
  }

  const eventId = args.eventId;
  const ref = getFirestore().collection('events').doc(eventId).collection('registrations').doc(args.id);
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    throw new HttpsError('not-found', 'Registration not found.');
  }

  const data = snapshot.data() ?? {};
  const leaderEmail = typeof data.centerLeaderEmail === 'string' ? data.centerLeaderEmail.trim() : '';
  if (!leaderEmail) {
    throw new HttpsError('failed-precondition', 'No leader email associated with this registration.');
  }

  assertTokenAccepted(
    verifyReviewToken({
      token: args.token,
      payload: leaderTokenPayload(args.id, leaderEmail, eventId),
      secret: leaderTokenSecret.value(),
      nowMs: Date.now()
    })
  );

  return { ref, data };
}

export const leaderView = onCall(
  { secrets: [leaderTokenSecret] },
  async request => {
    const { id, token, eventId } = (request.data ?? {}) as { id?: unknown; token?: unknown; eventId?: unknown };
    const { ref, data } = await loadRegistrationForLeader({ id, token, eventId });
    return sanitizeRegistrationForLeader(ref.id, data, await registrationEvent(ref));
  }
);

// ---- Payment (administration) review -----------------------------------------

async function loadRegistrationForPayment(args: { id: unknown; token: unknown; eventId?: unknown }) {
  if (typeof args.id !== 'string' || !args.id) {
    throw new HttpsError('invalid-argument', 'Registration id is required.');
  }
  if (typeof args.token !== 'string' || !args.token) {
    throw new HttpsError('invalid-argument', 'Token is required.');
  }
  if (typeof args.eventId !== 'string' || !args.eventId) {
    throw new HttpsError('invalid-argument', 'Event id is required.');
  }

  const eventId = args.eventId;
  const ref = getFirestore().collection('events').doc(eventId).collection('registrations').doc(args.id);
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    throw new HttpsError('not-found', 'Registration not found.');
  }
  assertTokenAccepted(
    verifyReviewToken({
      token: args.token,
      payload: paymentTokenPayload(args.id, eventId),
      secret: leaderTokenSecret.value(),
      nowMs: Date.now()
    })
  );

  return { ref, data: snapshot.data() ?? {} };
}

async function resolvePaymentProofUrl(path: unknown): Promise<string | null> {
  if (typeof path !== 'string' || !path) return null;
  try {
    const [url] = await getStorage()
      .bucket()
      .file(path)
      .getSignedUrl({ action: 'read', expires: Date.now() + 60 * 60 * 1000 });
    return url;
  } catch (error) {
    console.error('Failed to sign payment proof URL', error);
    return null;
  }
}

async function sanitizeRegistrationForPayment(id: string, data: FirebaseFirestore.DocumentData, event: FirebaseFirestore.DocumentData | undefined) {
  return {
    id,
    firstName: data.firstName ?? '',
    lastName: data.lastName ?? '',
    country: data.country ?? '',
    church: data.church ?? '',
    attendanceMode: data.attendanceMode ?? null,
    capacityBucket: registrationRoom(event, data),
    membership: registrationMembership(data.membership),
    contribution: reviewContribution(data),
    paymentProofName: data.paymentProofName ?? null,
    paymentProofUrl: await resolvePaymentProofUrl(data.paymentProofPath),
    leaderApproval: (data.leaderApproval ?? null) as LeaderDecision | null,
    paymentApproval: (data.paymentApproval === 'approved' || data.paymentApproval === 'rejected'
      ? data.paymentApproval
      : null) as 'approved' | 'rejected' | null,
    paymentApprovalRespondedAt: data.paymentApprovalRespondedAt instanceof Timestamp
      ? data.paymentApprovalRespondedAt.toMillis()
      : null,
    status: (data.status ?? 'pending') as string
  };
}

export const paymentView = onCall(
  { secrets: [leaderTokenSecret] },
  async request => {
    const { id, token, eventId } = (request.data ?? {}) as { id?: unknown; token?: unknown; eventId?: unknown };
    const { ref, data } = await loadRegistrationForPayment({ id, token, eventId });
    return sanitizeRegistrationForPayment(ref.id, data, await registrationEvent(ref));
  }
);

export const paymentRespond = onCall(
  { secrets: [leaderTokenSecret] },
  async request => {
    const payload = (request.data ?? {}) as { id?: unknown; token?: unknown; eventId?: unknown; decision?: unknown };
    const { ref } = await loadRegistrationForPayment({ id: payload.id, token: payload.token, eventId: payload.eventId });

    const decision = payload.decision;
    if (decision !== 'approved' && decision !== 'rejected') {
      throw new HttpsError('invalid-argument', 'decision must be "approved" or "rejected".');
    }

    await ref.update({
      paymentApproval: decision,
      paymentApprovalRespondedAt: FieldValue.serverTimestamp()
    });

    const refreshed = await ref.get();
    return sanitizeRegistrationForPayment(ref.id, refreshed.data() ?? {}, await registrationEvent(ref));
  }
);

async function approveUserConsentForRegistration(userId: unknown, registrationId: string, approvedBy: string) {
  if (typeof userId !== 'string' || !userId) {
    return;
  }

  const consentsRef = getFirestore().collection('users').doc(userId).collection('consents');
  const snapshot = await consentsRef.where('eventId', '==', registrationId).get();
  await Promise.all(
    snapshot.docs
      .filter(docSnap => docSnap.data().status !== 'approved')
      .map(docSnap =>
        docSnap.ref.update({
          status: 'approved',
          approvedAt: FieldValue.serverTimestamp(),
          approvedBy
        })
      )
  );
}

export const leaderRespond = onCall(
  { secrets: [leaderTokenSecret, ...MAIL_SECRETS] },
  async request => {
    const payload = (request.data ?? {}) as {
      id?: unknown;
      token?: unknown;
      eventId?: unknown;
      comment?: unknown;
      decision?: unknown;
      interviewOutcome?: unknown;
    };

    const { ref, data } = await loadRegistrationForLeader({ id: payload.id, token: payload.token, eventId: payload.eventId });
    const leaderEmail = typeof data.centerLeaderEmail === 'string' ? data.centerLeaderEmail.trim() : '';

    const comment = typeof payload.comment === 'string' ? payload.comment.trim().slice(0, 2000) : '';
    const currentInterview = (data.interview ?? {}) as { required?: unknown };

    const result = computeLeaderResponse({
      decision: typeof payload.decision === 'string' ? payload.decision : null,
      interviewOutcome: typeof payload.interviewOutcome === 'string' ? payload.interviewOutcome : null,
      currentInterviewRequired: typeof currentInterview.required === 'string' ? currentInterview.required : null,
      hasComment: !!comment
    });

    if (!result.ok) {
      if (result.error === 'invalid-decision') {
        throw new HttpsError('invalid-argument', `decision must be one of: ${LEADER_DECISIONS.join(', ')}.`);
      }
      if (result.error === 'invalid-outcome') {
        throw new HttpsError('invalid-argument', 'interviewOutcome must be "approved" or "rejected".');
      }
      if (result.error === 'no-interview-pending') {
        throw new HttpsError('failed-precondition', 'No interview is pending for this registration.');
      }
      throw new HttpsError('invalid-argument', 'Provide a comment, a decision, or an interview outcome.');
    }

    const { plan } = result;
    // Each answer emails the person, at an address nobody has verified, and may carry the leader's own words.
    if (plan.leaderApproval && !(await consumeMailAllowance(`leader-answer:${payload.eventId}:${data.userId}`, 10, DAY_MS))) {
      throw new HttpsError('resource-exhausted', 'This registration was answered too many times today.', { reason: 'rate-limited' });
    }

    const updates: Record<string, unknown> = {};
    if (comment) {
      const entry: LeaderComment = { text: comment, at: Timestamp.now(), ...(plan.commentForPerson ? { forPerson: true } : {}) };
      updates.leaderComments = FieldValue.arrayUnion(entry);
    }
    if (plan.leaderApproval) {
      updates.leaderApproval = plan.leaderApproval;
      updates.leaderApprovalRespondedAt = FieldValue.serverTimestamp();
    }
    if (plan.interview) {
      updates.interview = plan.interview.resolved
        ? {
            required: plan.interview.required,
            status: plan.interview.status,
            resolvedAt: FieldValue.serverTimestamp(),
            resolvedBy: leaderEmail
          }
        : plan.interview.status
          ? { required: plan.interview.required, status: plan.interview.status }
          : { required: plan.interview.required };
    }

    await ref.update(updates);

    // A terminal approval (direct, or post-interview) makes the signed consent valid (item A).
    if (plan.terminalApproval) {
      await approveUserConsentForRegistration(data.userId, ref.id, leaderEmail);
    }

    // Notify the applicant of the reference church's answer, before or after an interview.
    if (plan.leaderApproval) {
      const outcome = leaderDecisionToApplicantOutcome(plan.leaderApproval);
      const applicantEmail = typeof data.email === 'string' ? data.email.trim() : '';
      if (outcome && applicantEmail) {
        const locale = normalizeLeaderEmailLocale(data.locale);
        const message = applicantOutcomeEmail[locale][outcome];
        const subject = subjectWithEvent(message.subject, eventName(await registrationEvent(ref), locale));
        const text = plan.commentForPerson ? `${message.body}\n\n${interviewNoteIntro[locale]}\n\n${comment}` : message.body;
        try {
          await deliverOrQueue(
            { to: applicantEmail, subject, text },
            {
              kind: 'applicant-outcome',
              guard: { type: 'docField', path: ref.path, field: 'leaderApproval', oneOf: [plan.leaderApproval] },
            }
          );
        } catch (error) {
          console.error('Failed to queue applicant outcome email', error);
        }
      }
    }

    // Once the church approves, ask the administration to verify the payment.
    if (plan.leaderApproval === 'approved') {
      const applicantName = registrantName(data) || (payload.id as string);
      const paymentToken = signPaymentToken(ref.id, leaderTokenSecret.value(), payload.eventId as string);
      const paymentReviewUrl = buildPaymentReviewUrl(ref.id, paymentToken, payload.eventId as string);
      try {
        await deliverOrQueue(
          {
            to: PAYMENT_ADMIN_EMAIL,
            subject: `Payment verification — ${applicantName}`,
            text: buildPaymentAdminEmail({ name: applicantName, reviewUrl: paymentReviewUrl }),
          },
          {
            kind: 'payment-review',
            // Stop once the administration has verified the payment.
            guard: { type: 'docField', path: ref.path, field: 'paymentApproval', oneOf: [null] },
          }
        );
      } catch (error) {
        console.error('Failed to queue payment-admin email', error);
      }
    }

    const refreshed = await ref.get();
    return sanitizeRegistrationForLeader(ref.id, refreshed.data() ?? {}, await registrationEvent(ref));
  }
);

/**
 * An event admin sends the leader the review link again, from the registrations page: it
 * never arrived, it expired, or the leader's address changed after they asked for an
 * interview. `address` is the one the admin saw and vouches for. Refusals carry a `reason`,
 * which the page explains.
 */
export const resendLeaderReviewCallable = onCall(
  { secrets: [...MAIL_SECRETS, leaderTokenSecret] },
  async request => {
    await assertCallerIsEventAdmin(request.auth?.uid);

    const { id, eventId, address, confirmSelfNominated } = (request.data ?? {}) as {
      id?: unknown;
      eventId?: unknown;
      address?: unknown;
      confirmSelfNominated?: unknown;
    };
    if (typeof id !== 'string' || !id || typeof eventId !== 'string' || !eventId) {
      throw new HttpsError('invalid-argument', 'Registration id and event id are required.');
    }

    const ref = getFirestore().collection('events').doc(eventId).collection('registrations').doc(id);
    const data = (await ref.get()).data();
    if (!data) throw new HttpsError('not-found', 'Registration not found.', { reason: 'not-found' });
    if (!normalizeLeaderAddress(data.centerLeaderEmail)) {
      throw new HttpsError('failed-precondition', 'No leader email associated with this registration.', { reason: 'no-address' });
    }
    if (!awaitsLeader(data)) {
      throw new HttpsError('failed-precondition', 'This registration is not waiting for its leader.', { reason: 'answered' });
    }
    // The person may have changed it since the page was opened: nobody has checked the new one.
    if (normalizeLeaderAddress(address) !== normalizeLeaderAddress(data.centerLeaderEmail)) {
      throw new HttpsError('failed-precondition', 'The leader address has changed.', { reason: 'address-changed' });
    }
    // Only a person can tell a fraud from someone who does lead their own church.
    const selfNominated = await namesThemselvesAsLeader(data);
    if (selfNominated && confirmSelfNominated !== true) {
      throw new HttpsError('failed-precondition', 'The leader address belongs to the applicant.', { reason: 'self-nominated' });
    }
    if (!(await consumeMailAllowance(`leader-resend:${eventId}:${id}`, 5, DAY_MS))) {
      throw new HttpsError('resource-exhausted', 'This link was sent too many times today.', { reason: 'rate-limited' });
    }

    // One queued resend per registration: pressing again replaces a link still waiting to go out.
    const outcome = await mailLeaderReviewLink({ ref, data, eventId, mail: { id: `leader-resend-${id}`, replace: true } });
    if (outcome === 'cancelled') {
      throw new HttpsError('failed-precondition', 'This registration changed while the link was being sent.', { reason: 'answered' });
    }
    if (data.leaderReviewBlocked === 'self-nominated') await markSelfNomination(ref, data, false);

    const status: 'sent' | 'queued' = outcome === 'sent' ? 'sent' : 'queued';
    console.log(`Leader review link for ${eventId}/${id} sent again by ${request.auth?.uid}${selfNominated ? ', to the applicant' : ''}: ${status}`);
    return { status, email: String(data.centerLeaderEmail).trim() };
  }
);

// Sends a multilingual email verification to the currently signed-in user.
// Called from the frontend instead of Firebase's built-in sendEmailVerification so the
// email body is in all four app languages (it, pt, es, en).
/** The caller's roles, read from the same fields the Firestore rules look at. */
async function callerSystemRoles(uid: string | undefined): Promise<string[]> {
  if (!uid) throw new HttpsError('unauthenticated', 'Must be signed in.');

  const caller = (await getFirestore().doc(`users/${uid}`).get()).data() ?? {};
  const roles = Array.isArray(caller.systemRoles) ? caller.systemRoles.filter(role => typeof role === 'string') : [];
  if (typeof caller.systemRole === 'string') roles.push(caller.systemRole);
  return roles;
}

async function assertCallerIsSuperadmin(uid: string | undefined) {
  const roles = await callerSystemRoles(uid);
  if (!roles.includes('superadmin')) {
    throw new HttpsError('permission-denied', 'Only a superadmin can delete a user.');
  }
}

/** Mirrors isEventAdmin() in the Firestore rules. */
async function assertCallerIsEventAdmin(uid: string | undefined) {
  const roles = await callerSystemRoles(uid);
  if (!roles.some(role => role === 'superadmin' || role === 'admin' || role === 'eventadmin')) {
    throw new HttpsError('permission-denied', 'Only an event administrator can send a review link.');
  }
}

/** Mirrors hasRequiredRole(role, 'useradmin') on the frontend. */
async function assertCallerCanManageUsers(uid: string | undefined) {
  const roles = await callerSystemRoles(uid);
  if (!roles.includes('superadmin') && !roles.includes('useradmin')) {
    throw new HttpsError('permission-denied', 'Only a user administrator can manage signups.');
  }
}

/**
 * Wipes a user: profile document and its subcollections, everything they
 * uploaded, and the Firebase Auth account — so the address is free to sign up
 * from scratch. Irreversible, and deliberately unavailable to the client SDK
 * (users/{uid} is `allow delete: if false`); only this function can do it.
 */
export const deleteUserAccountCallable = onCall(async request => {
  const callerUid = request.auth?.uid;
  await assertCallerIsSuperadmin(callerUid);

  const uid = typeof request.data?.uid === 'string' ? request.data.uid.trim() : '';
  if (!uid) throw new HttpsError('invalid-argument', 'A uid is required.');
  if (uid === callerUid) throw new HttpsError('failed-precondition', 'You cannot delete your own account.');

  // Subcollections (consents, approvedSnapshots) go with the document.
  await getFirestore().recursiveDelete(getFirestore().doc(`users/${uid}`));

  // Best effort: a storage failure must not strand the account half-deleted,
  // with the profile gone but the login still able to sign in.
  let deletedFiles = 0;
  try {
    const [files] = await getStorage().bucket().getFiles({ prefix: `users/${uid}/` });
    await Promise.all(files.map(file => file.delete().catch(() => undefined)));
    deletedFiles = files.length;
  } catch (error) {
    console.error(`Failed to delete storage files for ${uid}`, error);
  }

  // A missing auth account is fine: the profile may outlive a deleted login.
  try {
    await getAuth().deleteUser(uid);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== 'auth/user-not-found') throw error;
  }

  return { deletedFiles };
});

/** Firebase's metadata timestamps are UTC strings; the UI wants something sortable. */
function isoTimestamp(value: string | undefined): string | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

/**
 * Signups that never confirmed their address. They have no users/{uid} document
 * — the profile is only written once the email is verified — so the admin list,
 * which reads Firestore, cannot see them. Firebase Auth is the only source.
 */
export const listUnverifiedSignupsCallable = onCall(async request => {
  await assertCallerCanManageUsers(request.auth?.uid);

  const accounts: {
    uid: string;
    email: string;
    displayName: string | null;
    createdAt: string | null;
    lastSignInAt: string | null;
    providers: string[];
  }[] = [];

  let pageToken: string | undefined;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    page.users.forEach(record => {
      if (!record.email || record.emailVerified) return;
      accounts.push({
        uid: record.uid,
        email: record.email,
        displayName: record.displayName ?? null,
        createdAt: isoTimestamp(record.metadata.creationTime),
        lastSignInAt: isoTimestamp(record.metadata.lastSignInTime),
        providers: record.providerData.map(provider => provider.providerId),
      });
    });
    pageToken = page.pageToken;
  } while (pageToken);

  // Newest signup first: the ones worth chasing are the ones that just happened.
  accounts.sort((left, right) => (right.createdAt ?? '').localeCompare(left.createdAt ?? ''));

  // Whether our confirmation email actually left. The queue is closed to clients, so the
  // status travels with the account. Firebase's own fallback email, sent from the login
  // page, leaves no trace here.
  const db = getFirestore();
  const queued = accounts.length
    ? await db.getAll(...accounts.map(account => db.collection('mailQueue').doc(`verification-${account.uid}`)))
    : [];

  return {
    accounts: accounts.map((account, index) => ({
      ...account,
      confirmationEmail: confirmationEmailState(queued[index]?.data()),
    })),
  };
});

/**
 * How much of the Mailjet allowance is used, for the /admin/users panel. Reads Mailjet's
 * own daily counters on every call, so mail sent outside the portal counts too.
 */
export const mailjetUsageCallable = onCall({ secrets: [mailjetApiKey, mailjetSecretKey] }, async request => {
  await assertCallerCanManageUsers(request.auth?.uid);

  const now = Date.now();
  try {
    const response = await fetch(mailjetUsageQuery(now), {
      headers: {
        Authorization: `Basic ${Buffer.from(`${mailjetApiKey.value()}:${mailjetSecretKey.value()}`).toString('base64')}`,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`Mailjet HTTP ${response.status}`);
    return { ...summarizeMailjetUsage(await response.json(), now), fetchedAt: new Date(now).toISOString() };
  } catch (error) {
    console.warn(`MAILJET_USAGE_FAILED ${describeSendError(error)}`);
    throw new HttpsError('unavailable', 'Mailjet statistics are unavailable right now.');
  }
});

/**
 * Mailjet's Event API posts every bounce, block, spam complaint and unsubscribe here
 * (registered by `make mailjet-webhooks`). Each report becomes one mailEvents document,
 * linked to its queued email through the CustomID. A block that is not about spam sends
 * that recipient the email again through the relay. Answers 200 once the reports are
 * stored, so Mailjet stops retrying; a retried report finds its document and is skipped.
 */
export const mailjetEvents = onRequest(
  { secrets: [mailjetWebhookToken, mailRelayToken], timeoutSeconds: 60 },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).send('POST only');
      return;
    }
    if (!webhookAuthorized(request.get('authorization'), request.query.token, mailjetWebhookToken.value())) {
      response.status(401).send('unauthorized');
      return;
    }

    const db = getFirestore();
    for (const event of parseMailjetEvents(request.body)) {
      const queued = event.customId ? await db.collection('mailQueue').doc(event.customId).get() : null;
      const mail = queued?.exists ? queued.data() : undefined;
      const ref = db.collection('mailEvents').doc(mailEventId(event));
      try {
        await ref.create({
          ...event,
          time: Timestamp.fromMillis(event.time),
          queueId: mail ? event.customId : null,
          kind: typeof mail?.kind === 'string' ? mail.kind : null,
          resent: null,
          receivedAt: FieldValue.serverTimestamp(),
        });
      } catch (error) {
        // gRPC ALREADY_EXISTS: Mailjet retried a report that is already stored.
        if ((error as { code?: unknown }).code === 6) continue;
        throw error;
      }
      const detail = [event.errorRelatedTo, event.error, event.source].filter(Boolean).join(' / ') || 'no detail';
      console.warn(`MAIL_EVENT_${event.event.toUpperCase()} ${mail ? event.customId : 'unlinked'}: ${detail}`);

      const expiresAt = mail?.expiresAt instanceof Timestamp ? mail.expiresAt.toMillis() : 0;
      if (!mail || !shouldResendViaRelay(event) || mail.status !== 'sent' || expiresAt < Date.now()) continue;
      try {
        await sendViaMailRelay({ to: [event.email], subject: String(mail.subject), text: withDeliveryFooter(String(mail.text)) });
        await ref.update({ resent: 'relay' });
        console.log(`MAIL_RESENT_VIA_RELAY ${event.customId}`);
      } catch (error) {
        const reason = describeSendError(error);
        await ref.update({ resent: 'failed', resendError: reason });
        console.warn(`MAIL_RESEND_FAILED ${event.customId}: ${reason}`);
      }
    }
    response.status(200).send('ok');
  }
);

/** The details behind the /admin/users email panel: the queue's last 30 days and Mailjet's latest reports. */
export const mailDeliveryLogCallable = onCall(async request => {
  await assertCallerCanManageUsers(request.auth?.uid);

  const now = Date.now();
  const db = getFirestore();
  const [queued, events] = await Promise.all([
    db.collection('mailQueue').where('createdAt', '>=', Timestamp.fromMillis(now - USAGE_WINDOW_DAYS * 24 * HOUR_MS)).get(),
    db.collection('mailEvents').orderBy('time', 'desc').limit(30).get(),
  ]);
  return {
    queue: summarizeQueue(queued.docs.map(doc => doc.data())),
    events: events.docs.map(doc => {
      const data = doc.data();
      const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null);
      return {
        id: doc.id,
        event: textOrNull(data.event),
        email: textOrNull(data.email),
        at: isoFromTimestamp(data.time),
        kind: textOrNull(data.kind),
        error: textOrNull(data.error),
        errorRelatedTo: textOrNull(data.errorRelatedTo),
        hardBounce: typeof data.hardBounce === 'boolean' ? data.hardBounce : null,
        source: textOrNull(data.source),
        resent: data.resent === 'relay' || data.resent === 'failed' ? data.resent : null,
      };
    }),
    fetchedAt: new Date(now).toISOString(),
  };
});

const isoFromTimestamp = (value: unknown) => (value instanceof Timestamp ? value.toDate().toISOString() : null);

/** The latest confirmation email queued for an account, as the admin panel shows it. */
function confirmationEmailState(data: Record<string, unknown> | undefined) {
  if (!data) return null;
  const status = data.status;
  return {
    status: status === 'sent' || status === 'cancelled' || status === 'failed' ? status : 'pending',
    attempts: typeof data.attempts === 'number' ? data.attempts : 0,
    // The document is replaced by every new link, so this is when the latest one was asked for.
    requestedAt: isoFromTimestamp(data.createdAt),
    sentAt: isoFromTimestamp(data.sentAt),
    nextAttemptAt: isoFromTimestamp(data.nextAttemptAt),
    expiresAt: isoFromTimestamp(data.expiresAt),
    lastError: typeof data.lastError === 'string' ? data.lastError : null,
  };
}

type ConfirmationMailStatus = 'sent' | 'queued' | 'already-verified';

/**
 * Generates a confirmation link for the account and mails it through the queue. Used both
 * when the person asks on the login page and when an administrator resends it from
 * /admin/users, so the two share one hourly allowance per account.
 *
 * 'queued' means both immediate attempts failed and the queue keeps retrying.
 */
async function mailConfirmationLink(uid: string, email: string): Promise<ConfirmationMailStatus> {
  if (!(await consumeMailAllowance(`verify:${uid}`, 6, HOUR_MS))) {
    throw new HttpsError(
      'resource-exhausted',
      'Too many confirmation emails requested. Please wait a while before trying again.',
      { reason: 'rate-limited' }
    );
  }

  const base = appBaseUrl.value().replace(/\/$/, '');

  let link: string;
  try {
    link = await getAuth().generateEmailVerificationLink(email, { url: `${base}/login` });
  } catch (error) {
    console.error('Failed to generate the verification link', error);
    // Firebase refuses links requested in quick succession; that is a "wait a
    // moment", not a fault, and the login page says so.
    if (String((error as Error)?.message ?? '').includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
      throw new HttpsError('resource-exhausted', 'Confirmation links were requested too quickly. Please wait a few minutes.', {
        reason: 'link-throttled',
      });
    }
    throw new HttpsError('internal', 'Could not generate the confirmation link.', {
      reason: 'link-failed',
    });
  }

  // One queued confirmation per account: a newer link replaces an older one still
  // waiting to be sent. Retries stop as soon as the address is confirmed, which
  // usually happens through the Firebase email the login page sends as a fallback.
  let outcome: QueueOutcome;
  try {
    outcome = await deliverOrQueue(
      { to: email, subject: `Confirm your email — ${PORTAL_NAME}`, text: buildVerificationEmailText(link) },
      // A second try on the spot while someone waits; after that, the schedule.
      { kind: 'verification', id: `verification-${uid}`, guard: { type: 'emailUnverified', uid }, replace: true, retryAtOnce: true }
    );
  } catch (error) {
    console.error('Failed to queue the verification email', error);
    throw new HttpsError('unavailable', `Could not deliver the confirmation email to ${email}.`, {
      reason: 'queue-failed',
    });
  }

  return outcome === 'sent' ? 'sent' : outcome === 'cancelled' ? 'already-verified' : 'queued';
}

export const sendVerificationEmailCallable = onCall(
  { secrets: MAIL_SECRETS },
  async request => {
    const email = request.auth?.token.email;
    if (!email) {
      throw new HttpsError('unauthenticated', 'Must be signed in with an email account.');
    }

    // 'queued': not delivered yet, retried automatically. The login page then also
    // asks Firebase to send its own confirmation email.
    const status = await mailConfirmationLink(request.auth?.uid ?? email, email);
    return { sent: status === 'sent', status, email };
  }
);

/**
 * An administrator re-sends the confirmation link to an unconfirmed signup, from the
 * /admin/users panel, when the person says it never arrived. Same email and queue as the
 * login page, without its Firebase fallback: that needs the person's own session.
 */
export const resendVerificationEmailCallable = onCall(
  { secrets: MAIL_SECRETS },
  async request => {
    await assertCallerCanManageUsers(request.auth?.uid);

    const uid = typeof request.data?.uid === 'string' ? request.data.uid.trim() : '';
    if (!uid) throw new HttpsError('invalid-argument', 'A uid is required.');

    let account: UserRecord;
    try {
      account = await getAuth().getUser(uid);
    } catch (error) {
      if ((error as { code?: string }).code === 'auth/user-not-found') {
        throw new HttpsError('not-found', 'This account no longer exists.', { reason: 'not-found' });
      }
      throw error;
    }

    const email = account.email;
    if (!email) throw new HttpsError('failed-precondition', 'This account has no email address.', { reason: 'no-email' });
    if (account.emailVerified) return { status: 'already-verified' as const, email };

    const status = await mailConfirmationLink(uid, email);
    console.log(`Confirmation email for ${uid} resent by administrator ${request.auth?.uid}: ${status}`);
    return { status, email };
  }
);
