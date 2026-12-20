// The email asking ICEFLU Italia's treasurer to approve a donation, sent when a church
// manager presses "Invia al tesoriere per approvazione" (requester's note, 2026-12-17).
// That stamps finalizedAt/finalizedBy on icefluDonations/{id}, which locks the donation
// for managers (firestore.rules); onDonationSentToTreasurer reads the documents and
// sends. The decisions and the text live here, pure, so they are testable without Firestore.
//
// The treasurer is ICEFLU Italia's administration, so the email is in Italian only.

import { formatMailDate } from './transferMail';

type Data = Record<string, unknown> | undefined;

/** Where the request goes, as given by the requester. */
export const TREASURER_EMAIL = 'amministrazione.iceflu@santodaime.it';

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function stamped(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/**
 * Whether an update is the one that sent the donation to the treasurer: it had no
 * finalizedAt before and has one, with whoever sent it, now. Corrections an admin makes
 * to a donation already sent do not send it again; lifting the lock and sending it once
 * more does.
 */
export function planTreasurerRequest(before: Data, after: Data): { send: true; sentBy: string } | { send: false } {
  const was = asRecord(before);
  const now = asRecord(after);
  const sentBy = text(now.finalizedBy);
  if (!before || !after || stamped(was.finalizedAt) || !stamped(now.finalizedAt) || !sentBy) return { send: false };
  return { send: true, sentBy };
}

// As the Donations page labels them in Italian (frontend/src/pages/donations/copy.ts).
const REASONS: Record<string, string> = {
  transport: 'Rimborso spese di trasporto e sacramento',
  amazon: 'Donazioni per progetti ambientali e sociali in Amazzonia',
  feitio: 'Copertura spese Feitio',
  membership: 'Associativo',
  jurua: 'Juruá'
};

const METHODS: Record<string, string> = {
  'bank-transfer': 'Bonifico',
  'in-person': 'A mano'
};

const RECEIPTS: Record<string, string> = {
  'bank-transfer': 'Contabile della banca',
  'in-person': 'Ricevuta del destinatario'
};

function formatEuro(amount: number) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(amount);
}

export type TreasurerMailDetails = {
  portalName: string;
  portalDescription: string;
  donationsUrl: string;
  donation: Data;
  /** The church's name now, or else the one saved on the donation. */
  churchName: string;
  /** Who pressed the button: their name and email, as far as they are known. */
  sender: { name: string; email: string };
};

export function buildTreasurerRequestMail(details: TreasurerMailDetails): { subject: string; text: string } {
  const donation = asRecord(details.donation);
  const amount = typeof donation.amount === 'number' ? donation.amount : 0;
  const reason = text(donation.reason);
  const method = text(donation.method);
  const date = text(donation.date);
  const transfers = Array.isArray(donation.transportMovementIds) ? donation.transportMovementIds.length : 0;
  const year = typeof donation.referenceYear === 'number' ? donation.referenceYear : null;
  const sender = [details.sender.name, details.sender.email ? `<${details.sender.email}>` : ''].filter(Boolean).join(' ');
  const receipt = text(donation.receiptName);

  const lines = [
    details.portalName,
    details.portalDescription,
    '',
    'Gentile tesoriere,',
    '',
    `la chiesa ${details.churchName} ha inviato questa donazione a ICEFLU Brasile e chiede la tua approvazione:`,
    '',
    `Data: ${date ? formatMailDate(date, 'it') : '—'}`,
    `Importo: ${formatEuro(amount)}`,
    `Motivo: ${REASONS[reason] ?? (reason || '—')}`,
    ...(reason === 'amazon' && year !== null ? [`Anno dei lavori: ${year}`] : []),
    ...(reason === 'transport' && transfers > 0 ? [`Trasferimenti rimborsati: ${transfers}`] : []),
    `Destinatario: ${text(donation.recipient) || '—'}`,
    `Modalità: ${METHODS[method] ?? (method || '—')}`,
    `${RECEIPTS[method] ?? 'Ricevuta'}: ${receipt || '—'} (consultabile nel portale)`,
    ...(sender ? [`Inviata da: ${sender}`] : []),
    '',
    'Da ora i gestori della chiesa non possono più modificarla né eliminarla. Nel portale, area Donazioni, un amministratore può segnarla come revisionata, oppure riaprirla se va corretta:',
    details.donationsUrl
  ];

  return {
    subject: `Donazione da approvare: ${details.churchName}, ${formatEuro(amount)} — ${details.portalName}`,
    text: lines.join('\n')
  };
}
