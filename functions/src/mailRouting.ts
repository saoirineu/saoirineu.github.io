// Which route carries each recipient, and what an email that reached only some of
// its recipients looks like to the mail queue.

export type MailRoute = 'mailjet' | 'relay';
export type Delivery = { to: string; via: MailRoute };

/** The domain whose mailboxes live on the same Serverplan server as the relay. */
export const LOCAL_MAIL_DOMAIN = 'santodaime.it';

export type RouteGroup = { recipients: string[]; order: [MailRoute, MailRoute] };

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();

/**
 * Groups recipients by the order in which to try the routes. santodaime.it mailboxes
 * sit on the relay's own server, and that server deferred a Mailjet test for hours on
 * 2026-12-11, so they get the relay first. Everyone else gets Mailjet first. Each
 * address appears once, however it was capitalized or spaced.
 */
export function routeGroups(to: string[]): RouteGroup[] {
  const seen = new Set<string>();
  const local: string[] = [];
  const external: string[] = [];
  for (const raw of to) {
    const email = raw.trim();
    const key = email.toLowerCase();
    if (!email || seen.has(key)) continue;
    seen.add(key);
    (domainOf(email) === LOCAL_MAIL_DOMAIN ? local : external).push(email);
  }
  const groups: RouteGroup[] = [];
  if (external.length) groups.push({ recipients: external, order: ['mailjet', 'relay'] });
  if (local.length) groups.push({ recipients: local, order: ['relay', 'mailjet'] });
  return groups;
}

/**
 * Some recipients got the email and the others could not be reached by either route.
 * The queue retries only the others, so nobody receives the email twice.
 */
export class PartialDeliveryError extends Error {
  constructor(readonly delivered: Delivery[], reason: string) {
    super(`delivered to ${delivered.length} recipient(s); the others failed: ${reason}`);
    this.name = 'PartialDeliveryError';
  }
}

/** The recipients still waiting, in their original order. */
export function remainingRecipients(to: string[], delivered: Delivery[]): string[] {
  const done = new Set(delivered.map(delivery => delivery.to.trim().toLowerCase()));
  return to.filter(email => !done.has(email.trim().toLowerCase()));
}
