import type { Donation } from '../../lib/donations';
import type { SacramentTransaction } from '../../lib/sacrament';
import type { Work } from '../../lib/works';
import { workQuota } from '../works/form';

// What each church still owes, shown at the top of Donations (from the December 2026 notes):
// the transport of Daime sent to it from a European stock, transfer by transfer, and the
// ICEFLU Brazil share of its works for the previous and the current year. Only records made
// under these rules count: transfers carrying a refund, works carrying a church category's
// rates, and donations with the two current reasons.

const roundCents = (value: number) => Math.round(value * 100) / 100;

/**
 * Transfers charged to the church that none of its transport donations names yet. A transfer
 * counts as settled as soon as a donation names it, before an admin reviews the donation.
 */
export function pendingTransfers(
  transfers: readonly SacramentTransaction[],
  donations: readonly Donation[],
  churchId: string,
): SacramentTransaction[] {
  const settled = new Set(
    donations
      .filter(donation => donation.churchId === churchId && donation.reason === 'transport')
      .flatMap(donation => donation.transportMovementIds ?? []),
  );
  return transfers.filter(transfer => transfer.reimbursement?.churchId === churchId && !settled.has(transfer.id));
}

/** Works recorded with a church category's rates owe a share; older records and non-ICEFLU churches do not count here. */
function countsForBalance(work: Pick<Work, 'icefluQuota'>) {
  return work.icefluQuota.category === 'iceflu' || work.icefluQuota.category === 'approaching';
}

export type YearBalance = {
  year: number;
  /** The share of that year's works. */
  due: number;
  /** Amazon donations naming that year. */
  paid: number;
  /** due - paid, never below zero: paying more for one year does not cover another. */
  outstanding: number;
};

export function yearBalance(works: readonly Work[], donations: readonly Donation[], churchId: string, year: number): YearBalance {
  const due = works
    .filter(work => work.churchId === churchId && work.date.startsWith(`${year}-`) && countsForBalance(work))
    .reduce((sum, work) => sum + (workQuota(work)?.owed ?? 0), 0);
  const paid = donations
    .filter(donation => donation.churchId === churchId && donation.reason === 'amazon' && donation.referenceYear === year)
    .reduce((sum, donation) => sum + donation.amount, 0);
  return { year, due: roundCents(due), paid: roundCents(paid), outstanding: roundCents(Math.max(0, due - paid)) };
}

export type ChurchBalance = {
  churchId: string;
  churchName: string;
  transfers: SacramentTransaction[];
  transportOutstanding: number;
  /** The previous year, then the current one. */
  years: [YearBalance, YearBalance];
  worksOutstanding: number;
};

export function churchBalance(args: {
  church: { id: string; name: string };
  works: readonly Work[];
  donations: readonly Donation[];
  transfers: readonly SacramentTransaction[];
  /** YYYY-MM-DD; its year is the current one. */
  today: string;
}): ChurchBalance {
  const { church, works, donations, transfers, today } = args;
  const current = Number(today.slice(0, 4));
  const pending = pendingTransfers(transfers, donations, church.id);
  const years: [YearBalance, YearBalance] = [
    yearBalance(works, donations, church.id, current - 1),
    yearBalance(works, donations, church.id, current),
  ];
  return {
    churchId: church.id,
    churchName: church.name,
    transfers: pending,
    transportOutstanding: roundCents(pending.reduce((sum, transfer) => sum + (transfer.reimbursement?.amount ?? 0), 0)),
    years,
    worksOutstanding: roundCents(years[0].outstanding + years[1].outstanding),
  };
}

/** Whether a church has anything to show: something outstanding, or anything due or paid in the two years. */
export function hasBalanceActivity(balance: ChurchBalance) {
  return balance.transportOutstanding > 0 || balance.years.some(year => year.due > 0 || year.paid > 0);
}

/**
 * One balance per church. With `onlyActive` (the admins' view of every church), churches with
 * nothing to show are left out; a manager always sees their own church.
 */
export function churchBalances(args: {
  churches: ReadonlyArray<{ id: string; name: string }>;
  works: readonly Work[];
  donations: readonly Donation[];
  transfers: readonly SacramentTransaction[];
  today: string;
  onlyActive: boolean;
}): ChurchBalance[] {
  const balances = args.churches.map(church => churchBalance({ ...args, church }));
  return args.onlyActive ? balances.filter(hasBalanceActivity) : balances;
}
