import { describe, expect, it } from 'vitest';

import type { SacramentItem, SacramentStock } from '../../lib/sacrament';
import {
  destinationChoice,
  destinationStockOptions,
  exitDestinationLabel,
  isDestinationReady,
  movementFields,
  NEW_STOCK_VALUE,
  transferEntry,
  transferExit,
  transferredItem,
} from './transfer';

const stocks: SacramentStock[] = [
  { id: 's-milano', name: 'Milano', churchIds: ['c1', 'c2'], churchNames: ['Céu do Norte', 'Céu da Estrela'] },
  { id: 's-roma', name: 'Roma', churchIds: ['c3'], churchNames: ['Céu da Lua'] },
  { id: 's-torino', name: 'Torino' },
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
  const blank = { name: '', location: '', churchIds: [], churchNames: [] };

  it('reads no destination, an existing stock, or a stock to create', () => {
    expect(destinationChoice('', stocks, blank)).toEqual({ kind: 'none' });
    expect(destinationChoice('s-milano', stocks, blank)).toEqual({ kind: 'stock', stockId: 's-milano', stockName: 'Milano' });
    expect(destinationChoice(NEW_STOCK_VALUE, stocks, { name: ' Bologna ', location: ' ', churchIds: ['c9'], churchNames: ['Céu de Trieste'] })).toEqual({
      kind: 'new', name: 'Bologna', location: undefined, churchIds: ['c9'], churchNames: ['Céu de Trieste'],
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
