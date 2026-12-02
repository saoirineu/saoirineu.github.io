import { describe, expect, it } from 'vitest';

import { parseOpenStockIds, withStockOpen } from './openStocks';

describe('parseOpenStockIds', () => {
  it('reads a stored list of ids', () => {
    expect(parseOpenStockIds('["s-1","s-2"]')).toEqual(['s-1', 's-2']);
  });

  it('treats missing, malformed or foreign values as nothing open', () => {
    expect(parseOpenStockIds(null)).toEqual([]);
    expect(parseOpenStockIds('')).toEqual([]);
    expect(parseOpenStockIds('{not json')).toEqual([]);
    expect(parseOpenStockIds('{"s-1":true}')).toEqual([]);
  });

  it('drops entries that are not ids', () => {
    expect(parseOpenStockIds('["s-1",3,null,"s-2"]')).toEqual(['s-1', 's-2']);
  });
});

describe('withStockOpen', () => {
  it('adds a stock once', () => {
    expect(withStockOpen(['s-1'], 's-2', true)).toEqual(['s-1', 's-2']);
    expect(withStockOpen(['s-1', 's-2'], 's-2', true)).toEqual(['s-1', 's-2']);
  });

  it('removes a closed stock and leaves the others', () => {
    expect(withStockOpen(['s-1', 's-2'], 's-1', false)).toEqual(['s-2']);
    expect(withStockOpen(['s-2'], 's-1', false)).toEqual(['s-2']);
  });
});
