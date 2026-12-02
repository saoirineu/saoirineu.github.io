import type { MovementFields, SacramentItem, SacramentStock, SacramentTransaction } from '../../lib/sacrament';

// Transfers between stocks (from the group's note): an exit's destination is a stock, never
// a church, and saving it books the exit here plus a new batch with a matching entry there.

/** Select value for "create a new stock" in the destination menu. */
export const NEW_STOCK_VALUE = '__new_stock__';

export type DestinationChoice =
  | { kind: 'none' }
  | { kind: 'stock'; stockId: string; stockName: string }
  /** A stock to create, linked to the churches it will serve, like one made with "New stock". */
  | { kind: 'new'; name: string; location?: string; churchIds: string[]; churchNames: string[] };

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
  newStock: { name: string; location: string; churchIds: string[]; churchNames: string[] },
): DestinationChoice {
  if (value === NEW_STOCK_VALUE) {
    return {
      kind: 'new',
      name: newStock.name.trim(),
      location: newStock.location.trim() || undefined,
      churchIds: newStock.churchIds,
      churchNames: newStock.churchNames,
    };
  }
  const stock = stocks.find(candidate => candidate.id === value);
  return stock ? { kind: 'stock', stockId: stock.id, stockName: stock.name } : { kind: 'none' };
}

/** A choice that can be saved: a new stock needs a name. */
export function isDestinationReady(choice: DestinationChoice) {
  return choice.kind !== 'new' || choice.name.length > 0;
}

/** The form's values as stored movement fields; blank optional text is left out. */
export function movementFields(values: { date: string; quantity: string; missionary: string; notes: string }): MovementFields {
  return {
    date: values.date,
    quantity: parseFloat(values.quantity) || 0,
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
