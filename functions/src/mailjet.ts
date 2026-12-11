import type { PortalMail } from './mailQueueRuntime';

/** Mailjet refuses a CustomID longer than this (checked in sandbox mode, 2026-12-11). */
export const MAILJET_CUSTOM_ID_MAX = 64;

/**
 * `customId` is the mail queue document id. Mailjet echoes it in its bounce, block and
 * spam reports, which is how those reports find the email they are about.
 */
export function buildMailjetPayload({ to, subject, text }: PortalMail, customId?: string) {
  const recipients = Array.isArray(to) ? to : [to];
  // Match the PHP relay: remove surrounding whitespace and duplicate addresses.
  const uniqueRecipients = new Set(recipients.map(email => email.trim()));
  return {
    Messages: [{
      From: { Email: 'info@santodaime.it', Name: 'Portal Integração ICEFLU' },
      ReplyTo: { Email: 'info@santodaime.it' },
      To: Array.from(uniqueRecipients, Email => ({ Email })),
      Subject: subject,
      TextPart: text,
      TrackOpens: 'disabled',
      TrackClicks: 'disabled',
      ...(customId && customId.length <= MAILJET_CUSTOM_ID_MAX ? { CustomID: customId } : {}),
    }],
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

/** A successful HTTP exchange must also confirm acceptance of our one message. */
export function assertMailjetSuccess(httpStatus: number, body: unknown): void {
  const response = asRecord(body);
  const messages = response?.Messages;
  const message = Array.isArray(messages) && messages.length === 1 ? asRecord(messages[0]) : undefined;
  const httpOk = httpStatus >= 200 && httpStatus < 300;
  if (httpOk && message?.Status === 'success') return;

  const errors = Array.isArray(message?.Errors) ? message.Errors : [];
  // Error text can echo message data. Keep only the documented machine-readable code.
  const code = [response, ...errors.map(asRecord)].map(error => error?.ErrorCode)
    .find(value => typeof value === 'string' && /^(?:mj|send)-\d{4}$/.test(value));
  const messageFailure = message?.Status === 'error' ? ': message rejected' : ': missing or unexpected message status';
  throw new Error(`Mailjet HTTP ${httpStatus}${httpOk ? messageFailure : ''}${code ? ` (${code})` : ''}`);
}
