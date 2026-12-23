import type { EventRegistrationRecord } from '../../lib/eventRegistrations';
import { asOptionalString, asRecord } from '../../lib/firestoreData';

// Sending the leader the review link again, from an event's registrations page.

/**
 * Whether a link would still be of use: the registration names a leader, who has not given
 * a final answer. Mirrors awaitsLeader() in functions/src/leaderLink.ts, which decides.
 */
export function canSendLeaderLink(
  registration: Pick<EventRegistrationRecord, 'status' | 'leaderApproval' | 'centerLeaderEmail'>
): boolean {
  return !!registration.centerLeaderEmail
    && !['approved', 'rejected', 'archived'].includes(registration.status)
    && registration.leaderApproval !== 'approved'
    && registration.leaderApproval !== 'rejected';
}

/** Why the function refused to send the link, when it says so. */
function refusalReason(error: unknown): string | undefined {
  return asOptionalString(asRecord(asRecord(error).details).reason);
}

/** The person named themselves as the leader: only a confirmation sends the link. */
export function needsSelfNominationConfirm(error: unknown): boolean {
  return refusalReason(error) === 'self-nominated';
}

export function selfNominationQuestion(email: string): string {
  return `O e-mail do dirigente (${email}) é da própria pessoa inscrita: com o link, ela aprovaria a própria inscrição.\n\nEnvie só se ela dirige mesmo a sua igreja. Enviar?`;
}

export function leaderLinkSentMessage(result: { status: 'sent' | 'queued'; email: string }): string {
  return result.status === 'sent'
    ? `Link enviado para ${result.email}.`
    : `O envio falhou agora. O link para ${result.email} está na fila e sairá sozinho assim que possível.`;
}

const refusals: Record<string, string> = {
  'not-found': 'Esta inscrição não existe mais. Atualize a página.',
  'no-address': 'A inscrição não tem o e-mail do dirigente.',
  answered: 'O dirigente já respondeu ou a inscrição já foi decidida. Atualize a página.',
  'address-changed': 'Nada foi enviado: o e-mail do dirigente mudou. Confira o novo endereço e envie de novo.',
  'self-nominated': 'Nada foi enviado: o e-mail do dirigente é da própria pessoa inscrita.',
  'rate-limited': 'O link desta inscrição já foi reenviado cinco vezes hoje. Tente de novo amanhã.'
};

export function leaderLinkErrorMessage(error: unknown): string {
  return refusals[refusalReason(error) ?? '']
    ?? `Não foi possível enviar o link: ${error instanceof Error ? error.message : String(error ?? '')}`;
}
