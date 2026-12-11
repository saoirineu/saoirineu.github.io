// Server-side stock accounting for recorded works (trabalhos).
//
// A church manager records a work and the Daime batches it used. The Sacrament
// ledger (sacramentTransactions) stays writable only by custodians, so the exit
// movements are not written by the browser: this module derives them from the work
// document, and onWorkSacramentChange writes them with the admin SDK.
//
// Since 2026-12-11 a work can use several batches (`sacraments`: firestore.rules allows
// two); older records name a single `sacrament`. Each batch gets its movement at a
// deterministic id, by its position in the list (work-{workId} for the first, as
// before, then work-{workId}-2, and so on), so a retry or a re-edit
// overwrites the same documents instead of booking the Daime twice.
//
// Pure, so it is testable without a Firestore harness.

export type WorkExitTransaction = {
  itemId: string;
  stockId: string;
  type: 'exit';
  date: string;
  destinationChurchId: string;
  destinationChurchName: string;
  quantity: number;
  notes: string;
  workId: string;
  createdBy: string;
};

/** The id of the movement for the batch at `index` in the work's list. */
export function workExitTransactionId(workId: string, index = 0): string {
  return index === 0 ? `work-${workId}` : `work-${workId}-${index + 1}`;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The batches a work names: its `sacraments` list, or the single `sacrament` of an older record. */
function workSacraments(work: Record<string, unknown>): unknown[] {
  if (Array.isArray(work.sacraments)) return work.sacraments;
  return work.sacrament === undefined || work.sacrament === null ? [] : [work.sacrament];
}

/**
 * The exit movements a work should have in the ledger, by movement id: none when the
 * work was deleted, and none for a batch without a usable batch id, stock and quantity.
 */
export function workExitTransactions(
  workId: string,
  work: Record<string, unknown> | undefined
): Map<string, WorkExitTransaction> {
  const movements = new Map<string, WorkExitTransaction>();
  if (!work) return movements;

  const churchName = text(work.churchName);
  const label = text(work.workTypeOther) || text(work.workTypeLabel) || text(work.workTypeId);

  workSacraments(work).forEach((entry, index) => {
    if (!isRecord(entry)) return;
    const itemId = text(entry.itemId);
    const stockId = text(entry.stockId);
    const quantity = entry.quantity;
    if (!itemId || !stockId || typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) return;

    movements.set(workExitTransactionId(workId, index), {
      itemId,
      stockId,
      type: 'exit',
      date: text(work.date),
      destinationChurchId: text(work.churchId),
      destinationChurchName: churchName,
      quantity,
      notes: churchName ? `Trabalho: ${label} (${churchName})` : `Trabalho: ${label}`,
      workId,
      createdBy: text(work.createdBy)
    });
  });
  return movements;
}

/** True when both describe the same movement, so the write can be skipped. */
export function sameWorkExit(a: WorkExitTransaction | null, b: WorkExitTransaction | null): boolean {
  if (a === null || b === null) return a === b;
  return (Object.keys(a) as (keyof WorkExitTransaction)[]).every(key => a[key] === b[key]);
}

/** What to write after a work changed: the movements to (re)write, and those to remove. */
export function workExitChanges(
  before: Map<string, WorkExitTransaction>,
  after: Map<string, WorkExitTransaction>
): { write: [string, WorkExitTransaction][]; remove: string[] } {
  const write = [...after].filter(([id, movement]) => !sameWorkExit(before.get(id) ?? null, movement));
  const remove = [...before.keys()].filter(id => !after.has(id));
  return { write, remove };
}
