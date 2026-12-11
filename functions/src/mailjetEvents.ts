// Mailjet's delivery reports (Event API webhooks): bounces, blocks, spam complaints and
// unsubscribes, normalized for the mailEvents collection and the /admin/users panel.

import { timingSafeEqual } from 'node:crypto';

export type MailjetEventType = 'bounce' | 'blocked' | 'spam' | 'unsub';
export const MAILJET_EVENT_TYPES: readonly MailjetEventType[] = ['bounce', 'blocked', 'spam', 'unsub'];

export type MailjetEvent = {
  event: MailjetEventType;
  email: string;
  /** Milliseconds since the epoch. */
  time: number;
  /** The mail queue document id, when the message carried one. */
  customId: string | null;
  messageGuid: string | null;
  error: string | null;
  errorRelatedTo: string | null;
  /** Bounces only: true when the address will never accept mail. */
  hardBounce: boolean | null;
  /** Spam complaints only: which provider's feedback loop reported it. */
  source: string | null;
};

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/**
 * Accepts one event or a list (Mailjet groups them when the callback is registered with
 * Version 2) and keeps the four types the portal tracks. Malformed entries are dropped.
 */
export function parseMailjetEvents(body: unknown): MailjetEvent[] {
  const entries = Array.isArray(body) ? body : [body];
  const events: MailjetEvent[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const event = raw.event;
    const email = text(raw.email);
    if (!MAILJET_EVENT_TYPES.includes(event as MailjetEventType) || !email) continue;
    if (typeof raw.time !== 'number' || !Number.isFinite(raw.time)) continue;
    events.push({
      event: event as MailjetEventType,
      email,
      time: raw.time * 1000,
      customId: text(raw.CustomID),
      messageGuid: text(raw.Message_GUID),
      error: text(raw.error),
      errorRelatedTo: text(raw.error_related_to),
      hardBounce: typeof raw.hard_bounce === 'boolean' ? raw.hard_bounce : null,
      source: text(raw.source),
    });
  }
  return events;
}

/** One document per report: Mailjet retries a webhook that failed, and a retry must not count twice. */
export function mailEventId(event: MailjetEvent): string {
  const key = event.messageGuid ?? `${event.time}-${event.email.toLowerCase()}`;
  return `${event.event}-${key}`.replace(/\//g, '_');
}

/**
 * Whether to hand a blocked email to the relay instead. Mailjet blocks an address it has
 * seen bounce or complain before; the relay sends from santodaime.it's own server and
 * may still reach it. Never after a spam complaint, and not to an address Mailjet
 * already knows does not exist.
 */
export function shouldResendViaRelay(event: MailjetEvent): boolean {
  if (event.event !== 'blocked') return false;
  if (event.errorRelatedTo === 'spam' || /spam/i.test(event.error ?? '')) return false;
  return !/user unknown/i.test(event.error ?? '');
}

const sameSecret = (given: string, expected: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * The webhook URL carries the token as Basic auth credentials (any user name), which keeps
 * it out of request logs. A `token` query parameter is accepted too.
 */
export function webhookAuthorized(authorization: string | undefined, queryToken: unknown, secret: string): boolean {
  if (!secret) return false;
  const basic = authorization?.match(/^Basic\s+(.+)$/i)?.[1];
  if (basic) {
    const decoded = Buffer.from(basic, 'base64').toString('utf8');
    const password = decoded.slice(decoded.indexOf(':') + 1);
    if (decoded.includes(':') && sameSecret(password, secret)) return true;
  }
  return typeof queryToken === 'string' && sameSecret(queryToken, secret);
}
