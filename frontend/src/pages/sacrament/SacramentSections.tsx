import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  computeCurrentQuantity,
  createItem,
  createTransaction,
  deleteItem,
  deleteStock,
  deleteTransaction,
  fetchItems,
  fetchTransactions,
  fetchTransactionsByStock,
  updateItem,
  updateStock,
  updateTransaction,
  type SacramentForm,
  type SacramentItem,
  type SacramentStock,
  type SacramentTransaction,
  type TransactionType,
} from '../../lib/sacrament';
import { ChurchChecklist } from '../../components/ChurchChecklist';
import { DateInput } from '../../components/DateInput';
import { InfoTooltip } from '../../components/InfoTooltip';
import { createChurch, type ChurchInfo } from '../../lib/works';
import { useSiteLocale } from '../../providers/useSiteLocale';
import { ChurchFormSection, type ChurchesCopy } from '../churches/ChurchesSections';
import { buildChurchPayload, initialChurchForm, type ChurchFormState } from '../churches/form';
import type { Copy } from './copy';
import { isStockOpen, rememberStockOpen } from './openStocks';
import {
  ADD_CHURCH_VALUE,
  buildBalanceByItem,
  buildItemPayload,
  compareBatchItems,
  CONCENTRATION_OPTIONS,
  DEGREE_OPTIONS,
  degreesToString,
  formatFeitioDate,
  formatQuantity,
  formatSacramentDate,
  getItemUnit,
  getStockSummary,
  initialItemForm,
  inputCls,
  itemToItemForm,
  churchLinkOptions,
  labelCls,
  linkedChurchNames,
  stockToStockForm,
  toDateInputValue,
  type BatchSort,
  type BatchSortKey,
  type ItemFormState,
  type SetItemField,
  type StockFormState,
} from './form';

export type AddChurchModalState = {
  onCreated: (churchId: string, churchName?: string) => void;
};

// ─── AddChurchModal ────────────────────────────────────────────────────────────

type AddChurchModalProps = {
  copy: ChurchesCopy;
  loginToCreate: string;
  onClose: () => void;
  onCreated: (churchId: string, churchName?: string) => void;
  requiredName: string;
  userPresent: boolean;
};

export function AddChurchModal({ copy, loginToCreate, onClose, onCreated, requiredName, userPresent }: AddChurchModalProps) {
  const qc = useQueryClient();
  const [form, setForm] = useState<ChurchFormState>(initialChurchForm);

  const setField = <K extends keyof ChurchFormState>(field: K, value: ChurchFormState[K]) => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!userPresent) throw new Error(loginToCreate);
      if (!form.name.trim()) throw new Error(requiredName);

      const ref = await createChurch(buildChurchPayload(form));
      return ref.id;
    },
    onSuccess: async churchId => {
      await qc.invalidateQueries({ queryKey: ['churches'] });
      onCreated(churchId, form.name.trim());
      onClose();
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 px-4 py-8">
      <div className="w-full max-w-3xl rounded-xl bg-white p-4 shadow-xl">
        <ChurchFormSection
          copy={copy}
          editingId={null}
          errorMessage={mutation.error?.message}
          form={form}
          isSuccess={mutation.isSuccess}
          mutation={mutation}
          onCancelEdit={onClose}
          onSubmit={() => mutation.mutate()}
          setField={setField}
          userPresent={userPresent}
        />
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
            onClick={onClose}
          >
            {copy.cancelEdit}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── TransactionList ──────────────────────────────────────────────────────────

type TransactionListProps = {
  item: SacramentItem;
  churches: ChurchInfo[];
  copy: Copy;
  uid: string;
  isAdmin: boolean;
};

function TransactionList({ item, churches, copy, uid, isAdmin }: TransactionListProps) {
  const { locale } = useSiteLocale();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [txType, setTxType] = useState<TransactionType>('entry');
  const [txDate, setTxDate] = useState('');
  const [txMissionary, setTxMissionary] = useState('');
  const [txDestChurchId, setTxDestChurchId] = useState('');
  const [txQuantity, setTxQuantity] = useState('');
  const [txNotes, setTxNotes] = useState('');

  // editing state
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editMissionary, setEditMissionary] = useState('');
  const [editDestChurchId, setEditDestChurchId] = useState('');
  const [editQuantity, setEditQuantity] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editType, setEditType] = useState<TransactionType>('entry');

  const txQuery = useQuery({
    queryKey: ['sacramentTransactions', item.id],
    queryFn: () => fetchTransactions(item.id),
  });

  const transactions: SacramentTransaction[] = txQuery.data ?? [];
  const balance = computeCurrentQuantity(transactions);
  const unit = item.form === 'gel' ? copy.kg : copy.liters;

  const txMutation = useMutation({
    mutationFn: () =>
      createTransaction({
        itemId: item.id,
        stockId: item.stockId,
        type: txType,
        date: txDate,
        missionaryName: txMissionary || undefined,
        destinationChurchId:
          txType === 'exit' && txDestChurchId ? txDestChurchId : undefined,
        destinationChurchName:
          txType === 'exit' && txDestChurchId
            ? (churches.find(c => c.id === txDestChurchId)?.name ?? txDestChurchId)
            : undefined,
        quantity: parseFloat(txQuantity) || 0,
        notes: txNotes || undefined,
        createdBy: uid,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sacramentTransactions', item.id] });
      await qc.invalidateQueries({ queryKey: ['sacramentStockTransactions', item.stockId] });
      setShowForm(false);
      setTxDate('');
      setTxMissionary('');
      setTxDestChurchId('');
      setTxQuantity('');
      setTxNotes('');
    },
  });

  const editMutation = useMutation({
    mutationFn: (txId: string) =>
      updateTransaction(txId, {
        type: editType,
        date: editDate,
        missionaryName: editMissionary || undefined,
        destinationChurchId: editType === 'exit' && editDestChurchId ? editDestChurchId : undefined,
        destinationChurchName:
          editType === 'exit' && editDestChurchId
            ? (churches.find(c => c.id === editDestChurchId)?.name ?? editDestChurchId)
            : undefined,
        quantity: parseFloat(editQuantity) || 0,
        notes: editNotes || undefined,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sacramentTransactions', item.id] });
      await qc.invalidateQueries({ queryKey: ['sacramentStockTransactions', item.stockId] });
      setEditingTxId(null);
    },
  });

  const deleteTxMutation = useMutation({
    mutationFn: (txId: string) => deleteTransaction(txId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sacramentTransactions', item.id] });
      await qc.invalidateQueries({ queryKey: ['sacramentStockTransactions', item.stockId] });
    },
  });

  function startEdit(tx: SacramentTransaction) {
    setEditingTxId(tx.id);
    setEditType(tx.type);
    setEditDate(tx.date);
    setEditMissionary(tx.missionaryName ?? '');
    setEditDestChurchId(tx.destinationChurchId ?? '');
    setEditQuantity(String(tx.quantity));
    setEditNotes(tx.notes ?? '');
  }

  function canEditTx(tx: SacramentTransaction) {
    // A work's movement is rewritten from the record on every save, so edits belong there.
    if (tx.workId) return false;
    return isAdmin || tx.createdBy === uid;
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
        <button
          type="button"
          onClick={() => setShowForm(v => !v)}
          className="rounded-full bg-[color:var(--brand-blue-deep)] px-3 py-1 text-xs font-medium text-white hover:opacity-80"
        >
          {copy.logMovement}
        </button>
      </div>

      {/* new transaction form */}
      {showForm && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className={labelCls()}>{copy.movementType}</label>
              <select
                className={inputCls('w-full')}
                value={txType}
                onChange={e => setTxType(e.target.value as TransactionType)}
              >
                <option value="entry">{copy.entry}</option>
                <option value="exit">{copy.exit}</option>
              </select>
            </div>
            <div>
              <label className={labelCls()}>{copy.date}</label>
              <DateInput className={inputCls('w-full')} value={txDate} onChange={setTxDate} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className={labelCls()}>{copy.missionary}</label>
              <input
                type="text"
                className={inputCls('w-full')}
                value={txMissionary}
                onChange={e => setTxMissionary(e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls()}>
                {copy.quantity} ({unit})
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                className={inputCls('w-full')}
                value={txQuantity}
                onChange={e => setTxQuantity(e.target.value)}
              />
            </div>
          </div>
          {txType === 'exit' && (
            <div>
              <label className={labelCls()}>{copy.destinationChurch}</label>
              <select
                className={inputCls('w-full')}
                value={txDestChurchId}
                onChange={e => setTxDestChurchId(e.target.value)}
              >
                <option value="">{copy.selectChurch}</option>
                {churches.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className={labelCls()}>{copy.notes}</label>
            <input
              type="text"
              className={inputCls('w-full')}
              value={txNotes}
              onChange={e => setTxNotes(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={txMutation.isPending || !txDate || !txQuantity}
              onClick={() => txMutation.mutate()}
              className="rounded-lg bg-[color:var(--brand-green)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {txMutation.isPending ? copy.saving : copy.save}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
            >
              {copy.cancel}
            </button>
          </div>
        </div>
      )}

      {/* transactions table */}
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
              <th className="py-1 pr-2 font-medium">{copy.destinationChurch}</th>
              <th className="py-1 pr-2 text-right font-medium">
                {copy.quantity} ({unit})
              </th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {transactions.map(tx => (
              editingTxId === tx.id ? (
                <tr key={tx.id} className="block border-b border-blue-50 bg-blue-50/40 md:table-row">
                  <td colSpan={6} className="block py-2 md:table-cell md:pr-2">
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className={labelCls()}>{copy.movementType}</label>
                          <select className={inputCls('w-full')} value={editType} onChange={e => setEditType(e.target.value as TransactionType)}>
                            <option value="entry">{copy.entry}</option>
                            <option value="exit">{copy.exit}</option>
                          </select>
                        </div>
                        <div>
                          <label className={labelCls()}>{copy.date}</label>
                          <DateInput className={inputCls('w-full')} value={editDate} onChange={setEditDate} />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className={labelCls()}>{copy.missionary}</label>
                          <input type="text" className={inputCls('w-full')} value={editMissionary} onChange={e => setEditMissionary(e.target.value)} />
                        </div>
                        <div>
                          <label className={labelCls()}>{copy.quantity} ({unit})</label>
                          <input type="number" min="0" step="0.01" className={inputCls('w-full')} value={editQuantity} onChange={e => setEditQuantity(e.target.value)} />
                        </div>
                      </div>
                      {editType === 'exit' && (
                        <div>
                          <label className={labelCls()}>{copy.destinationChurch}</label>
                          <select className={inputCls('w-full')} value={editDestChurchId} onChange={e => setEditDestChurchId(e.target.value)}>
                            <option value="">{copy.selectChurch}</option>
                            {churches.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        </div>
                      )}
                      <div>
                        <label className={labelCls()}>{copy.notes}</label>
                        <input type="text" className={inputCls('w-full')} value={editNotes} onChange={e => setEditNotes(e.target.value)} />
                      </div>
                      <div className="flex gap-2">
                        <button type="button" disabled={editMutation.isPending || !editDate || !editQuantity} onClick={() => editMutation.mutate(tx.id)} className="rounded-lg bg-[color:var(--brand-green)] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
                          {editMutation.isPending ? copy.saving : copy.save}
                        </button>
                        <button type="button" onClick={() => setEditingTxId(null)} className="rounded-lg border border-slate-200 px-3 py-1 text-xs text-slate-600">
                          {copy.cancel}
                        </button>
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
                  <td className={`order-last w-full text-slate-600 md:order-none md:w-auto md:py-1 md:pr-2 ${tx.type === 'exit' || tx.workId ? '' : 'hidden md:table-cell'}`}>
                    <span className="text-slate-400 md:hidden">{copy.destinationChurch}: </span>
                    {tx.type === 'exit' ? (tx.destinationChurchName ?? '—') : '—'}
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
                        {isAdmin && (
                          <button type="button" onClick={() => { if (window.confirm(copy.confirmDeleteMovement)) deleteTxMutation.mutate(tx.id); }} className="rounded px-1.5 py-0.5 text-slate-400 hover:text-red-500">
                            {copy.deleteMovement}
                          </button>
                        )}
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

// ─── BatchTable ───────────────────────────────────────────────────────────────

type SortableHeaderProps = {
  label: string;
  sortKey: BatchSortKey;
  sort: BatchSort;
  onSort: (key: BatchSortKey) => void;
  className?: string;
};

function SortButton({ label, sortKey, sort, onSort, className = '' }: SortableHeaderProps) {
  const indicator = sort.key === sortKey ? (sort.direction === 'asc' ? '↑' : '↓') : '↕';

  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={`inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[color:var(--brand-blue-deep)] ${className}`}
    >
      <span>{label}</span>
      <span className="text-[10px] text-slate-400">{indicator}</span>
    </button>
  );
}

function SortableHeader({ label, sortKey, sort, onSort, className = '' }: SortableHeaderProps) {
  const active = sort.key === sortKey;

  return (
    <th
      className={`px-3 py-2 text-left font-medium ${className}`}
      aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <SortButton label={label} sortKey={sortKey} sort={sort} onSort={onSort} />
    </th>
  );
}

type BatchFormFieldsProps = {
  itemForm: ItemFormState;
  churches: ChurchInfo[];
  copy: Copy;
  onRequestCreateChurch: (onCreated: (churchId: string) => void) => void;
  setField: SetItemField;
};

function BatchFormFields({ itemForm, churches, copy, onRequestCreateChurch, setField }: BatchFormFieldsProps) {
  return (
    <>
      <div>
        <label className={labelCls()}>{copy.degree}</label>
        <div className="flex flex-wrap gap-1.5 mt-1">
          {DEGREE_OPTIONS.map(d => {
            const checked = itemForm.degrees.includes(d);
            return (
              <button
                key={d}
                type="button"
                onClick={() =>
                  setField(
                    'degrees',
                    checked
                      ? itemForm.degrees.filter(x => x !== d)
                      : [...itemForm.degrees, d],
                  )
                }
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                  checked
                    ? 'border-[color:var(--brand-blue-deep)] bg-[color:var(--brand-blue-deep)] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {d}°
              </button>
            );
          })}
          {itemForm.degrees.length > 0 && (
            <span className="ml-1 self-center text-xs text-slate-400">
              → {degreesToString(itemForm.degrees)}°
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className={labelCls()}>{copy.concentration}</label>
          <select
            className={inputCls('w-full')}
            value={itemForm.concentration}
            onChange={e => {
              const val = e.target.value;
              setField('concentration', val);
              if (val === 'gel') setField('form', 'gel');
              else if (itemForm.form === 'gel') setField('form', 'liquid');
            }}
          >
            <option value="">—</option>
            {CONCENTRATION_OPTIONS.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
            <option value="gel">{copy.gel}</option>
          </select>
        </div>
        <div>
          <label className={labelCls()}>{copy.form}</label>
          <select
            className={inputCls('w-full')}
            value={itemForm.form}
            disabled={itemForm.concentration === 'gel'}
            onChange={e => setField('form', e.target.value as SacramentForm)}
          >
            <option value="liquid">{copy.liquid}</option>
            <option value="gel">{copy.gel}</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className={labelCls()}>{copy.originChurch}</label>
          <select
            className={inputCls('w-full')}
            value={itemForm.originChurchId}
            onChange={e => {
              const value = e.target.value;
              if (value === ADD_CHURCH_VALUE) {
                onRequestCreateChurch(churchId => setField('originChurchId', churchId));
                return;
              }

              setField('originChurchId', value);
            }}
          >
            <option value="">{copy.selectCasa}</option>
            <option value={ADD_CHURCH_VALUE}>+ {copy.addChurch}</option>
            {churches.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls()}>{copy.responsiblePerson}</label>
          <input
            type="text"
            className={inputCls('w-full')}
            value={itemForm.responsiblePerson}
            onChange={e => setField('responsiblePerson', e.target.value)}
          />
        </div>
      </div>

      <div>
        <label className={labelCls()}>{copy.feitioDate}</label>
        <DateInput
          className={inputCls('w-48')}
          value={toDateInputValue(itemForm.feitioDate)}
          onChange={value => setField('feitioDate', value)}
        />
      </div>

      <div>
        <label className={labelCls()}>{copy.notes}</label>
        <textarea
          className={inputCls('w-full')}
          rows={2}
          value={itemForm.notes}
          onChange={e => setField('notes', e.target.value)}
        />
      </div>
    </>
  );
}

type BatchTableRowProps = {
  item: SacramentItem;
  balance: number;
  churches: ChurchInfo[];
  copy: Copy;
  uid: string;
  isAdmin: boolean;
  expanded: boolean;
  onRequestCreateChurch: (onCreated: (churchId: string) => void) => void;
  onToggle: () => void;
};

function BatchTableRow({ item, balance, churches, copy, uid, isAdmin, expanded, onRequestCreateChurch, onToggle }: BatchTableRowProps) {
  const { locale } = useSiteLocale();
  const qc = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<ItemFormState>(() => itemToItemForm(item));
  const unit = getItemUnit(item, copy);

  const setEditField: SetItemField = (key, value) =>
    setEditForm(prev => ({ ...prev, [key]: value }));

  const editMutation = useMutation({
    mutationFn: () => updateItem(item.id, buildItemPayload(editForm, item.stockId, churches)),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sacramentItems', item.stockId] });
      setEditing(false);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteItem(item.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sacramentItems', item.stockId] });
      await qc.invalidateQueries({ queryKey: ['sacramentStockTransactions', item.stockId] });
    },
  });

  return (
    <>
      <tr
        className="grid cursor-pointer grid-cols-2 gap-x-3 gap-y-2 border-b border-slate-100 bg-white p-3 text-sm hover:bg-slate-50 md:table-row md:p-0"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onToggle();
          }
        }}
      >
        <td className="col-span-2 font-semibold text-slate-800 md:px-3 md:py-2">
          {item.originChurchName ?? '—'}
          <div className="font-normal text-slate-600 md:hidden">{formatFeitioDate(item, locale)}</div>
        </td>
        <td className="hidden font-semibold text-slate-800 md:table-cell md:px-3 md:py-2">{formatFeitioDate(item, locale)}</td>
        <td className="text-slate-600 md:px-3 md:py-2">
          <span className="block text-xs text-slate-400 md:hidden">{copy.responsiblePerson}</span>
          {item.responsiblePerson ?? '—'}
        </td>
        <td className="text-slate-600 md:px-3 md:py-2">
          <span className="block text-xs text-slate-400 md:hidden">{copy.degree}</span>
          {item.degree ? `${item.degree}°` : '—'}
        </td>
        <td className="text-slate-600 md:px-3 md:py-2">
          <span className="block text-xs text-slate-400 md:hidden">{copy.concentration}</span>
          <div>{item.concentration ?? (item.form === 'gel' ? copy.gel : '—')}</div>
          {item.notes ? <div className="mt-0.5 text-xs text-slate-400">{item.notes}</div> : null}
        </td>
        <td className="font-medium text-slate-800 md:px-3 md:py-2 md:text-right">
          <span className="block text-xs font-normal text-slate-400 md:hidden">{copy.currentBalance}</span>
          {formatQuantity(balance, unit)}
        </td>
        <td className="col-span-2 md:px-3 md:py-2">
          <div className="flex flex-wrap items-center gap-2 md:justify-end md:gap-1">
            <button
              type="button"
              onClick={event => {
                event.stopPropagation();
                onToggle();
              }}
              className="rounded-full border border-slate-200 px-2 py-1 text-xs text-slate-500 hover:bg-slate-50"
            >
              {expanded ? copy.hideMovements : copy.showMovements}
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={event => {
                    event.stopPropagation();
                    setEditForm(itemToItemForm(item));
                    setEditing(true);
                  }}
                  className="rounded-full border border-slate-200 px-2 py-1 text-xs text-slate-500 hover:bg-slate-50"
                >
                  {copy.editBatch}
                </button>
                {deleting ? (
                  <span className="text-xs text-slate-400">{copy.deleting}</span>
                ) : (
                  <button
                    type="button"
                    onClick={event => {
                      event.stopPropagation();
                      if (window.confirm(copy.confirmDelete)) {
                        setDeleting(true);
                        deleteMutation.mutate();
                      }
                    }}
                    className="rounded-full border border-red-100 px-2 py-1 text-xs text-red-400 hover:bg-red-50"
                  >
                    {copy.delete}
                  </button>
                )}
              </>
            )}
          </div>
        </td>
      </tr>
      {editing && (
        <tr className="block border-b border-slate-100 bg-blue-50/30 md:table-row">
          <td colSpan={7} className="block px-3 py-3 md:table-cell">
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
              <BatchFormFields
                itemForm={editForm}
                churches={churches}
                copy={copy}
                onRequestCreateChurch={onRequestCreateChurch}
                setField={setEditField}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={editMutation.isPending}
                  onClick={() => editMutation.mutate()}
                  className="rounded-lg bg-[color:var(--brand-green)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {editMutation.isPending ? copy.saving : copy.save}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setEditForm(itemToItemForm(item));
                  }}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
                >
                  {copy.cancel}
                </button>
                {editMutation.isError && (
                  <span className="text-xs text-red-600">
                    {(editMutation.error as Error)?.message ?? 'Error'}
                  </span>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
      {expanded && (
        <tr className="block border-b border-slate-100 bg-slate-50/70 md:table-row">
          <td colSpan={7} className="block px-3 py-3 md:table-cell">
            <TransactionList item={item} churches={churches} copy={copy} uid={uid} isAdmin={isAdmin} />
          </td>
        </tr>
      )}
    </>
  );
}

type BatchTableProps = {
  items: SacramentItem[];
  balanceByItem: Map<string, number>;
  churches: ChurchInfo[];
  copy: Copy;
  uid: string;
  isAdmin: boolean;
  onRequestCreateChurch: (onCreated: (churchId: string) => void) => void;
};

function BatchTable({ items, balanceByItem, churches, copy, uid, isAdmin, onRequestCreateChurch }: BatchTableProps) {
  const [sort, setSort] = useState<BatchSort>({ key: 'date', direction: 'desc' });
  const [expandedItemIds, setExpandedItemIds] = useState<string[]>([]);

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => compareBatchItems(a, b, sort, balanceByItem)),
    [balanceByItem, items, sort],
  );

  function handleSort(key: BatchSortKey) {
    setSort(current => ({
      key,
      direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
    }));
  }

  function toggleItem(itemId: string) {
    setExpandedItemIds(current =>
      current.includes(itemId)
        ? current.filter(id => id !== itemId)
        : [...current, itemId],
    );
  }

  // Below md the table restyles itself as a card per batch (see BatchTableRow), so an
  // expanded batch's movements and edit form get the whole screen width.
  const sortColumns: Array<{ label: string; key: BatchSortKey }> = [
    { label: copy.originChurch, key: 'casa' },
    { label: copy.feitioDate, key: 'date' },
    { label: copy.responsiblePerson, key: 'responsible' },
    { label: copy.degree, key: 'degree' },
    { label: copy.concentration, key: 'concentration' },
    { label: copy.currentBalance, key: 'balance' },
  ];

  return (
    <div className="rounded-lg border border-slate-200 bg-white shadow-sm md:overflow-x-auto">
      <div className="flex flex-wrap gap-x-3 gap-y-1 border-b border-slate-100 bg-slate-50 px-3 py-2 md:hidden">
        {sortColumns.map(column => (
          <SortButton key={column.key} label={column.label} sortKey={column.key} sort={sort} onSort={handleSort} className="py-1" />
        ))}
      </div>
      <table className="block w-full border-collapse text-sm md:table md:min-w-[760px]">
        <thead className="hidden md:table-header-group">
          <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs text-slate-500">
            {sortColumns.map(column => (
              <SortableHeader
                key={column.key}
                label={column.label}
                sortKey={column.key}
                sort={sort}
                onSort={handleSort}
                className={column.key === 'balance' ? 'text-right' : ''}
              />
            ))}
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody className="block md:table-row-group">
          {sortedItems.map(item => (
            <BatchTableRow
              key={item.id}
              item={item}
              balance={balanceByItem.get(item.id) ?? 0}
              churches={churches}
              copy={copy}
              uid={uid}
              isAdmin={isAdmin}
              expanded={expandedItemIds.includes(item.id)}
              onRequestCreateChurch={onRequestCreateChurch}
              onToggle={() => toggleItem(item.id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── StockCard ────────────────────────────────────────────────────────────────

/**
 * The churches a stock serves, folded by default: the registry lists every church, and a
 * stock usually serves a few. Folded, it still shows how many are linked and which.
 */
export function LinkedChurchesField({
  copy,
  churches,
  selected,
  onChange,
}: {
  copy: Copy;
  churches: ChurchInfo[];
  selected: string[];
  onChange: (churchIds: string[]) => void;
}) {
  const names = linkedChurchNames(selected, churches);

  return (
    <div>
      <div className="mb-0.5 flex items-center gap-1.5">
        <span className="text-xs font-medium text-slate-500">{copy.linkedChurch}</span>
        <InfoTooltip compact title={copy.linkedChurch} body={copy.linkedChurchInfo} />
      </div>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
          <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs font-semibold text-slate-600">{selected.length}</span>
          <span className={`min-w-0 flex-1 truncate ${names.length ? '' : 'text-slate-400'}`}>
            {names.length ? names.join(', ') : copy.noLinkedChurch}
          </span>
          <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180">
            <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <div className="mt-2">
          <ChurchChecklist churches={churchLinkOptions(churches)} selected={selected} onChange={onChange} />
        </div>
      </details>
    </div>
  );
}

type StockCardProps = {
  stock: SacramentStock;
  churches: ChurchInfo[];
  copy: Copy;
  uid: string;
  isAdmin: boolean;
  onRequestCreateChurch: (onCreated: (churchId: string) => void) => void;
};

export function StockCard({ stock, churches, copy, uid, isAdmin, onRequestCreateChurch }: StockCardProps) {
  const qc = useQueryClient();
  const [showItemForm, setShowItemForm] = useState(false);
  const [itemForm, setItemForm] = useState<ItemFormState>(initialItemForm);
  const [editingStock, setEditingStock] = useState(false);
  const [stockEditForm, setStockEditForm] = useState<StockFormState>(() => stockToStockForm(stock));
  const [deleting, setDeleting] = useState(false);
  // Closed by default, like each batch's movements: the page lists every stock, and a
  // stock keeps every batch it ever held, used-up ones included. Each browser remembers
  // which stocks were left open.
  const [showItems, setShowItemsState] = useState(() => isStockOpen(stock.id));
  const setShowItems = (open: boolean) => {
    setShowItemsState(open);
    rememberStockOpen(stock.id, open);
  };

  const itemsQuery = useQuery({
    queryKey: ['sacramentItems', stock.id],
    queryFn: () => fetchItems(stock.id),
  });

  const stockTransactionsQuery = useQuery({
    queryKey: ['sacramentStockTransactions', stock.id],
    queryFn: () => fetchTransactionsByStock(stock.id),
  });

  const items: SacramentItem[] = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const stockTransactions: SacramentTransaction[] = useMemo(
    () => stockTransactionsQuery.data ?? [],
    [stockTransactionsQuery.data],
  );
  const balanceByItem = useMemo(
    () => buildBalanceByItem(stockTransactions),
    [stockTransactions],
  );
  const stockSummary = useMemo(
    () => getStockSummary(items, balanceByItem),
    [balanceByItem, items],
  );

  const setField = <K extends keyof ItemFormState>(key: K, value: ItemFormState[K]) =>
    setItemForm(prev => ({ ...prev, [key]: value }));

  const addItemMutation = useMutation({
    mutationFn: () => createItem(buildItemPayload(itemForm, stock.id, churches)),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sacramentItems', stock.id] });
      setShowItems(true); // so the new batch is in view
      setShowItemForm(false);
      setItemForm(initialItemForm);
    },
  });

  const editStockMutation = useMutation({
    mutationFn: () =>
      updateStock(stock.id, {
        name: stockEditForm.name.trim(),
        location: stockEditForm.location.trim() || undefined,
        notes: stockEditForm.notes.trim(),
        // [] unlinks every church; see updateStock.
        churchIds: stockEditForm.churchIds,
        churchNames: linkedChurchNames(stockEditForm.churchIds, churches),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sacramentStocks'] });
      setEditingStock(false);
    },
  });

  const deleteStockMutation = useMutation({
    mutationFn: () => deleteStock(stock.id),
    onSuccess: async () => {
      rememberStockOpen(stock.id, false);
      await qc.invalidateQueries({ queryKey: ['sacramentStocks'] });
    },
  });

  return (
    <div className="rounded-xl border border-[color:var(--brand-sand)] bg-[rgba(247,244,234,0.6)] p-4 shadow-sm space-y-3">
      {/* header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          {editingStock ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className={labelCls()}>{copy.stockName}</label>
                <input
                  type="text"
                  className={inputCls('w-full')}
                  value={stockEditForm.name}
                  onChange={e => setStockEditForm(prev => ({ ...prev, name: e.target.value }))}
                />
              </div>
              <div>
                <label className={labelCls()}>{copy.stockLocation}</label>
                <input
                  type="text"
                  className={inputCls('w-full')}
                  value={stockEditForm.location}
                  onChange={e => setStockEditForm(prev => ({ ...prev, location: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2">
                <LinkedChurchesField
                  copy={copy}
                  churches={churches}
                  selected={stockEditForm.churchIds}
                  onChange={churchIds => setStockEditForm(prev => ({ ...prev, churchIds }))}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls()}>{copy.notes}</label>
                <textarea
                  className={inputCls('w-full')}
                  rows={2}
                  value={stockEditForm.notes}
                  onChange={e => setStockEditForm(prev => ({ ...prev, notes: e.target.value }))}
                />
              </div>
            </div>
          ) : (
            <>
              <h2 className="text-base font-semibold text-[color:var(--brand-ink)]">{stock.name}</h2>
              {stock.location && (
                <p className="text-xs text-slate-500">{stock.location}</p>
              )}
              {stock.churchIds?.length ? (
                <p className="text-xs text-slate-500">
                  {copy.linkedChurch}:{' '}
                  <span className="font-medium text-slate-700">
                    {linkedChurchNames(stock.churchIds, churches, stock.churchNames).join(', ')}
                  </span>
                </p>
              ) : null}
              {stock.notes && (
                <p className="mt-1 text-xs text-slate-500">{stock.notes}</p>
              )}
            </>
          )}
          <p className="mt-1 text-xs text-slate-500">
            {copy.currentBalance}:{' '}
            <span className="font-semibold text-slate-800">
              {stockTransactionsQuery.isLoading
                ? copy.loading
                : `${formatQuantity(stockSummary.liters, copy.liters)} · ${formatQuantity(stockSummary.kg, copy.kg)}`}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {editingStock ? (
            <>
              <button
                type="button"
                disabled={editStockMutation.isPending || !stockEditForm.name.trim()}
                onClick={() => editStockMutation.mutate()}
                className="rounded-lg bg-[color:var(--brand-green)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {editStockMutation.isPending ? copy.saving : copy.save}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingStock(false);
                  setStockEditForm(stockToStockForm(stock));
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
              >
                {copy.cancel}
              </button>
              {editStockMutation.isError && (
                <span className="text-xs text-red-600">
                  {(editStockMutation.error as Error)?.message ?? 'Error'}
                </span>
              )}
            </>
          ) : (
            <>
              {items.length > 0 && (
                <button
                  type="button"
                  aria-expanded={showItems}
                  onClick={() => setShowItems(!showItems)}
                  className="rounded-full border border-slate-200 px-2 py-1 text-xs text-slate-500 hover:bg-slate-50"
                >
                  {showItems ? copy.hideBatches : copy.showBatches} ({items.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowItemForm(v => !v)}
                className="rounded-full bg-[color:var(--brand-blue-deep)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-80"
              >
                + {copy.newItem}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setStockEditForm(stockToStockForm(stock));
                    setEditingStock(true);
                  }}
                  className="rounded-full border border-slate-200 px-2 py-1 text-xs text-slate-500 hover:bg-slate-50"
                >
                  {copy.editStock}
                </button>
              )}
              {isAdmin && (
                deleting ? (
                  <span className="text-xs text-slate-400">{copy.deleting}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(copy.confirmDelete)) {
                        setDeleting(true);
                        deleteStockMutation.mutate();
                      }
                    }}
                    className="rounded-full border border-red-100 px-2 py-1 text-xs text-red-400 hover:bg-red-50"
                  >
                    {copy.delete}
                  </button>
                )
              )}
            </>
          )}
        </div>
      </div>

      {/* new item form */}
      {showItemForm && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
          <BatchFormFields
            itemForm={itemForm}
            churches={churches}
            copy={copy}
            onRequestCreateChurch={onRequestCreateChurch}
            setField={setField}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={addItemMutation.isPending}
              onClick={() => addItemMutation.mutate()}
              className="rounded-lg bg-[color:var(--brand-green)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {addItemMutation.isPending ? copy.saving : copy.save}
            </button>
            <button
              type="button"
              onClick={() => { setShowItemForm(false); setItemForm(initialItemForm); }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
            >
              {copy.cancel}
            </button>
            {addItemMutation.isError && (
              <span className="text-xs text-red-600">
                {(addItemMutation.error as Error)?.message ?? 'Error'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* items table; while it loads the header has no toggle yet, and a folded card stays still */}
      {itemsQuery.isLoading ? null : items.length === 0 ? (
        <p className="text-sm text-slate-400">{copy.noItems}</p>
      ) : showItems ? (
        <BatchTable
          items={items}
          balanceByItem={balanceByItem}
          churches={churches}
          copy={copy}
          uid={uid}
          isAdmin={isAdmin}
          onRequestCreateChurch={onRequestCreateChurch}
        />
      ) : null}
    </div>
  );
}
