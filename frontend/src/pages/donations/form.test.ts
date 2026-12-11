import { describe, expect, it } from 'vitest';

import type { Donation } from '../../lib/donations';
import type { SacramentTransaction } from '../../lib/sacrament';
import type { Work } from '../../lib/works';
import { churchBalance, churchBalances, pendingTransfers, yearBalance } from './balance';
import {
  amountAfterTransferChange,
  buildDonationInput,
  describeTransfer,
  donationReasonsIn,
  donationToForm,
  donationYears,
  filterDonations,
  initialDonationForm,
  reasonOptions,
  referenceYearOptions,
  selectableTransfers,
  selectedRefundTotal,
  summarizeDonations,
  validateDonationForm,
  type DonationFormState
} from './form';

const today = '2026-09-16';

function makeForm(overrides: Partial<DonationFormState> = {}): DonationFormState {
  return {
    churchId: 'church-1',
    date: '2026-09-10',
    amount: '350,50',
    reason: 'amazon',
    transportMovementIds: [],
    referenceYear: '2026',
    recipient: ' ICEFLU — Céu do Mapiá ',
    method: 'bank-transfer',
    ...overrides
  };
}

function makeDonation(overrides: Partial<Donation> = {}): Donation {
  return {
    id: 'd1',
    churchId: 'church-1',
    churchName: 'Stella Azzurra',
    date: '2026-09-10',
    amount: 350.5,
    reason: 'amazon',
    referenceYear: 2026,
    recipient: 'ICEFLU — Céu do Mapiá',
    method: 'bank-transfer',
    receiptPath: 'churches/church-1/donations/d1/receipt-1-bonifico.pdf',
    receiptName: 'bonifico.pdf',
    reviewStatus: 'pre-approved',
    ...overrides
  };
}

describe('donation form validation', () => {
  it('accepts a complete donation with a receipt', () => {
    expect(validateDonationForm(makeForm(), { today, hasReceipt: true })).toEqual([]);
  });

  it('requires every field of the spec, including the receipt', () => {
    expect(validateDonationForm(initialDonationForm(), { today, hasReceipt: false })).toEqual([
      'church',
      'date',
      'amount',
      'reason',
      'recipient',
      'method',
      'receipt'
    ]);
  });

  it('rejects future dates and non-positive or malformed amounts', () => {
    expect(validateDonationForm(makeForm({ date: '2026-09-17' }), { today, hasReceipt: true })).toEqual(['dateInFuture']);
    expect(validateDonationForm(makeForm({ amount: '0' }), { today, hasReceipt: true })).toEqual(['amount']);
    expect(validateDonationForm(makeForm({ amount: '1.200,00' }), { today, hasReceipt: true })).toEqual(['amount']);
  });

  it('rejects a blank recipient', () => {
    expect(validateDonationForm(makeForm({ recipient: '   ' }), { today, hasReceipt: true })).toEqual(['recipient']);
  });

  it('asks a transport refund for its transfers, and an Amazon donation for its year', () => {
    expect(validateDonationForm(makeForm({ reason: 'transport' }), { today, hasReceipt: true })).toEqual(['transportMovements']);
    expect(validateDonationForm(makeForm({ reason: 'transport', transportMovementIds: ['tx-1'] }), { today, hasReceipt: true })).toEqual([]);
    expect(validateDonationForm(makeForm({ referenceYear: '' }), { today, hasReceipt: true })).toEqual(['referenceYear']);
  });

  it('offers no earlier reason to new donations, but lets an edited one keep its own', () => {
    expect(validateDonationForm(makeForm({ reason: 'feitio' }), { today, hasReceipt: true })).toEqual(['reason']);
    expect(validateDonationForm(makeForm({ reason: 'feitio' }), { today, hasReceipt: true, savedReason: 'feitio' })).toEqual([]);
    expect(validateDonationForm(makeForm({ reason: 'jurua' }), { today, hasReceipt: true, savedReason: 'feitio' })).toEqual(['reason']);
    expect(reasonOptions(null)).toEqual(['transport', 'amazon']);
    expect(reasonOptions(makeDonation({ reason: 'membership' }))).toEqual(['transport', 'amazon', 'membership']);
    expect(reasonOptions(makeDonation())).toEqual(['transport', 'amazon']);
  });

  it('offers the current and previous year, and keeps a year already saved', () => {
    expect(referenceYearOptions(today)).toEqual([2026, 2025]);
    expect(referenceYearOptions(today, 2023)).toEqual([2026, 2025, 2023]);
  });
});

describe('donation payload', () => {
  it('parses the amount, trims the recipient, and records the receipt', () => {
    expect(buildDonationInput({
      form: makeForm(),
      churchName: 'Stella Azzurra',
      receipt: { path: 'churches/church-1/donations/d1/receipt-1-bonifico.pdf', name: 'bonifico.pdf' }
    })).toEqual({
      churchId: 'church-1',
      churchName: 'Stella Azzurra',
      date: '2026-09-10',
      amount: 350.5,
      reason: 'amazon',
      transportMovementIds: undefined,
      referenceYear: 2026,
      recipient: 'ICEFLU — Céu do Mapiá',
      method: 'bank-transfer',
      receiptPath: 'churches/church-1/donations/d1/receipt-1-bonifico.pdf',
      receiptName: 'bonifico.pdf'
    });
  });

  it('keeps only the field its reason takes', () => {
    const receipt = { path: 'p', name: 'n' };
    expect(buildDonationInput({ form: makeForm({ reason: 'transport', transportMovementIds: ['tx-1'] }), churchName: '', receipt }))
      .toMatchObject({ reason: 'transport', transportMovementIds: ['tx-1'], referenceYear: undefined });
    expect(buildDonationInput({ form: makeForm({ reason: 'feitio', transportMovementIds: ['tx-1'] }), churchName: '', receipt }))
      .toMatchObject({ reason: 'feitio', transportMovementIds: undefined, referenceYear: undefined });
  });

  it('round-trips a saved donation through the form', () => {
    expect(donationToForm(makeDonation())).toEqual(makeForm({ amount: '350.5', recipient: 'ICEFLU — Céu do Mapiá' }));
  });
});

describe('donation list helpers', () => {
  const donations = [
    makeDonation({ id: 'a', date: '2026-09-10', amount: 350.5 }),
    makeDonation({ id: 'b', date: '2026-03-01', reason: 'membership', amount: 100, reviewStatus: 'reviewed' }),
    makeDonation({ id: 'c', date: '2025-12-20', reason: 'jurua', amount: 49.5, churchId: 'church-2' })
  ];

  it('totals by reason', () => {
    expect(summarizeDonations(donations)).toEqual({
      count: 3,
      total: 500,
      byReason: { transport: 0, amazon: 350.5, feitio: 0, membership: 100, jurua: 49.5 }
    });
  });

  it('lists the current reasons, and earlier ones only where donations have them', () => {
    expect(donationReasonsIn(donations)).toEqual(['transport', 'amazon', 'membership', 'jurua']);
    expect(donationReasonsIn([])).toEqual(['transport', 'amazon']);
  });

  it('filters by church, status, year, and reason', () => {
    const ids = (filter: Parameters<typeof filterDonations>[1]) => filterDonations(donations, filter).map(donation => donation.id);
    expect(ids({ churchId: 'church-2', status: '', year: '', reason: '' })).toEqual(['c']);
    expect(ids({ churchId: '', status: 'pre-approved', year: '2026', reason: '' })).toEqual(['a']);
    expect(ids({ churchId: '', status: '', year: '', reason: 'membership' })).toEqual(['b']);
    expect(donationYears(donations)).toEqual(['2026', '2025']);
  });
});

// ─── transport refunds and outstanding amounts ────────────────────────────────

function transfer(id: string, amount: number, overrides: Partial<SacramentTransaction> = {}): SacramentTransaction {
  return {
    id,
    itemId: 'item-1',
    stockId: 's-europe',
    type: 'exit',
    date: '2026-11-02',
    quantity: amount / 100,
    destinationStockId: 's-roma',
    destinationStockName: 'Roma',
    transferEntryId: `${id}-in`,
    reimbursement: { churchId: 'church-1', churchName: 'Stella Azzurra', quantity: amount / 100, unit: 'L', rate: 100, amount },
    ...overrides
  };
}

function work(id: string, overrides: Partial<Work> = {}): Work {
  return {
    id,
    churchId: 'church-1',
    churchName: 'Stella Azzurra',
    date: '2026-06-21',
    workTypeId: 'concentracao',
    workTypeLabel: 'Concentração',
    officialCalendar: true,
    attendees: { total: 20, initiated: 10 },
    contributions: { collected: 400 },
    icefluQuota: { category: 'iceflu', sharePercent: 50, memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25 },
    reviewStatus: 'pre-approved',
    ...overrides
  } as Work;
}

describe('transport refunds', () => {
  const transfers = [transfer('tx-1', 200), transfer('tx-2', 150), transfer('tx-3', 300, {
    reimbursement: { churchId: 'church-2', quantity: 3, unit: 'L', rate: 100, amount: 300 }
  })];

  it('leaves a transfer outstanding until one of the church\'s transport donations names it', () => {
    const paid = makeDonation({ id: 'd-t', reason: 'transport', referenceYear: undefined, transportMovementIds: ['tx-1'] });
    expect(pendingTransfers(transfers, [], 'church-1').map(t => t.id)).toEqual(['tx-1', 'tx-2']);
    expect(pendingTransfers(transfers, [paid], 'church-1').map(t => t.id)).toEqual(['tx-2']);
    // Another church's donation, or another reason, settles nothing.
    expect(pendingTransfers(transfers, [{ ...paid, churchId: 'church-2' }], 'church-1').map(t => t.id)).toEqual(['tx-1', 'tx-2']);
    expect(pendingTransfers(transfers, [{ ...paid, reason: 'amazon' }], 'church-1').map(t => t.id)).toEqual(['tx-1', 'tx-2']);
  });

  it('offers the outstanding transfers plus those the donation already names, and sums them', () => {
    const pending = [transfers[1]];
    expect(selectableTransfers(pending, transfers, ['tx-1']).map(t => t.id)).toEqual(['tx-1', 'tx-2']);
    expect(selectedRefundTotal(transfers, ['tx-1', 'tx-2'])).toBe(350);
  });

  it('fills the amount with the sum, unless it was typed by hand', () => {
    expect(amountAfterTransferChange('', 0, 350, 'it')).toBe('350,00');
    expect(amountAfterTransferChange('200,00', 200, 350, 'it')).toBe('350,00');
    expect(amountAfterTransferChange('180', 200, 350, 'it')).toBe('180');
    expect(amountAfterTransferChange('350.00', 350, 0, 'en')).toBe('');
  });

  it('describes a transfer in one line', () => {
    expect(describeTransfer(transfers[0], 'en', 'en-US')).toBe('Nov/02/2026 · 2.00 L → Roma · €200.00');
  });
});

describe('outstanding work contributions', () => {
  // 20 people, 10 ICEFLU members, official calendar: max(50% × 400, 10 × €0 + 10 × €25) = €250.
  const works = [
    work('w-1'),
    work('w-2', { date: '2025-05-01', contributions: { collected: 100 } } as Partial<Work>),
    // Not counted: before church categories, another year, another church, a non-ICEFLU church.
    work('w-legacy', { icefluQuota: { category: 'legacy', sharePercent: 50, memberRate: 20, visitorRate: 25 } }),
    work('w-old', { date: '2024-05-01' }),
    work('w-other', { churchId: 'church-2' }),
    work('w-non', { icefluQuota: { category: 'other' } })
  ];

  it('is the share of the year\'s works less the Amazon donations naming that year, never below zero', () => {
    const paid = [makeDonation({ amount: 100, referenceYear: 2026 }), makeDonation({ id: 'd2', amount: 500, referenceYear: 2025 })];
    expect(yearBalance(works, paid, 'church-1', 2026)).toEqual({ year: 2026, due: 250, paid: 100, outstanding: 150 });
    expect(yearBalance(works, paid, 'church-1', 2025)).toEqual({ year: 2025, due: 250, paid: 500, outstanding: 0 });
  });

  it('adds up a church\'s transport and its two years', () => {
    const balance = churchBalance({
      church: { id: 'church-1', name: 'Stella Azzurra' },
      works,
      donations: [makeDonation({ amount: 100, referenceYear: 2026 })],
      transfers: [transfer('tx-1', 200)],
      today: '2026-12-11'
    });
    expect(balance).toMatchObject({ transportOutstanding: 200, worksOutstanding: 400 });
    expect(balance.years.map(year => year.year)).toEqual([2025, 2026]);
  });

  it('shows admins only the churches with something to show', () => {
    const args = { works: [], donations: [], transfers: [transfer('tx-1', 200)], today: '2026-12-11' };
    const churches = [{ id: 'church-1', name: 'A' }, { id: 'church-9', name: 'B' }];
    expect(churchBalances({ ...args, churches, onlyActive: true }).map(b => b.churchId)).toEqual(['church-1']);
    expect(churchBalances({ ...args, churches, onlyActive: false })).toHaveLength(2);
  });
});
