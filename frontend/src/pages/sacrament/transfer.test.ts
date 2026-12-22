import { describe, expect, it } from 'vitest';

import { DEFAULT_QUOTA_CATALOG } from '../../lib/icefluQuota';
import { refundForQuantity, stockScopeOf, type SacramentItem, type SacramentStock } from '../../lib/sacrament';
import {
  chargedChurch,
  churchWithoutMailAddress,
  transferMailRecipient,
  destinationChoice,
  destinationStockOptions,
  exitDestinationLabel,
  isDestinationReady,
  movementFields,
  NEW_STOCK_VALUE,
  refundChurches,
  transferEntry,
  transferExit,
  transferredItem,
  transportRefund,
} from './transfer';

const stocks: SacramentStock[] = [
  { id: 's-milano', name: 'Milano', churchIds: ['c1', 'c2'], churchNames: ['Céu do Norte', 'Céu da Estrela'], scope: 'local' },
  { id: 's-roma', name: 'Roma', churchIds: ['c3'], churchNames: ['Céu da Lua'], scope: 'local' },
  { id: 's-torino', name: 'Torino', scope: 'local' },
];

const source: SacramentItem = {
  id: 'item-1',
  stockId: 's-roma',
  degree: '4-5',
  concentration: '2x1',
  form: 'liquid',
  originChurchId: 'mapia',
  originChurchName: 'Céu do Mapiá',
  responsiblePerson: 'Maria Rosa',
  feitioDate: '2025-09-15',
  notes: 'cassa 3',
};

const fields = { date: '2026-12-01', quantity: 5, missionaryName: 'João', notes: undefined };

describe('destinationStockOptions', () => {
  it('offers every other stock, naming the churches it serves', () => {
    expect(destinationStockOptions(stocks, 's-roma')).toEqual([
      { id: 's-milano', label: 'Milano (Céu do Norte, Céu da Estrela)' },
      { id: 's-torino', label: 'Torino' },
    ]);
  });
});

describe('destinationChoice', () => {
  const blank = { name: '', location: '', scope: 'local' as const, churchIds: [], churchNames: [] };

  it('reads no destination, an existing stock, or a stock to create', () => {
    expect(destinationChoice('', stocks, blank)).toEqual({ kind: 'none' });
    expect(destinationChoice('s-milano', stocks, blank)).toEqual({ kind: 'stock', stockId: 's-milano', stockName: 'Milano' });
    expect(destinationChoice(NEW_STOCK_VALUE, stocks, { name: ' Bologna ', location: ' ', scope: 'local', churchIds: ['c9'], churchNames: ['Céu de Trieste'] })).toEqual({
      kind: 'new', name: 'Bologna', location: undefined, scope: 'local', churchIds: ['c9'], churchNames: ['Céu de Trieste'],
    });
  });

  it('treats a stock that no longer exists as no destination', () => {
    expect(destinationChoice('s-gone', stocks, blank)).toEqual({ kind: 'none' });
  });

  it('needs a name before a new stock can be saved', () => {
    expect(isDestinationReady(destinationChoice(NEW_STOCK_VALUE, stocks, blank))).toBe(false);
    expect(isDestinationReady(destinationChoice(NEW_STOCK_VALUE, stocks, { ...blank, name: 'Bologna' }))).toBe(true);
    expect(isDestinationReady({ kind: 'none' })).toBe(true);
  });
});

describe('movementFields', () => {
  it('parses the quantity and drops blank text', () => {
    expect(movementFields({ date: '2026-12-01', quantity: '2.5', missionary: ' ', notes: ' ok ' })).toEqual({
      date: '2026-12-01', quantity: 2.5, missionaryName: undefined, notes: 'ok',
    });
  });

  it('reads a decimal comma as a point, so 2,5 L stays 2.5 and does not become 25', () => {
    expect(movementFields({ date: '2026-12-01', quantity: '2,5', missionary: '', notes: '' }).quantity).toBe(2.5);
  });
});

describe('a transfer', () => {
  const ids = { itemId: 'item-new', exitId: 'tx-exit', entryId: 'tx-entry' };
  const destination = { stockId: 's-milano', stockName: 'Milano' };

  it('creates a batch in the destination with the source batch\'s details and provenance', () => {
    expect(transferredItem(source, 'Roma', 's-milano')).toEqual({
      stockId: 's-milano',
      degree: '4-5',
      concentration: '2x1',
      form: 'liquid',
      originChurchId: 'mapia',
      originChurchName: 'Céu do Mapiá',
      responsiblePerson: 'Maria Rosa',
      feitioDate: '2025-09-15',
      feitioDateEnd: undefined,
      notes: '',
      sourceStockId: 's-roma',
      sourceStockName: 'Roma',
      sourceItemId: 'item-1',
    });
  });

  it('pairs an exit here with an entry of the same quantity there', () => {
    const exit = transferExit(source, fields, destination, ids, 'felix');
    const entry = transferEntry(destination, fields, ids, { stockId: 's-roma', stockName: 'Roma' }, 'felix');
    expect(exit).toMatchObject({
      itemId: 'item-1', stockId: 's-roma', type: 'exit', quantity: 5, date: '2026-12-01',
      destinationStockId: 's-milano', destinationStockName: 'Milano', transferItemId: 'item-new', transferEntryId: 'tx-entry', createdBy: 'felix',
    });
    expect(entry).toMatchObject({
      itemId: 'item-new', stockId: 's-milano', type: 'entry', quantity: 5, date: '2026-12-01',
      sourceStockId: 's-roma', sourceStockName: 'Roma', transferExitId: 'tx-exit', createdBy: 'felix',
    });
    expect(exit).not.toHaveProperty('destinationChurchId');
  });
});

describe('exitDestinationLabel', () => {
  it('prefers the stock and falls back to the church older exits named', () => {
    expect(exitDestinationLabel({ id: 't', itemId: 'i', stockId: 's', type: 'exit', date: '', quantity: 1, destinationStockName: 'Milano' })).toBe('Milano');
    expect(exitDestinationLabel({ id: 't', itemId: 'i', stockId: 's', type: 'exit', date: '', quantity: 1, destinationChurchName: 'Céu da Lua' })).toBe('Céu da Lua');
  });
});

describe('the transport refund', () => {
  const europe: SacramentStock = { id: 's-europe', name: 'Europa', scope: 'european' };
  const all = [europe, { ...stocks[0], scope: 'local' as const }, { ...stocks[1], scope: 'european' as const }, stocks[2]];
  const churches = [{ id: 'c1', name: 'Céu do Norte (renamed)' }];
  const to = (stockId: string) => destinationChoice(stockId, all, { name: '', location: '', scope: 'local', churchIds: [], churchNames: [] });

  it('applies from a European stock to a local one, charging a church the destination serves', () => {
    expect(refundChurches(europe, to('s-milano'), all, churches)).toEqual([
      { id: 'c1', name: 'Céu do Norte (renamed)' },
      { id: 'c2', name: 'Céu da Estrela' },
    ]);
  });

  it('reads a stock saved without a scope, or with an unknown one, as local', () => {
    expect(stockScopeOf(undefined)).toBe('local');
    expect(stockScopeOf('regional')).toBe('local');
    expect(stockScopeOf('local')).toBe('local');
    expect(stockScopeOf('european')).toBe('european');
  });

  it('does not apply between other stocks, or without a destination', () => {
    expect(refundChurches(europe, to('s-roma'), all, churches)).toBeNull();
    expect(refundChurches(europe, { kind: 'none' }, all, churches)).toBeNull();
    expect(refundChurches(all[1], to('s-roma'), all, churches)).toBeNull();
    expect(refundChurches(undefined, to('s-milano'), all, churches)).toBeNull();
  });

  it('applies to a local stock created by the transfer, which may serve no church yet', () => {
    const newStock = { name: 'Bologna', location: '', scope: 'local' as const, churchIds: ['c9'], churchNames: ['Céu de Trieste'] };
    expect(refundChurches(europe, destinationChoice(NEW_STOCK_VALUE, all, newStock), all, churches)).toEqual([{ id: 'c9', name: 'Céu de Trieste' }]);
    expect(refundChurches(europe, destinationChoice(NEW_STOCK_VALUE, all, { ...newStock, churchIds: [], churchNames: [] }), all, churches)).toEqual([]);
    expect(refundChurches(europe, destinationChoice(NEW_STOCK_VALUE, all, { ...newStock, scope: 'european' }), all, churches)).toBeNull();
  });

  it('applies to a local stock that serves no church, which then blocks the transfer', () => {
    expect(refundChurches(europe, to('s-torino'), all, churches)).toEqual([]);
  });

  it('names the charged church when its record has no address to send the confirmation to', () => {
    const refund = { churchId: 'c1', churchName: 'Céu do Norte', quantity: 2, unit: 'L' as const, rate: 100, amount: 200 };
    const withEmail = [{ id: 'c1', name: 'Céu do Norte (renamed)', leaderEmail: 'lider@example.org' }];
    expect(churchWithoutMailAddress(refund, withEmail)).toBeUndefined();
    // The church's own email stands in for a missing leader email.
    expect(churchWithoutMailAddress(refund, [{ id: 'c1', name: 'Céu do Norte', churchEmail: 'igreja@example.org' }])).toBeUndefined();
    expect(churchWithoutMailAddress(refund, [{ ...withEmail[0], leaderEmail: '  ' }])).toEqual({ id: 'c1', name: 'Céu do Norte (renamed)' });
    expect(churchWithoutMailAddress(refund, [{ id: 'c1', name: 'Céu do Norte (renamed)', churchEmail: ' ' }])).toEqual({ id: 'c1', name: 'Céu do Norte (renamed)' });
    // A church missing from the list is named as the refund recorded it.
    expect(churchWithoutMailAddress(refund, [])).toEqual({ id: 'c1', name: 'Céu do Norte' });
    // No refund: not European to local, so no confirmation is due.
    expect(churchWithoutMailAddress(undefined, [])).toBeUndefined();
  });

  it('sends the confirmation to the leader, or else to the church', () => {
    expect(transferMailRecipient({ leaderEmail: ' lider@example.org ', churchEmail: 'igreja@example.org' }))
      .toEqual({ email: 'lider@example.org', to: 'leader' });
    expect(transferMailRecipient({ leaderEmail: '', churchEmail: 'igreja@example.org' }))
      .toEqual({ email: 'igreja@example.org', to: 'church' });
    expect(transferMailRecipient({})).toBeUndefined();
    expect(transferMailRecipient(undefined)).toBeUndefined();
  });

  it('charges the church picked, or the only one', () => {
    const two = [{ id: 'c1', name: 'A' }, { id: 'c2', name: 'B' }];
    expect(chargedChurch(two, 'c2')).toEqual({ id: 'c2', name: 'B' });
    expect(chargedChurch(two, '')).toBeUndefined();
    expect(chargedChurch([two[0]], '')).toEqual(two[0]);
    expect(chargedChurch([], '')).toBeUndefined();
  });

  it('is the quantity times the rate for the batch\'s form', () => {
    const rates = DEFAULT_QUOTA_CATALOG.transport;
    expect(transportRefund({ id: 'c1', name: 'A' }, 2.5, 'liquid', rates)).toEqual({
      churchId: 'c1', churchName: 'A', quantity: 2.5, unit: 'L', rate: 100, amount: 250,
    });
    expect(transportRefund({ id: 'c1', name: 'A' }, 0.333, 'gel', rates)).toMatchObject({ unit: 'kg', rate: 200, amount: 66.6 });
  });

  it('follows a corrected quantity at the rate it was booked with', () => {
    const refund = transportRefund({ id: 'c1', name: 'A' }, 2, 'liquid', { litreRate: 90, gelKgRate: 200 });
    expect(refundForQuantity(refund, 1.5)).toEqual({ ...refund, quantity: 1.5, amount: 135 });
  });

  it('rides on the transfer\'s exit', () => {
    const refund = transportRefund({ id: 'c1', name: 'A' }, 5, 'liquid', DEFAULT_QUOTA_CATALOG.transport);
    const exit = transferExit(source, fields, { stockId: 's-milano', stockName: 'Milano' }, { itemId: 'i', entryId: 'e' }, 'felix', refund);
    expect(exit.reimbursement).toEqual(refund);
  });
});
