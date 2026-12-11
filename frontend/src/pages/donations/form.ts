import {
  ALL_DONATION_REASONS,
  DONATION_METHODS,
  DONATION_REASONS,
  isCurrentDonationReason,
  type Donation,
  type DonationInput,
  type DonationMethod,
  type DonationReason
} from '../../lib/donations';
import type { SacramentTransaction } from '../../lib/sacrament';
import type { SiteLocale } from '../../lib/siteLocale';
import { formatSacramentDate } from '../sacrament/form';
import { formatEuro, parseDecimal } from '../works/form';

// ─── form state ────────────────────────────────────────────────────────────────

export type DonationFormState = {
  churchId: string;
  date: string;
  amount: string;
  reason: DonationReason | '';
  /** With reason 'transport': the transfers refunded. */
  transportMovementIds: string[];
  /** With reason 'amazon': the year of works paid, as typed in the select. */
  referenceYear: string;
  recipient: string;
  method: DonationMethod | '';
};

export function initialDonationForm(churchId = ''): DonationFormState {
  return { churchId, date: '', amount: '', reason: '', transportMovementIds: [], referenceYear: '', recipient: '', method: '' };
}

export function donationToForm(donation: Donation): DonationFormState {
  return {
    churchId: donation.churchId,
    date: donation.date,
    amount: String(donation.amount),
    reason: donation.reason,
    transportMovementIds: donation.transportMovementIds ?? [],
    referenceYear: donation.referenceYear ? String(donation.referenceYear) : '',
    recipient: donation.recipient,
    method: donation.method
  };
}

/**
 * The reasons the form offers: the current two, plus the earlier reason of a donation being
 * edited, which it keeps unless changed.
 */
export function reasonOptions(editing?: Pick<Donation, 'reason'> | null): DonationReason[] {
  return editing && !isCurrentDonationReason(editing.reason) ? [...DONATION_REASONS, editing.reason] : [...DONATION_REASONS];
}

/** The years an Amazon donation can pay: the current and the previous one, plus a year already saved. */
export function referenceYearOptions(today: string, saved?: number): number[] {
  const current = Number(today.slice(0, 4));
  const years = [current, current - 1];
  if (saved && !years.includes(saved)) years.push(saved);
  return years.sort((a, b) => b - a);
}

/** The transfers a transport refund can name: those still to refund, and those it already names. */
export function selectableTransfers(pending: readonly SacramentTransaction[], all: readonly SacramentTransaction[], selected: readonly string[]) {
  const ids = new Set(pending.map(transfer => transfer.id));
  return all.filter(transfer => ids.has(transfer.id) || selected.includes(transfer.id));
}

/** Sum of the refunds of the chosen transfers, in EUR. */
export function selectedRefundTotal(transfers: readonly SacramentTransaction[], selected: readonly string[]) {
  return roundCents(transfers
    .filter(transfer => selected.includes(transfer.id))
    .reduce((sum, transfer) => sum + (transfer.reimbursement?.amount ?? 0), 0));
}

function roundCents(value: number) {
  return Math.round(value * 100) / 100;
}

/** A transfer to refund, in a line: when, how much, where to, and its refund. */
export function describeTransfer(transfer: SacramentTransaction, locale: SiteLocale, numberLocale: string) {
  const refund = transfer.reimbursement;
  const quantity = `${(refund?.quantity ?? transfer.quantity).toFixed(2)} ${refund?.unit ?? ''}`.trim();
  const parts = [formatSacramentDate(transfer.date, locale) || '—', `${quantity} → ${transfer.destinationStockName ?? '—'}`];
  if (refund) parts.push(formatEuro(refund.amount, numberLocale));
  return parts.join(' · ');
}

/** The amount field after ticking transfers: their sum, unless the amount was typed by hand. */
export function amountAfterTransferChange(amount: string, before: number, after: number, locale: SiteLocale) {
  const typed = parseDecimal(amount);
  if (amount.trim() && typed !== before) return amount;
  if (after === 0) return '';
  const fixed = after.toFixed(2);
  return locale === 'en' ? fixed : fixed.replace('.', ',');
}

// ─── validation ────────────────────────────────────────────────────────────────

export type DonationFormError =
  | 'church'
  | 'date'
  | 'dateInFuture'
  | 'amount'
  | 'reason'
  | 'transportMovements'
  | 'referenceYear'
  | 'recipient'
  | 'method'
  | 'receipt';

/**
 * `hasReceipt`: a new file is chosen, or the donation being edited already has one.
 * `savedReason`: the reason of the donation being edited, which it may keep even if no longer offered.
 */
export function validateDonationForm(
  form: DonationFormState,
  options: { today: string; hasReceipt: boolean; savedReason?: DonationReason }
): DonationFormError[] {
  const errors: DonationFormError[] = [];
  if (!form.churchId) errors.push('church');

  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
    errors.push('date');
  } else if (form.date > options.today) {
    errors.push('dateInFuture');
  }

  const amount = parseDecimal(form.amount);
  if (amount === null || amount <= 0) errors.push('amount');
  const keepsSavedReason = !!form.reason && form.reason === options.savedReason && ALL_DONATION_REASONS.includes(form.reason);
  if (!isCurrentDonationReason(form.reason) && !keepsSavedReason) errors.push('reason');
  if (form.reason === 'transport' && form.transportMovementIds.length === 0) errors.push('transportMovements');
  if (form.reason === 'amazon' && !/^\d{4}$/.test(form.referenceYear)) errors.push('referenceYear');
  if (!form.recipient.trim()) errors.push('recipient');
  if (!DONATION_METHODS.includes(form.method as DonationMethod)) errors.push('method');
  if (!options.hasReceipt) errors.push('receipt');

  return errors;
}

// ─── payload ───────────────────────────────────────────────────────────────────

/** Builds the record from a form that passed validateDonationForm. */
export function buildDonationInput(args: {
  form: DonationFormState;
  churchName: string;
  receipt: { path: string; name: string };
}): DonationInput {
  const { form, churchName, receipt } = args;
  return {
    churchId: form.churchId,
    churchName,
    date: form.date,
    amount: parseDecimal(form.amount) ?? 0,
    reason: form.reason as DonationReason,
    transportMovementIds: form.reason === 'transport' ? [...form.transportMovementIds] : undefined,
    referenceYear: form.reason === 'amazon' ? Number(form.referenceYear) : undefined,
    recipient: form.recipient.trim(),
    method: form.method as DonationMethod,
    receiptPath: receipt.path,
    receiptName: receipt.name
  };
}

// ─── list ──────────────────────────────────────────────────────────────────────

export type DonationFilter = {
  churchId: string;
  status: '' | Donation['reviewStatus'];
  year: string;
  reason: '' | DonationReason;
};

export const initialDonationFilter: DonationFilter = { churchId: '', status: '', year: '', reason: '' };

export function filterDonations(donations: readonly Donation[], filter: DonationFilter) {
  return donations.filter(donation =>
    (!filter.churchId || donation.churchId === filter.churchId)
    && (!filter.status || donation.reviewStatus === filter.status)
    && (!filter.year || donation.date.startsWith(`${filter.year}-`))
    && (!filter.reason || donation.reason === filter.reason)
  );
}

export function donationYears(donations: readonly Donation[]) {
  return [...new Set(donations.map(donation => donation.date.slice(0, 4)).filter(year => /^\d{4}$/.test(year)))].sort().reverse();
}

export type DonationTotals = {
  count: number;
  total: number;
  byReason: Record<DonationReason, number>;
};

/** The reasons to filter and total by: the current two, and any earlier reason the donations have. */
export function donationReasonsIn(donations: readonly Donation[]): DonationReason[] {
  return ALL_DONATION_REASONS.filter(reason => isCurrentDonationReason(reason) || donations.some(donation => donation.reason === reason));
}

export function summarizeDonations(donations: readonly Donation[]): DonationTotals {
  const byReason: Record<DonationReason, number> = { transport: 0, amazon: 0, feitio: 0, membership: 0, jurua: 0 };
  let total = 0;
  for (const donation of donations) {
    byReason[donation.reason] += donation.amount;
    total += donation.amount;
  }
  return { count: donations.length, total, byReason };
}
