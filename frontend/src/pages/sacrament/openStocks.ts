// Which stocks have their batch list open, remembered per browser. A convenience only:
// storage can be missing or refuse access (private windows, blocked site data), and then
// every list simply starts closed.

export const openStocksStorageKey = 'saoirineu-sacrament-open-stocks';

export function parseOpenStockIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function withStockOpen(ids: string[], stockId: string, open: boolean): string[] {
  const rest = ids.filter(id => id !== stockId);
  return open ? [...rest, stockId] : rest;
}

export function isStockOpen(stockId: string): boolean {
  try {
    return parseOpenStockIds(window.localStorage.getItem(openStocksStorageKey)).includes(stockId);
  } catch {
    return false;
  }
}

export function rememberStockOpen(stockId: string, open: boolean) {
  try {
    // Read afresh: other stock cards on the page write to the same list.
    const ids = parseOpenStockIds(window.localStorage.getItem(openStocksStorageKey));
    window.localStorage.setItem(openStocksStorageKey, JSON.stringify(withStockOpen(ids, stockId, open)));
  } catch {
    // Not remembered this time; the toggle itself still works.
  }
}
