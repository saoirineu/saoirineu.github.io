import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { DateInput } from '../../components/DateInput';
import {
  computeCurrentQuantity,
  createTransaction,
  deleteTransaction,
  deleteTransfer,
  fetchTransactions,
  newTransferIds,
  TransferInUseError,
  updateTransaction,
  updateTransfer,
  writeTransfer,
  type MovementFields,
  type SacramentItem,
  type SacramentStock,
  type SacramentTransaction,
  type TransactionType,
} from '../../lib/sacrament';
import type { ChurchInfo } from '../../lib/works';
import { useSiteLocale } from '../../providers/useSiteLocale';
import type { Copy } from './copy';
import { formatSacramentDate, inputCls, labelCls, linkedChurchNames } from './form';
import { LinkedChurchesField } from './LinkedChurchesField';
import {
  destinationChoice,
  destinationStockOptions,
  exitDestinationLabel,
  isDestinationReady,
  isTransferEntry,
  isTransferExit,
  movementFields,
  NEW_STOCK_VALUE,
  transferEntry,
  transferExit,
  transferredItem,
  type DestinationChoice,
} from './transfer';

type MovementDraft = {
  type: TransactionType;
  date: string;
  missionary: string;
  quantity: string;
  notes: string;
  /** '' (none), a stock id, or NEW_STOCK_VALUE. */
  destination: string;
  newStockName: string;
  newStockLocation: string;
  newStockChurchIds: string[];
};

const emptyDraft: MovementDraft = {
  type: 'entry', date: '', missionary: '', quantity: '', notes: '', destination: '', newStockName: '', newStockLocation: '', newStockChurchIds: [],
};

function draftOf(tx: SacramentTransaction): MovementDraft {
  return {
    type: tx.type,
    date: tx.date,
    missionary: tx.missionaryName ?? '',
    quantity: String(tx.quantity),
    notes: tx.notes ?? '',
    destination: '',
    newStockName: '',
    newStockLocation: '',
    newStockChurchIds: [],
  };
}

// ─── form fields ──────────────────────────────────────────────────────────────

type MovementFieldsFormProps = {
  copy: Copy;
  draft: MovementDraft;
  churches: ChurchInfo[];
  setDraft: (update: (draft: MovementDraft) => MovementDraft) => void;
  unit: string;
  destinationOptions: Array<{ id: string; label: string }>;
  /** Set when editing a transfer's exit: its type and destination are fixed. */
  fixedDestination?: string;
  /** Set when editing an exit that named a church before transfers existed. */
  legacyChurch?: string;
};

function MovementFieldsForm({ copy, draft, churches, setDraft, unit, destinationOptions, fixedDestination, legacyChurch }: MovementFieldsFormProps) {
  const set = <K extends keyof MovementDraft>(key: K, value: MovementDraft[K]) => setDraft(current => ({ ...current, [key]: value }));

  return (
    <>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className={labelCls()}>{copy.movementType}</label>
          <select
            className={inputCls('w-full')}
            value={draft.type}
            disabled={fixedDestination !== undefined}
            onChange={e => set('type', e.target.value as TransactionType)}
          >
            <option value="entry">{copy.entry}</option>
            <option value="exit">{copy.exit}</option>
          </select>
        </div>
        <div>
          <label className={labelCls()}>{copy.date}</label>
          <DateInput className={inputCls('w-full')} value={draft.date} onChange={value => set('date', value)} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className={labelCls()}>{copy.missionary}</label>
          <input type="text" className={inputCls('w-full')} value={draft.missionary} onChange={e => set('missionary', e.target.value)} />
        </div>
        <div>
          <label className={labelCls()}>{copy.quantity} ({unit})</label>
          <input
            type="number"
            min="0"
            step="0.01"
            className={inputCls('w-full')}
            value={draft.quantity}
            onChange={e => set('quantity', e.target.value)}
          />
        </div>
      </div>
      {draft.type === 'exit' && (
        <div>
          <label className={labelCls()}>{copy.destinationStock}</label>
          {fixedDestination !== undefined ? (
            <>
              <p className="py-1.5 text-sm text-slate-700">{fixedDestination}</p>
              <p className="text-xs text-slate-500">{copy.transferExitHint}</p>
            </>
          ) : (
            <>
              <select className={inputCls('w-full')} value={draft.destination} onChange={e => set('destination', e.target.value)}>
                <option value="">{legacyChurch ? `${copy.noDestination} · ${legacyChurch}` : copy.noDestination}</option>
                <option value={NEW_STOCK_VALUE}>{copy.newStockOption}</option>
                {destinationOptions.map(option => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
              {draft.destination === NEW_STOCK_VALUE && (
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className={labelCls()}>{copy.stockName}</label>
                    <input type="text" className={inputCls('w-full')} value={draft.newStockName} onChange={e => set('newStockName', e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls()}>{copy.stockLocation}</label>
                    <input type="text" className={inputCls('w-full')} value={draft.newStockLocation} onChange={e => set('newStockLocation', e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <LinkedChurchesField
                      copy={copy}
                      churches={churches}
                      selected={draft.newStockChurchIds}
                      onChange={churchIds => set('newStockChurchIds', churchIds)}
                    />
                  </div>
                </div>
              )}
              {draft.destination && <p className="mt-1 text-xs text-slate-500">{copy.transferHint}</p>}
            </>
          )}
        </div>
      )}
      <div>
        <label className={labelCls()}>{copy.notes}</label>
        <input type="text" className={inputCls('w-full')} value={draft.notes} onChange={e => set('notes', e.target.value)} />
      </div>
    </>
  );
}

// ─── list ─────────────────────────────────────────────────────────────────────

type MovementListProps = {
  item: SacramentItem;
  stocks: SacramentStock[];
  churches: ChurchInfo[];
  copy: Copy;
  uid: string;
  canEdit: boolean;
};

export function MovementList({ item, stocks, churches, copy, uid, canEdit }: MovementListProps) {
  const { locale } = useSiteLocale();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [draft, setDraft] = useState<MovementDraft>(emptyDraft);
  const [editingTx, setEditingTx] = useState<SacramentTransaction | null>(null);
  const [editDraft, setEditDraft] = useState<MovementDraft>(emptyDraft);

  const txQuery = useQuery({
    queryKey: ['sacramentTransactions', item.id],
    queryFn: () => fetchTransactions(item.id),
  });

  const transactions: SacramentTransaction[] = txQuery.data ?? [];
  const balance = computeCurrentQuantity(transactions);
  const unit = item.form === 'gel' ? copy.kg : copy.liters;
  const stockName = stocks.find(stock => stock.id === item.stockId)?.name ?? '';
  const destinationOptions = destinationStockOptions(stocks, item.stockId);

  const choiceOf = (values: MovementDraft): DestinationChoice =>
    values.type === 'exit'
      ? destinationChoice(values.destination, stocks, {
        name: values.newStockName,
        location: values.newStockLocation,
        churchIds: values.newStockChurchIds,
        churchNames: linkedChurchNames(values.newStockChurchIds, churches),
      })
      : { kind: 'none' };
  const canSave = (values: MovementDraft) => !!values.date && !!values.quantity && isDestinationReady(choiceOf(values));

  /** Books an exit to another stock: here, and as a new batch with its entry there. */
  async function saveTransfer(choice: Exclude<DestinationChoice, { kind: 'none' }>, fields: MovementFields, existingExitId?: string) {
    const ids = newTransferIds();
    const destination = choice.kind === 'new'
      ? { stockId: ids.stockId, stockName: choice.name }
      : { stockId: choice.stockId, stockName: choice.stockName };
    const exitId = existingExitId ?? ids.exitId;
    await writeTransfer({
      newStock: choice.kind === 'new'
        ? { id: ids.stockId, name: choice.name, location: choice.location, churchIds: choice.churchIds, churchNames: choice.churchNames }
        : undefined,
      itemId: ids.itemId,
      item: transferredItem(item, stockName, destination.stockId),
      exitId,
      exit: transferExit(item, fields, destination, { itemId: ids.itemId, entryId: ids.entryId }, uid),
      entryId: ids.entryId,
      entry: transferEntry(destination, fields, { itemId: ids.itemId, exitId }, { stockId: item.stockId, stockName }, uid),
      updateExistingExit: !!existingExitId,
    });
  }

  // A transfer touches two stocks (and may add one), so refresh the whole page's data.
  async function refreshAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['sacramentTransactions'] }),
      qc.invalidateQueries({ queryKey: ['sacramentStockTransactions'] }),
      qc.invalidateQueries({ queryKey: ['sacramentItems'] }),
      qc.invalidateQueries({ queryKey: ['sacramentStocks'] }),
    ]);
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const fields = movementFields(draft);
      const choice = choiceOf(draft);
      if (choice.kind !== 'none') return saveTransfer(choice, fields);
      await createTransaction({ itemId: item.id, stockId: item.stockId, type: draft.type, ...fields, createdBy: uid });
    },
    onSuccess: async () => {
      await refreshAll();
      setShowForm(false);
      setDraft(emptyDraft);
    },
  });

  const editMutation = useMutation({
    mutationFn: async (tx: SacramentTransaction) => {
      const fields = movementFields(editDraft);
      if (isTransferExit(tx)) return updateTransfer(tx, fields);
      const choice = choiceOf(editDraft);
      if (choice.kind !== 'none') return saveTransfer(choice, fields, tx.id);
      await updateTransaction(tx.id, { type: editDraft.type, ...fields });
    },
    onSuccess: async () => {
      await refreshAll();
      setEditingTx(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (tx: SacramentTransaction) => (isTransferExit(tx) ? deleteTransfer(tx) : deleteTransaction(tx.id)),
    onSuccess: refreshAll,
  });

  function startEdit(tx: SacramentTransaction) {
    setEditingTx(tx);
    setEditDraft(draftOf(tx));
  }

  function canEditTx(tx: SacramentTransaction) {
    // A work's movement is rewritten from the record on every save, and a transfer's entry
    // follows its exit, so both are corrected elsewhere. Anything else is open to every
    // custodian, whoever logged it.
    return canEdit && !tx.workId && !isTransferEntry(tx);
  }

  return (
    <div className="mt-2 space-y-2">
      {/* balance + action row */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-slate-500">
          {copy.currentBalance}:{' '}
          <span className="font-semibold text-slate-800">
            {balance.toFixed(2)} {unit}
          </span>
        </span>
        {canEdit && (
          <button
            type="button"
            onClick={() => setShowForm(v => !v)}
            className="rounded-full bg-[color:var(--brand-blue-deep)] px-3 py-1 text-xs font-medium text-white hover:opacity-80"
          >
            {copy.logMovement}
          </button>
        )}
      </div>

      {/* new movement form */}
      {canEdit && showForm && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
          <MovementFieldsForm copy={copy} draft={draft} churches={churches} setDraft={setDraft} unit={unit} destinationOptions={destinationOptions} />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={createMutation.isPending || !canSave(draft)}
              onClick={() => createMutation.mutate()}
              className="rounded-lg bg-[color:var(--brand-green)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {createMutation.isPending ? copy.saving : copy.save}
            </button>
            <button
              type="button"
              onClick={() => { setShowForm(false); setDraft(emptyDraft); }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
            >
              {copy.cancel}
            </button>
            {createMutation.isError && <span className="text-xs text-red-600">{createMutation.error.message}</span>}
          </div>
        </div>
      )}

      {deleteMutation.isError && (
        <p className="text-xs text-red-600">
          {deleteMutation.error instanceof TransferInUseError ? copy.transferInUse : deleteMutation.error.message}
        </p>
      )}

      {/* movements table */}
      {txQuery.isLoading ? (
        <p className="text-xs text-slate-400">{copy.loading}</p>
      ) : transactions.length === 0 ? (
        <p className="text-xs text-slate-400">{copy.noTransactions}</p>
      ) : (
        // On phones the rows stack as small cards: six columns do not fit an expanded batch.
        <table className="block w-full text-xs md:table">
          <thead className="hidden md:table-header-group">
            <tr className="border-b border-slate-100 text-left text-slate-400">
              <th className="py-1 pr-2 font-medium">{copy.date}</th>
              <th className="py-1 pr-2 font-medium">{copy.movementType}</th>
              <th className="py-1 pr-2 font-medium">{copy.missionary}</th>
              <th className="py-1 pr-2 font-medium">{copy.destinationStock}</th>
              <th className="py-1 pr-2 text-right font-medium">
                {copy.quantity} ({unit})
              </th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {transactions.map(tx => (
              editingTx?.id === tx.id ? (
                <tr key={tx.id} className="block border-b border-blue-50 bg-blue-50/40 md:table-row">
                  <td colSpan={6} className="block py-2 md:table-cell md:pr-2">
                    <div className="space-y-1.5">
                      <MovementFieldsForm
                        copy={copy}
                        draft={editDraft}
                        churches={churches}
                        setDraft={setEditDraft}
                        unit={unit}
                        destinationOptions={destinationOptions}
                        fixedDestination={isTransferExit(tx) ? tx.destinationStockName ?? '—' : undefined}
                        legacyChurch={!isTransferExit(tx) ? tx.destinationChurchName : undefined}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={editMutation.isPending || !canSave(editDraft)}
                          onClick={() => editMutation.mutate(tx)}
                          className="rounded-lg bg-[color:var(--brand-green)] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {editMutation.isPending ? copy.saving : copy.save}
                        </button>
                        <button type="button" onClick={() => setEditingTx(null)} className="rounded-lg border border-slate-200 px-3 py-1 text-xs text-slate-600">
                          {copy.cancel}
                        </button>
                        {editMutation.isError && <span className="text-xs text-red-600">{editMutation.error.message}</span>}
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={tx.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-100 py-2 md:table-row md:border-slate-50 md:py-0">
                  <td className="text-slate-600 md:py-1 md:pr-2">{formatSacramentDate(tx.date, locale) || '—'}</td>
                  <td className="md:py-1 md:pr-2">
                    <span className={`rounded-full px-1.5 py-0.5 font-medium ${tx.type === 'entry' ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'}`}>
                      {tx.type === 'entry' ? copy.entry : copy.exit}
                    </span>
                  </td>
                  <td className={`order-last w-full text-slate-600 md:order-none md:w-auto md:py-1 md:pr-2 ${tx.missionaryName ? '' : 'hidden md:table-cell'}`}>
                    <span className="text-slate-400 md:hidden">{copy.missionary}: </span>
                    {tx.missionaryName ?? '—'}
                  </td>
                  <td className={`order-last w-full text-slate-600 md:order-none md:w-auto md:py-1 md:pr-2 ${tx.type === 'exit' || tx.workId || isTransferEntry(tx) ? '' : 'hidden md:table-cell'}`}>
                    {isTransferEntry(tx) ? (
                      <>
                        {copy.transferFrom} {tx.sourceStockName ?? '—'}
                        <span title={copy.transferEntryHint} className="ml-1 rounded-full bg-[rgba(15,111,87,0.12)] px-1.5 py-0.5 text-[color:var(--brand-green)]">
                          {copy.transfer}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-slate-400 md:hidden">{copy.destinationStock}: </span>
                        {tx.type === 'exit' ? (exitDestinationLabel(tx) ?? '—') : '—'}
                        {isTransferExit(tx) ? (
                          <span title={copy.transferExitHint} className="ml-1 rounded-full bg-[rgba(15,111,87,0.12)] px-1.5 py-0.5 text-[color:var(--brand-green)]">
                            {copy.transfer}
                          </span>
                        ) : null}
                      </>
                    )}
                    {tx.workId ? (
                      <span title={copy.workMovementHint} className="ml-1 rounded-full bg-[rgba(63,132,194,0.12)] px-1.5 py-0.5 text-[color:var(--brand-blue-deep)]">
                        {copy.workMovement}
                      </span>
                    ) : null}
                  </td>
                  <td className="ml-auto text-right font-medium text-slate-800 md:ml-0 md:py-1 md:pr-2">
                    {tx.type === 'exit' ? '−' : '+'}
                    {tx.quantity.toFixed(2)}
                    <span className="text-slate-400 md:hidden"> {unit}</span>
                  </td>
                  <td className="order-last w-full text-right empty:hidden md:order-none md:w-auto md:py-1 md:empty:table-cell">
                    {canEditTx(tx) && (
                      <span className="inline-flex gap-1">
                        <button type="button" onClick={() => startEdit(tx)} className="rounded px-1.5 py-0.5 text-slate-400 hover:text-[color:var(--brand-blue-deep)]">
                          {copy.editMovement}
                        </button>
                        <button
                          type="button"
                          onClick={() => { if (window.confirm(copy.confirmDeleteMovement)) deleteMutation.mutate(tx); }}
                          className="rounded px-1.5 py-0.5 text-slate-400 hover:text-red-500"
                        >
                          {copy.deleteMovement}
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              )
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
