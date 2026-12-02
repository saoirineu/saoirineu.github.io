import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

import { db } from './firebase';
import {
  asOptionalNumber,
  asOptionalString,
  asOptionalTimestamp,
  asRecord,
  asStringArray,
  removeUndefinedDeep,
} from './firestoreData';

export type SacramentForm = 'liquid' | 'gel';
export type TransactionType = 'entry' | 'exit';

export type SacramentStock = {
  id: string;
  name: string;
  location?: string;
  notes?: string;
  /** The churches this stock serves: their managers draw Daime from it when recording works. */
  churchIds?: string[];
  churchNames?: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
};

export type SacramentItem = {
  id: string;
  stockId: string;
  degree: string;
  concentration?: string;
  form: SacramentForm;
  originChurchId?: string;
  originChurchName?: string;
  responsiblePerson?: string;
  feitioDate?: string;
  feitioDateEnd?: string;
  notes?: string;
  /** Set on a batch created by a transfer: the stock and batch the Daime came from. */
  sourceStockId?: string;
  sourceStockName?: string;
  sourceItemId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
};

export type SacramentTransaction = {
  id: string;
  itemId: string;
  stockId: string;
  type: TransactionType;
  date: string;
  missionaryName?: string;
  destinationChurchId?: string;
  destinationChurchName?: string;
  quantity: number;
  notes?: string;
  createdBy?: string;
  createdAt?: Timestamp;
  /** Set on exits booked by onWorkSacramentChange for a recorded work; edited through the work. */
  workId?: string;
  /**
   * A transfer between stocks is an exit here plus a new batch with one entry in the
   * destination stock, written together (writeTransfer). The exit names where it went and
   * the batch and entry it created; the entry names where it came from and its exit.
   */
  destinationStockId?: string;
  destinationStockName?: string;
  transferItemId?: string;
  transferEntryId?: string;
  sourceStockId?: string;
  sourceStockName?: string;
  transferExitId?: string;
};

const stocksRef = collection(db, 'sacramentStocks');
const itemsRef = collection(db, 'sacramentItems');
const transactionsRef = collection(db, 'sacramentTransactions');

function mapStock(id: string, value: unknown): SacramentStock {
  const data = asRecord(value);
  return {
    id,
    name: asOptionalString(data.name) ?? '',
    location: asOptionalString(data.location),
    notes: asOptionalString(data.notes),
    churchIds: asStringArray(data.churchIds),
    churchNames: asStringArray(data.churchNames),
    createdAt: asOptionalTimestamp(data.createdAt) ?? undefined,
    updatedAt: asOptionalTimestamp(data.updatedAt) ?? undefined,
  };
}

function mapItem(id: string, value: unknown): SacramentItem {
  const data = asRecord(value);
  return {
    id,
    stockId: asOptionalString(data.stockId) ?? '',
    degree: asOptionalString(data.degree) ?? '',
    concentration: asOptionalString(data.concentration),
    form: data.form === 'gel' ? 'gel' : 'liquid',
    originChurchId: asOptionalString(data.originChurchId),
    originChurchName: asOptionalString(data.originChurchName),
    responsiblePerson: asOptionalString(data.responsiblePerson),
    feitioDate: asOptionalString(data.feitioDate),
    feitioDateEnd: asOptionalString(data.feitioDateEnd),
    notes: asOptionalString(data.notes),
    sourceStockId: asOptionalString(data.sourceStockId),
    sourceStockName: asOptionalString(data.sourceStockName),
    sourceItemId: asOptionalString(data.sourceItemId),
    createdAt: asOptionalTimestamp(data.createdAt) ?? undefined,
    updatedAt: asOptionalTimestamp(data.updatedAt) ?? undefined,
  };
}

function mapTransaction(id: string, value: unknown): SacramentTransaction {
  const data = asRecord(value);
  return {
    id,
    itemId: asOptionalString(data.itemId) ?? '',
    stockId: asOptionalString(data.stockId) ?? '',
    type: data.type === 'exit' ? 'exit' : 'entry',
    date: asOptionalString(data.date) ?? '',
    missionaryName: asOptionalString(data.missionaryName),
    destinationChurchId: asOptionalString(data.destinationChurchId),
    destinationChurchName: asOptionalString(data.destinationChurchName),
    quantity: asOptionalNumber(data.quantity) ?? 0,
    notes: asOptionalString(data.notes),
    createdBy: asOptionalString(data.createdBy),
    createdAt: asOptionalTimestamp(data.createdAt) ?? undefined,
    workId: asOptionalString(data.workId),
    destinationStockId: asOptionalString(data.destinationStockId),
    destinationStockName: asOptionalString(data.destinationStockName),
    transferItemId: asOptionalString(data.transferItemId),
    transferEntryId: asOptionalString(data.transferEntryId),
    sourceStockId: asOptionalString(data.sourceStockId),
    sourceStockName: asOptionalString(data.sourceStockName),
    transferExitId: asOptionalString(data.transferExitId),
  };
}

export async function fetchStocks(): Promise<SacramentStock[]> {
  const snap = await getDocs(stocksRef);
  return snap.docs
    .map(d => mapStock(d.id, d.data()))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createStock(data: Omit<SacramentStock, 'id'>): Promise<string> {
  const ref = await addDoc(
    stocksRef,
    removeUndefinedDeep({
      name: data.name,
      location: data.location,
      notes: data.notes,
      churchIds: data.churchIds?.length ? data.churchIds : undefined,
      churchNames: data.churchIds?.length ? data.churchNames : undefined,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );
  return ref.id;
}

export async function updateStock(
  id: string,
  data: Partial<Omit<SacramentStock, 'id'>>,
): Promise<void> {
  // An empty list unlinks the stock from every church; undefined leaves the links as they are.
  const unlink = data.churchIds?.length === 0;
  await updateDoc(doc(stocksRef, id), removeUndefinedDeep({
    ...data,
    churchIds: unlink ? deleteField() : data.churchIds,
    churchNames: unlink ? deleteField() : data.churchNames,
    updatedAt: serverTimestamp(),
  }));
}

export async function fetchItems(stockId: string): Promise<SacramentItem[]> {
  const snap = await getDocs(
    query(itemsRef, where('stockId', '==', stockId)),
  );
  const items = snap.docs.map(d => mapItem(d.id, d.data()));
  return items.sort((a, b) => (b.feitioDate ?? '').localeCompare(a.feitioDate ?? ''));
}

export async function createItem(data: Omit<SacramentItem, 'id'>): Promise<string> {
  const ref = await addDoc(
    itemsRef,
    removeUndefinedDeep({
      stockId: data.stockId,
      degree: data.degree,
      concentration: data.concentration,
      form: data.form,
      originChurchId: data.originChurchId,
      originChurchName: data.originChurchName,
      responsiblePerson: data.responsiblePerson,
      feitioDate: data.feitioDate,
      feitioDateEnd: data.feitioDateEnd,
      notes: data.notes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );
  return ref.id;
}

export async function updateItem(
  id: string,
  data: Partial<Omit<SacramentItem, 'id'>>,
): Promise<void> {
  await updateDoc(doc(itemsRef, id), removeUndefinedDeep({ ...data, updatedAt: serverTimestamp() }));
}

/**
 * Refuses to delete a batch or stock whose Daime a work record used: the record would keep
 * pointing at it, and the work's movement belongs to onWorkSacramentChange (the rules refuse
 * to let a client delete it). Checked before deleting anything, so nothing is half-removed.
 */
export class SacramentInUseError extends Error {
  /** 'work': a work record used it; 'transfer': Daime moved to or from another stock through it. */
  readonly reason: 'work' | 'transfer';

  constructor(reason: 'work' | 'transfer') {
    super(reason === 'work' ? 'Used by work records.' : 'Part of a transfer between stocks.');
    this.name = 'SacramentInUseError';
    this.reason = reason;
  }
}

async function movementsOfItems(itemIds: string[]) {
  const snaps = await Promise.all(itemIds.map(itemId => getDocs(query(transactionsRef, where('itemId', '==', itemId)))));
  const movements = snaps.flatMap(snap => snap.docs);
  if (movements.some(movement => asOptionalString(movement.data().workId))) throw new SacramentInUseError('work');
  // A transfer is undone from its exit (deleteTransfer), which keeps both stocks consistent.
  if (movements.some(movement => {
    const data = movement.data();
    return asOptionalString(data.transferEntryId) || asOptionalString(data.transferExitId);
  })) throw new SacramentInUseError('transfer');
  return movements;
}

export async function deleteItem(id: string): Promise<void> {
  // cascade: remove all transactions for this item first
  const movements = await movementsOfItems([id]);
  await Promise.all(movements.map(d => deleteDoc(d.ref)));
  await deleteDoc(doc(itemsRef, id));
}

export async function deleteStock(id: string): Promise<void> {
  // cascade: remove all items (and their transactions) for this stock first
  const itemSnap = await getDocs(query(itemsRef, where('stockId', '==', id)));
  const movements = await movementsOfItems(itemSnap.docs.map(itemDoc => itemDoc.id));
  await Promise.all(movements.map(d => deleteDoc(d.ref)));
  await Promise.all(itemSnap.docs.map(itemDoc => deleteDoc(itemDoc.ref)));
  await deleteDoc(doc(stocksRef, id));
}

export async function fetchTransactions(itemId: string): Promise<SacramentTransaction[]> {
  const snap = await getDocs(
    query(transactionsRef, where('itemId', '==', itemId)),
  );
  const txs = snap.docs.map(d => mapTransaction(d.id, d.data()));
  return txs.sort((a, b) => b.date.localeCompare(a.date));
}

export async function fetchTransactionsByStock(stockId: string): Promise<SacramentTransaction[]> {
  const snap = await getDocs(
    query(transactionsRef, where('stockId', '==', stockId)),
  );
  const txs = snap.docs.map(d => mapTransaction(d.id, d.data()));
  return txs.sort((a, b) => b.date.localeCompare(a.date));
}

export async function createTransaction(
  data: Omit<SacramentTransaction, 'id'>,
): Promise<string> {
  const ref = await addDoc(
    transactionsRef,
    removeUndefinedDeep({
      itemId: data.itemId,
      stockId: data.stockId,
      type: data.type,
      date: data.date,
      missionaryName: data.missionaryName,
      destinationChurchId: data.destinationChurchId,
      destinationChurchName: data.destinationChurchName,
      quantity: data.quantity,
      notes: data.notes,
      createdBy: data.createdBy,
      createdAt: serverTimestamp(),
    }),
  );
  return ref.id;
}

export function computeCurrentQuantity(transactions: SacramentTransaction[]): number {
  return transactions.reduce(
    (acc, t) => (t.type === 'entry' ? acc + t.quantity : acc - t.quantity),
    0,
  );
}

export async function updateTransaction(
  id: string,
  data: Partial<Omit<SacramentTransaction, 'id' | 'createdBy' | 'createdAt'>>,
): Promise<void> {
  await updateDoc(doc(transactionsRef, id), removeUndefinedDeep({ ...data }));
}

export async function deleteTransaction(id: string): Promise<void> {
  await deleteDoc(doc(transactionsRef, id));
}

// ─── transfers between stocks ──────────────────────────────────────────────────

/** Fresh document ids, so a transfer's documents can name each other before they are written. */
export function newTransferIds() {
  return {
    stockId: doc(stocksRef).id,
    itemId: doc(itemsRef).id,
    exitId: doc(transactionsRef).id,
    entryId: doc(transactionsRef).id,
  };
}

export type TransferWrite = {
  /** A stock created for this transfer, in the same write. */
  newStock?: { id: string; name: string; location?: string; churchIds?: string[]; churchNames?: string[] };
  itemId: string;
  item: Omit<SacramentItem, 'id'>;
  exitId: string;
  exit: Omit<SacramentTransaction, 'id'>;
  entryId: string;
  entry: Omit<SacramentTransaction, 'id'>;
  /** The exit already exists (a plain exit turned into a transfer): update it instead. */
  updateExistingExit?: boolean;
};

/** Writes a transfer at once, so neither stock ever shows half of it. */
export async function writeTransfer(transfer: TransferWrite): Promise<void> {
  const batch = writeBatch(db);
  if (transfer.newStock) {
    batch.set(doc(stocksRef, transfer.newStock.id), removeUndefinedDeep({
      name: transfer.newStock.name,
      location: transfer.newStock.location,
      notes: '',
      // As createStock: links only when there are some.
      churchIds: transfer.newStock.churchIds?.length ? transfer.newStock.churchIds : undefined,
      churchNames: transfer.newStock.churchIds?.length ? transfer.newStock.churchNames : undefined,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
  }
  batch.set(doc(itemsRef, transfer.itemId), removeUndefinedDeep({
    ...transfer.item,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  if (transfer.updateExistingExit) {
    // Who logged the exit stays as it was; a church named before the transfer gives way to the stock.
    const exit = { ...transfer.exit, createdBy: undefined };
    batch.update(doc(transactionsRef, transfer.exitId), {
      ...removeUndefinedDeep(exit),
      missionaryName: exit.missionaryName ?? deleteField(),
      notes: exit.notes ?? deleteField(),
      destinationChurchId: deleteField(),
      destinationChurchName: deleteField(),
    });
  } else {
    batch.set(doc(transactionsRef, transfer.exitId), removeUndefinedDeep({ ...transfer.exit, createdAt: serverTimestamp() }));
  }
  batch.set(doc(transactionsRef, transfer.entryId), removeUndefinedDeep({ ...transfer.entry, createdAt: serverTimestamp() }));
  await batch.commit();
}

export type MovementFields = { date: string; quantity: number; missionaryName?: string; notes?: string };

/** Corrects a transfer from its exit: the entry in the destination stock follows. */
export async function updateTransfer(exit: SacramentTransaction, fields: MovementFields): Promise<void> {
  if (!exit.transferEntryId) throw new Error('Not a transfer.');
  const update = {
    date: fields.date,
    quantity: fields.quantity,
    missionaryName: fields.missionaryName ?? deleteField(),
    notes: fields.notes ?? deleteField(),
  };
  const batch = writeBatch(db);
  batch.update(doc(transactionsRef, exit.id), update);
  batch.update(doc(transactionsRef, exit.transferEntryId), update);
  await batch.commit();
}

/** Thrown instead of undoing a transfer whose new batch has been used since. */
export class TransferInUseError extends Error {
  constructor() {
    super('The transferred batch has other movements.');
    this.name = 'TransferInUseError';
  }
}

/** Undoes a transfer: its exit, the entry and the batch it created, as long as nothing else used that batch. */
export async function deleteTransfer(exit: SacramentTransaction): Promise<void> {
  if (!exit.transferItemId || !exit.transferEntryId) throw new Error('Not a transfer.');
  const movements = await getDocs(query(transactionsRef, where('itemId', '==', exit.transferItemId)));
  if (movements.docs.some(movement => movement.id !== exit.transferEntryId)) throw new TransferInUseError();
  const batch = writeBatch(db);
  batch.delete(doc(transactionsRef, exit.id));
  batch.delete(doc(transactionsRef, exit.transferEntryId));
  batch.delete(doc(itemsRef, exit.transferItemId));
  await batch.commit();
}
