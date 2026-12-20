import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';

import type { Donation } from '../../lib/donations';
import type { SacramentTransaction } from '../../lib/sacrament';
import { donationsCopyByLocale } from './copy';
import { donationExportRows } from './export';

const copy = donationsCopyByLocale.it;

function makeDonation(overrides: Partial<Donation> = {}): Donation {
  return {
    id: 'd1',
    churchId: 'church-1',
    churchName: 'Stella Azzurra',
    date: '2026-12-10',
    amount: 350.5,
    reason: 'amazon',
    referenceYear: 2026,
    recipient: 'ICEFLU Brasil',
    method: 'bank-transfer',
    receiptPath: 'churches/church-1/donations/d1/receipt-1-bonifico.pdf',
    receiptName: 'bonifico.pdf',
    reviewStatus: 'pre-approved',
    ...overrides
  };
}

const args = { copy, locale: 'it' as const, numberLocale: 'it-IT', transfersById: new Map<string, SacramentTransaction>() };

describe('donations export', () => {
  it('writes one row per donation, with the amount as a number', () => {
    const rows = donationExportRows([makeDonation({ finalizedAt: Timestamp.fromDate(new Date(2026, 11, 17, 9)) })], args);
    expect(rows[0]).toEqual([
      copy.date, copy.church, copy.amount, copy.reason, copy.referenceYear, copy.refunds,
      copy.recipient, copy.method, copy.exportReceipt, copy.exportStatus, copy.sentToTreasurer
    ]);
    expect(rows[1]).toEqual([
      { date: '2026-12-10' },
      'Stella Azzurra',
      { money: 350.5 },
      copy.reasons.amazon,
      2026,
      null,
      'ICEFLU Brasil',
      copy.methods['bank-transfer'],
      'bonifico.pdf',
      copy.preApproved,
      { date: '2026-12-17' }
    ]);
  });

  it('lists the transfers a transport refund settles, and no year', () => {
    const transfer = {
      id: 'tx-1', date: '2026-11-30', quantity: 2, destinationStockName: 'Assisi',
      reimbursement: { churchId: 'church-1', amount: 40, quantity: 2, unit: 'L' }
    } as unknown as SacramentTransaction;
    const rows = donationExportRows(
      [makeDonation({ reason: 'transport', referenceYear: undefined, transportMovementIds: ['tx-1', 'tx-gone'] })],
      { ...args, transfersById: new Map([['tx-1', transfer]]) }
    );
    expect(rows[1][4]).toBeNull();
    expect(String(rows[1][5]).replace(/\u00a0/g, ' ')).toBe('30/nov/2026 · 2.00 L → Assisi · 40,00 €; tx-gone');
    expect(rows[1][10]).toBeNull();
  });
});
