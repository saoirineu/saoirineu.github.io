import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { DateInput } from '../../components/DateInput';
import { fetchQuotaCatalog } from '../../lib/icefluQuota';
import {
  computeCurrentQuantity,
  createTransaction,
  deleteTransaction,
  deleteTransfer,
  fetchTransactions,
  newTransferIds,
  refundForQuantity,
  TransferInUseError,
  updateTransaction,
  updateTransfer,
  writeTransfer,
  type MovementFields,
  type SacramentItem,
  type SacramentStock,
  type SacramentTransaction,
  type StockScope,
  type TransactionType,
  type TransportReimbursement,
} from '../../lib/sacrament';
import type { ChurchInfo } from '../../lib/works';
import { useSiteLocale } from '../../providers/useSiteLocale';
import { formatEuro, parseDecimal } from '../works/form';
import type { Copy } from './copy';
import { formatSacramentDate, inputCls, labelCls, linkedChurchNames } from './form';
import { LinkedChurchesField } from './LinkedChurchesField';
import { StockScopeField } from './StockScopeField';
import {
  chargedChurch,
  churchWithoutMailAddress,
  destinationChoice,
  destinationStockOptions,
  exitDestinationLabel,
  isDestinationReady,
  isTransferEntry,
  isTransferExit,
  movementFields,
  NEW_STOCK_VALUE,
  refundChurches,
  transferEntry,
  transferExit,
  transferMailRecipient,
  transferredItem,
  transportRefund,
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
  newStockScope: StockScope;
  newStockChurchIds: string[];
  /** The church charged for the transport, when the transfer carries a refund. */
  refundChurchId: string;
};

const emptyDraft: MovementDraft = {
  type: 'entry', date: '', missionary: '', quantity: '', notes: '', destination: '',
  newStockName: '', newStockLocation: '', newStockScope: 'local', newStockChurchIds: [], refundChurchId: '',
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
    newStockScope: 'local',
    newStockChurchIds: [],
    refundChurchId: '',
  };
}

/**
 * The transport refund a transfer carries, as the form shows it: the churches that can be
 * charged (none: the destination serves no church) and the refund for the church picked.
 */
type RefundView = {
  churches: Array<{ id: string; name: string }>;
  refund?: TransportReimbursement;
};

function RefundLine({ copy, refund, locale }: { copy: Copy; refund: TransportReimbursement; locale: string }) {
  return (
    <span>
      {copy.transportRefund}: {refund.quantity.toFixed(2)} {refund.unit} × {formatEuro(refund.rate, locale)} ={' '}
      <span className="font-semibold">{formatEuro(refund.amount, locale)}</span>
      {refund.churchName ? ` · ${refund.churchName}` : ''}
    </span>
  );
}

// ─── form fields ──────────────────────────────────────────────────────────────

/** Who onSacramentTransferEntry will email about a new European-to-local transfer. */
function TransferMailLine({ copy, church }: { copy: Copy; church?: ChurchInfo }) {
  const recipient = transferMailRecipient(church);
  return recipient ? (
    <p>
      {recipient.to === 'leader' ? copy.transferMailTo : copy.transferMailToChurch}{' '}
      <span className="font-medium break-all">{recipient.email}</span>
    </p>
  ) : (
    <p className="font-medium text-red-700">{copy.transferMailMissing}</p>
  );
}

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
  /** Set when the transfer carries a transport refund. */
  refund?: RefundView | null;
};

function MovementFieldsForm({ copy, draft, churches, setDraft, unit, destinationOptions, fixedDestination, legacyChurch, refund }: MovementFieldsFormProps) {
  const { locale } = useSiteLocale();
  const fieldId = useId();
  const set = <K extends keyof MovementDraft>(key: K, value: MovementDraft[K]) => setDraft(current => ({ ...current, [key]: value }));

  return (
    <>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className={labelCls()} htmlFor={`${fieldId}-type`}>{copy.movementType}</label>
          <select
            id={`${fieldId}-type`}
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
          <label className={labelCls()} htmlFor={`${fieldId}-date`}>{copy.date}</label>
          <DateInput id={`${fieldId}-date`} className={inputCls('w-full')} value={draft.date} onChange={value => set('date', value)} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className={labelCls()} htmlFor={`${fieldId}-missionary`}>{copy.missionary}</label>
          <input id={`${fieldId}-missionary`} type="text" className={inputCls('w-full')} value={draft.missionary} onChange={e => set('missionary', e.target.value)} />
        </div>
        <div>
          <label className={labelCls()} htmlFor={`${fieldId}-quantity`}>{copy.quantity} ({unit})</label>
          {/* Text with a decimal keypad, not type="number": iOS Safari drops the comma
              typed into a number field, so 2,5 L was saved as 25 L. */}
          <input
            id={`${fieldId}-quantity`}
            type="text"
            inputMode="decimal"
            className={inputCls('w-full')}
            value={draft.quantity}
            onChange={e => set('quantity', e.target.value)}
          />
        </div>
      </div>
      {draft.type === 'exit' && (
        <div>
          <label className={labelCls()} htmlFor={fixedDestination === undefined ? `${fieldId}-destination` : undefined}>{copy.destinationStock}</label>
          {fixedDestination !== undefined ? (
            <>
              <p className="py-1.5 text-sm text-slate-700">{fixedDestination}</p>
              <p className="text-xs text-slate-500">{copy.transferExitHint}</p>
            </>
          ) : (
            <>
              <select id={`${fieldId}-destination`} className={inputCls('w-full')} value={draft.destination} onChange={e => set('destination', e.target.value)}>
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
                  <div>
                    <StockScopeField copy={copy} value={draft.newStockScope} onChange={scope => set('newStockScope', scope)} />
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
          {refund && fixedDestination === undefined && (
            <div className="mt-2 space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
              <p>{copy.refundHint}</p>
              {refund.churches.length === 0 ? (
                <p className="font-medium text-red-700">{copy.refundNoChurch}</p>
              ) : (
                <>
                  <label className={labelCls()} htmlFor="refund-church">{copy.refundChurch}</label>
                  <select
                    id="refund-church"
                    className={inputCls('w-full')}
                    value={refund.refund?.churchId ?? draft.refundChurchId}
                    onChange={e => set('refundChurchId', e.target.value)}
                  >
                    {refund.churches.length > 1 && <option value="">{copy.selectChurch}</option>}
                    {refund.churches.map(church => (
                      <option key={church.id} value={church.id}>{church.name}</option>
                    ))}
                  </select>
                </>
              )}
              {refund.refund && <p><RefundLine copy={copy} refund={refund.refund} locale={locale} /></p>}
              {refund.refund && <TransferMailLine copy={copy} church={churches.find(church => church.id === refund.refund?.churchId)} />}
            </div>
          )}
          {refund?.refund && fixedDestination !== undefined && (
            <p className="mt-1 text-xs text-amber-900"><RefundLine copy={copy} refund={refund.refund} locale={locale} /></p>
          )}
        </div>
      )}
      <div>
        <label className={labelCls()} htmlFor={`${fieldId}-notes`}>{copy.notes}</label>
        <input id={`${fieldId}-notes`} type="text" className={inputCls('w-full')} value={draft.notes} onChange={e => set('notes', e.target.value)} />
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

  // The transport refund rates in force; only custodians book transfers.
  const ratesQuery = useQuery({ queryKey: ['icefluQuota'], queryFn: fetchQuotaCatalog, enabled: canEdit });

  const transactions: SacramentTransaction[] = txQuery.data ?? [];
  const balance = computeCurrentQuantity(transactions);
  const unit = item.form === 'gel' ? copy.kg : copy.liters;
  const sourceStock = stocks.find(stock => stock.id === item.stockId);
  const stockName = sourceStock?.name ?? '';
  const destinationOptions = destinationStockOptions(stocks, item.stockId);

  const choiceOf = (values: MovementDraft): DestinationChoice =>
    values.type === 'exit'
      ? destinationChoice(values.destination, stocks, {
        name: values.newStockName,
        location: values.newStockLocation,
        scope: values.newStockScope,
        churchIds: values.newStockChurchIds,
        churchNames: linkedChurchNames(values.newStockChurchIds, churches),
      })
      : { kind: 'none' };

  /** The refund a new transfer carries, or null when it carries none. */
  const refundOf = (values: MovementDraft): RefundView | null => {
    const candidates = refundChurches(sourceStock, choiceOf(values), stocks, churches);
    if (!candidates) return null;
    const church = chargedChurch(candidates, values.refundChurchId);
    const rates = ratesQuery.data?.transport;
    return {
      churches: candidates,
      refund: church && rates ? transportRefund(church, parseDecimal(values.quantity) ?? 0, item.form, rates) : undefined,
    };
  };
  /** An existing transfer's refund, following a corrected quantity. */
  const storedRefundOf = (tx: SacramentTransaction, values: MovementDraft): RefundView | null =>
    tx.reimbursement ? { churches: [], refund: refundForQuantity(tx.reimbursement, parseDecimal(values.quantity) ?? 0) } : null;

  const canSave = (values: MovementDraft) => {
    if (!values.date || parseDecimal(values.quantity) === null || !isDestinationReady(choiceOf(values))) return false;
    const refund = refundOf(values);
    return !refund || !!refund.refund;
  };

  /**
   * Saving a European-to-local transfer emails the local leader (onSacramentTransferEntry),
   * so when the church has no leader email the custodian confirms before booking it anyway:
   * only admins can add the address, and the transfer may not wait for them.
   */
  const confirmTransferMail = (values: MovementDraft) => {
    const church = churchWithoutMailAddress(refundOf(values)?.refund, churches);
    return !church || window.confirm(copy.transferMailConfirm.replace('{church}', church.name));
  };

  /** Books an exit to another stock: here, and as a new batch with its entry there. */
  async function saveTransfer(
    choice: Exclude<DestinationChoice, { kind: 'none' }>,
    fields: MovementFields,
    refund: RefundView | null,
    existingExitId?: string,
  ) {
    if (refund && !refund.refund) throw new Error(copy.refundNoChurch);
    const ids = newTransferIds();
    const destination = choice.kind === 'new'
      ? { stockId: ids.stockId, stockName: choice.name }
      : { stockId: choice.stockId, stockName: choice.stockName };
    const exitId = existingExitId ?? ids.exitId;
    await writeTransfer({
      newStock: choice.kind === 'new'
        ? { id: ids.stockId, name: choice.name, location: choice.location, scope: choice.scope, churchIds: choice.churchIds, churchNames: choice.churchNames }
        : undefined,
      itemId: ids.itemId,
      item: transferredItem(item, stockName, destination.stockId),
      exitId,
      exit: transferExit(item, fields, destination, { itemId: ids.itemId, entryId: ids.entryId }, uid, refund?.refund),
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
      if (choice.kind !== 'none') return saveTransfer(choice, fields, refundOf(draft));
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
      if (choice.kind !== 'none') return saveTransfer(choice, fields, refundOf(editDraft), tx.id);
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
          <MovementFieldsForm
            copy={copy}
            draft={draft}
            churches={churches}
            setDraft={setDraft}
            unit={unit}
            destinationOptions={destinationOptions}
            refund={refundOf(draft)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={createMutation.isPending || !canSave(draft)}
              onClick={() => { if (confirmTransferMail(draft)) createMutation.mutate(); }}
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
                        refund={isTransferExit(tx) ? storedRefundOf(tx, editDraft) : refundOf(editDraft)}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={editMutation.isPending || !canSave(editDraft)}
                          onClick={() => { if (isTransferExit(tx) || confirmTransferMail(editDraft)) editMutation.mutate(tx); }}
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
                        {tx.reimbursement ? (
                          <span className="mt-0.5 block text-amber-800">
                            <RefundLine copy={copy} refund={tx.reimbursement} locale={locale} />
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
