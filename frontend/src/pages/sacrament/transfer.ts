import type { QuotaCatalog } from '../../lib/icefluQuota';
import type {
  MovementFields,
  SacramentItem,
  SacramentStock,
  SacramentTransaction,
  StockScope,
  TransportReimbursement,
} from '../../lib/sacrament';
import type { ChurchInfo } from '../../lib/works';
import { parseDecimal } from '../works/form';
import { linkedChurchNames } from './form';

// Transfers between stocks (from the group's note): an exit's destination is a stock, never
// a church, and saving it books the exit here plus a new batch with a matching entry there.

/** Select value for "create a new stock" in the destination menu. */
export const NEW_STOCK_VALUE = '__new_stock__';

export type DestinationChoice =
  | { kind: 'none' }
  | { kind: 'stock'; stockId: string; stockName: string }
  /** A stock to create, linked to the churches it will serve, like one made with "New stock". */
  | { kind: 'new'; name: string; location?: string; scope: StockScope; churchIds: string[]; churchNames: string[] };

/** The stocks an exit can go to: every stock but its own, with the churches each serves. */
export function destinationStockOptions(stocks: SacramentStock[], sourceStockId: string) {
  return stocks
    .filter(stock => stock.id !== sourceStockId)
    .map(stock => ({
      id: stock.id,
      label: stock.churchNames?.length ? `${stock.name} (${stock.churchNames.join(', ')})` : stock.name,
    }));
}

/** Reads the destination menu: '' is no destination, NEW_STOCK_VALUE a stock to create. */
export function destinationChoice(
  value: string,
  stocks: SacramentStock[],
  newStock: { name: string; location: string; scope: StockScope; churchIds: string[]; churchNames: string[] },
): DestinationChoice {
  if (value === NEW_STOCK_VALUE) {
    return {
      kind: 'new',
      name: newStock.name.trim(),
      location: newStock.location.trim() || undefined,
      scope: newStock.scope,
      churchIds: newStock.churchIds,
      churchNames: newStock.churchNames,
    };
  }
  const stock = stocks.find(candidate => candidate.id === value);
  return stock ? { kind: 'stock', stockId: stock.id, stockName: stock.name } : { kind: 'none' };
}

// ─── transport refund ──────────────────────────────────────────────────────────

type ChurchRef = { id: string; name: string };

/**
 * The churches that can be charged for a transfer's transport: those the destination
 * serves, when Daime goes from a European stock to a local one; null when nothing is due.
 */
export function refundChurches(
  source: SacramentStock | undefined,
  choice: DestinationChoice,
  stocks: SacramentStock[],
  churches: ChurchInfo[],
): ChurchRef[] | null {
  if (source?.scope !== 'european') return null;
  const destination = choice.kind === 'stock'
    ? stocks.find(stock => stock.id === choice.stockId)
    : choice.kind === 'new' ? { scope: choice.scope, churchIds: choice.churchIds, churchNames: choice.churchNames } : undefined;
  if (destination?.scope !== 'local') return null;
  const ids = destination.churchIds ?? [];
  const names = linkedChurchNames(ids, churches, destination.churchNames);
  return ids.map((id, index) => ({ id, name: names[index] }));
}

/** The church charged: the one picked, or the only one the destination serves. */
export function chargedChurch(candidates: ChurchRef[], pickedId: string): ChurchRef | undefined {
  return candidates.find(church => church.id === pickedId) ?? (candidates.length === 1 ? candidates[0] : undefined);
}

/**
 * Where onSacramentTransferEntry sends a transfer's confirmation: the leader's email on the
 * church's record (Chiese), or else the church's own email (requester's note, 2026-12-14).
 * functions/src/transferMail.ts (transferRecipient) chooses the same way.
 */
export function transferMailRecipient(
  church: Pick<ChurchInfo, 'leaderEmail' | 'churchEmail'> | undefined,
): { email: string; to: 'leader' | 'church' } | undefined {
  const leader = church?.leaderEmail?.trim();
  if (leader) return { email: leader, to: 'leader' };
  const own = church?.churchEmail?.trim();
  return own ? { email: own, to: 'church' } : undefined;
}

/**
 * The church a transfer cannot tell: the one charged for the transport, when its record
 * (Chiese) has neither a leader email nor a church email. Only a transfer with a refund
 * (European to local) sends a confirmation, so the others never have one missing.
 */
export function churchWithoutMailAddress(
  refund: TransportReimbursement | undefined,
  churches: ChurchInfo[],
): ChurchRef | undefined {
  if (!refund) return undefined;
  const church = churches.find(candidate => candidate.id === refund.churchId);
  return transferMailRecipient(church) ? undefined : { id: refund.churchId, name: church?.name ?? refund.churchName ?? refund.churchId };
}

/** The refund for a quantity of this batch, at the rates in force. */
export function transportRefund(
  church: ChurchRef,
  quantity: number,
  form: SacramentItem['form'],
  rates: QuotaCatalog['transport'],
): TransportReimbursement {
  const unit = form === 'gel' ? 'kg' : 'L';
  const rate = unit === 'kg' ? rates.gelKgRate : rates.litreRate;
  return { churchId: church.id, churchName: church.name, quantity, unit, rate, amount: Math.round(quantity * rate * 100) / 100 };
}

/** A choice that can be saved: a new stock needs a name. */
export function isDestinationReady(choice: DestinationChoice) {
  return choice.kind !== 'new' || choice.name.length > 0;
}

/** The form's values as stored movement fields; blank optional text is left out. */
export function movementFields(values: { date: string; quantity: string; missionary: string; notes: string }): MovementFields {
  return {
    date: values.date,
    quantity: parseDecimal(values.quantity) ?? 0,
    missionaryName: values.missionary.trim() || undefined,
    notes: values.notes.trim() || undefined,
  };
}

/** The batch a transfer creates in the destination: the source batch's details and where it came from. */
export function transferredItem(source: SacramentItem, sourceStockName: string, destinationStockId: string): Omit<SacramentItem, 'id'> {
  return {
    stockId: destinationStockId,
    degree: source.degree,
    concentration: source.concentration,
    form: source.form,
    originChurchId: source.originChurchId,
    originChurchName: source.originChurchName,
    responsiblePerson: source.responsiblePerson,
    feitioDate: source.feitioDate,
    feitioDateEnd: source.feitioDateEnd,
    notes: '',
    sourceStockId: source.stockId,
    sourceStockName,
    sourceItemId: source.id,
  };
}

type Destination = { stockId: string; stockName: string };

export function transferExit(
  source: SacramentItem,
  fields: MovementFields,
  destination: Destination,
  ids: { itemId: string; entryId: string },
  createdBy: string,
  reimbursement?: TransportReimbursement,
): Omit<SacramentTransaction, 'id'> {
  return {
    itemId: source.id,
    stockId: source.stockId,
    type: 'exit',
    ...fields,
    destinationStockId: destination.stockId,
    destinationStockName: destination.stockName,
    transferItemId: ids.itemId,
    transferEntryId: ids.entryId,
    createdBy,
    reimbursement,
  };
}

export function transferEntry(
  destination: Destination,
  fields: MovementFields,
  ids: { itemId: string; exitId: string },
  source: { stockId: string; stockName: string },
  createdBy: string,
): Omit<SacramentTransaction, 'id'> {
  return {
    itemId: ids.itemId,
    stockId: destination.stockId,
    type: 'entry',
    ...fields,
    sourceStockId: source.stockId,
    sourceStockName: source.stockName,
    transferExitId: ids.exitId,
    createdBy,
  };
}

export const isTransferExit = (tx: SacramentTransaction) => !!tx.transferEntryId;
export const isTransferEntry = (tx: SacramentTransaction) => !!tx.transferExitId;

/** Where an exit went, for display: the stock, or the church older exits named. */
export function exitDestinationLabel(tx: SacramentTransaction) {
  return tx.destinationStockName ?? tx.destinationChurchName;
}
