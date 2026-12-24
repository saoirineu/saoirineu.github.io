import { formatIsoDate, formatIsoDatesInText } from '../../lib/dateFormat';
import type { SacramentForm, SacramentItem, SacramentStock, SacramentTransaction, StockScope } from '../../lib/sacrament';
import type { SiteLocale } from '../../lib/siteLocale';
import type { ChurchInfo } from '../../lib/works';
import type { Copy } from './copy';

// ─── style helpers ─────────────────────────────────────────────────────────────

export function inputCls(extra = '') {
  return `rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[color:var(--brand-blue-deep)] ${extra}`;
}

export function labelCls() {
  return 'block text-xs font-medium text-slate-500 mb-0.5';
}

export const ADD_CHURCH_VALUE = '__add_church__';

// ─── date / quantity formatting ────────────────────────────────────────────────

export function toDateInputValue(value?: string) {
  const trimmed = value?.trim();
  if (!trimmed) return '';
  const date = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (date) return date[1];
  const month = trimmed.match(/^(\d{4}-\d{2})$/);
  return month ? `${month[1]}-01` : trimmed;
}

export function formatSacramentDate(value: string | undefined, locale: SiteLocale) {
  return formatIsoDate(toDateInputValue(value), locale);
}

/** The batch's feitio date, or its range, as stored dates; '' when unknown. */
export function feitioDateRange(item: Pick<SacramentItem, 'feitioDate' | 'feitioDateEnd'>) {
  const start = toDateInputValue(item.feitioDate);
  const end = toDateInputValue(item.feitioDateEnd);
  return start && end && start !== end ? `${start} → ${end}` : start || end;
}

export function formatFeitioDate(item: SacramentItem, locale: SiteLocale) {
  return formatIsoDatesInText(feitioDateRange(item), locale) || '—';
}

export function sortDateValue(value?: string) {
  return toDateInputValue(value) || '';
}

export function formatQuantity(value: number, unit: string) {
  return `${value.toFixed(2)} ${unit}`;
}

// ─── balances ──────────────────────────────────────────────────────────────────

export function buildBalanceByItem(transactions: SacramentTransaction[]) {
  return transactions.reduce((balances, tx) => {
    const current = balances.get(tx.itemId) ?? 0;
    balances.set(tx.itemId, current + (tx.type === 'entry' ? tx.quantity : -tx.quantity));
    return balances;
  }, new Map<string, number>());
}

export function getStockSummary(items: SacramentItem[], balanceByItem: Map<string, number>) {
  return items.reduce(
    (summary, item) => {
      const balance = balanceByItem.get(item.id) ?? 0;
      if (item.form === 'gel') {
        summary.kg += balance;
      } else {
        summary.liters += balance;
      }
      return summary;
    },
    { liters: 0, kg: 0 },
  );
}

export function getItemUnit(item: SacramentItem, copy: Copy) {
  return item.form === 'gel' ? copy.kg : copy.liters;
}

// ─── item (batch) form ─────────────────────────────────────────────────────────

export type ItemFormState = {
  degrees: number[];
  concentration: string;
  form: SacramentForm;
  originChurchId: string;
  responsiblePerson: string;
  feitioDate: string;
  notes: string;
};

export const initialItemForm: ItemFormState = {
  degrees: [],
  concentration: '',
  form: 'liquid',
  originChurchId: '',
  responsiblePerson: '',
  feitioDate: '',
  notes: '',
};

export const DEGREE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const CONCENTRATION_OPTIONS = ['1x1', '2x1', '3x1', '4x1', '5x1', '6x1', '7x1', '8x1', '9x1', '10x1'];

export function degreesToString(degrees: number[]): string {
  if (degrees.length === 0) return '';
  const sorted = [...degrees].sort((a, b) => a - b);
  return sorted.join('-');
}

export function degreesFromString(value: string): number[] {
  const seen = new Set<number>();
  value.match(/\d+/g)?.forEach(part => {
    const degree = Number(part);
    if (DEGREE_OPTIONS.includes(degree)) {
      seen.add(degree);
    }
  });
  return [...seen].sort((a, b) => a - b);
}

export function itemToItemForm(item: SacramentItem): ItemFormState {
  return {
    degrees: degreesFromString(item.degree),
    concentration: item.form === 'gel' ? 'gel' : item.concentration ?? '',
    form: item.form,
    originChurchId: item.originChurchId ?? '',
    responsiblePerson: item.responsiblePerson ?? '',
    feitioDate: toDateInputValue(item.feitioDate),
    notes: item.notes ?? '',
  };
}

/**
 * A batch as the form leaves it: a field it emptied is there but undefined, and updateItem()
 * removes it. What the form does not show is left out, so that a save does not remove it.
 */
export function buildItemPayload(itemForm: ItemFormState, stockId: string, churches: ChurchInfo[]): Omit<SacramentItem, 'id'> {
  const church = churches.find(c => c.id === itemForm.originChurchId);
  const form = itemForm.concentration === 'gel' ? 'gel' : itemForm.form;
  const concentration = form === 'gel'
    ? undefined
    : itemForm.concentration || undefined;

  return {
    stockId,
    degree: degreesToString(itemForm.degrees),
    concentration,
    form,
    originChurchId: itemForm.originChurchId || undefined,
    // A church that is not in the list keeps the name saved with the batch.
    ...(church || !itemForm.originChurchId ? { originChurchName: church?.name } : {}),
    responsiblePerson: itemForm.responsiblePerson || undefined,
    feitioDate: itemForm.feitioDate || undefined,
    // The form shows only the start of the feitio: without it, the end goes too.
    ...(itemForm.feitioDate ? {} : { feitioDateEnd: undefined }),
    notes: itemForm.notes.trim(),
  };
}

export type SetItemField = <K extends keyof ItemFormState>(key: K, value: ItemFormState[K]) => void;

// ─── stock form ────────────────────────────────────────────────────────────────

export type StockFormState = { name: string; location: string; notes: string; churchIds: string[]; scope: StockScope };
export const initialStockForm: StockFormState = { name: '', location: '', notes: '', churchIds: [], scope: 'local' };

export function stockScopeLabel(copy: Copy, scope: StockScope) {
  return scope === 'european' ? copy.scopeEuropean : copy.scopeLocal;
}

export function stockToStockForm(stock: SacramentStock): StockFormState {
  return { name: stock.name, location: stock.location ?? '', notes: stock.notes ?? '', churchIds: stock.churchIds ?? [], scope: stock.scope };
}

/** Church options for linking a stock, with city/country to tell same-named churches apart. */
export function churchLinkOptions(churches: ChurchInfo[]) {
  return churches
    .map(church => ({ id: church.id, name: church.name, detail: [church.city, church.country].filter(Boolean).join(', ') }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.detail.localeCompare(b.detail));
}

/**
 * The stocks the page lists: custodians and admins see every stock, a church manager only
 * those linked to the church they manage.
 */
export function visibleStocks(stocks: SacramentStock[], access: { all: boolean; churchIds: readonly string[] }) {
  if (access.all) return stocks;
  return stocks.filter(stock => stock.churchIds?.some(id => access.churchIds.includes(id)));
}

/** Names for the linked ids, in the order they were ticked, falling back to the stored names. */
export function linkedChurchNames(churchIds: string[], churches: ChurchInfo[], storedNames: string[] = []) {
  return churchIds.map((id, index) => churches.find(church => church.id === id)?.name ?? storedNames[index] ?? id);
}

// ─── batch sorting ─────────────────────────────────────────────────────────────

export type BatchSortKey = 'casa' | 'date' | 'responsible' | 'degree' | 'concentration' | 'balance';
export type BatchSort = { key: BatchSortKey; direction: 'asc' | 'desc' };

export function sortText(value?: string) {
  return (value ?? '').trim().toLocaleLowerCase();
}

export function firstDegreeNumber(item: SacramentItem) {
  const match = item.degree.match(/\d+/);
  return match ? Number(match[0]) : 0;
}

export function compareBatchItems(a: SacramentItem, b: SacramentItem, sort: BatchSort, balanceByItem: Map<string, number>) {
  let result = 0;

  switch (sort.key) {
    case 'casa':
      result = sortText(a.originChurchName).localeCompare(sortText(b.originChurchName));
      break;
    case 'date':
      result = sortDateValue(a.feitioDate).localeCompare(sortDateValue(b.feitioDate));
      break;
    case 'responsible':
      result = sortText(a.responsiblePerson).localeCompare(sortText(b.responsiblePerson));
      break;
    case 'degree':
      result = firstDegreeNumber(a) - firstDegreeNumber(b);
      break;
    case 'concentration':
      result = sortText(a.concentration ?? a.form).localeCompare(sortText(b.concentration ?? b.form));
      break;
    case 'balance':
      result = (balanceByItem.get(a.id) ?? 0) - (balanceByItem.get(b.id) ?? 0);
      break;
  }

  if (result === 0) {
    result = a.id.localeCompare(b.id);
  }

  return sort.direction === 'asc' ? result : -result;
}
