import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createItem,
  deleteItem,
  deleteStock,
  SacramentInUseError,
  fetchItems,
  fetchTransactionsByStock,
  updateItem,
  updateStock,
  type SacramentForm,
  type SacramentItem,
  type SacramentStock,
  type SacramentTransaction,
} from '../../lib/sacrament';
import { DateInput } from '../../components/DateInput';
import { createChurch, type ChurchInfo } from '../../lib/works';
import { useSiteLocale } from '../../providers/useSiteLocale';
import { ChurchFormSection, type ChurchesCopy } from '../churches/ChurchesSections';
import { buildChurchPayload, initialChurchForm, type ChurchFormState } from '../churches/form';
import type { Copy } from './copy';
import { LinkedChurchesField } from './LinkedChurchesField';
import { StockScopeField } from './StockScopeField';
import { MovementList } from './MovementList';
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
  getItemUnit,
  getStockSummary,
  initialItemForm,
  inputCls,
  itemToItemForm,
  labelCls,
  linkedChurchNames,
  stockScopeLabel,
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
  stocks: SacramentStock[];
  balance: number;
  churches: ChurchInfo[];
  copy: Copy;
  uid: string;
  canEdit: boolean;
  expanded: boolean;
  onRequestCreateChurch: (onCreated: (churchId: string) => void) => void;
  onToggle: () => void;
};

function BatchTableRow({ item, stocks, balance, churches, copy, uid, canEdit, expanded, onRequestCreateChurch, onToggle }: BatchTableRowProps) {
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
    onError: () => setDeleting(false),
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
          {item.sourceStockName ? (
            <div className="text-xs font-normal text-slate-500">{copy.transferredFrom} {item.sourceStockName}</div>
          ) : null}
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
            {canEdit && (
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
          {deleteMutation.isError && (
            <p className="mt-1 text-xs text-red-600 md:text-right">
              {deleteMutation.error instanceof SacramentInUseError
                ? (deleteMutation.error.reason === 'work' ? copy.batchInUse : copy.batchTransferred)
                : deleteMutation.error.message}
            </p>
          )}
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
            <MovementList item={item} stocks={stocks} churches={churches} copy={copy} uid={uid} canEdit={canEdit} />
          </td>
        </tr>
      )}
    </>
  );
}

type BatchTableProps = {
  items: SacramentItem[];
  stocks: SacramentStock[];
  balanceByItem: Map<string, number>;
  churches: ChurchInfo[];
  copy: Copy;
  uid: string;
  canEdit: boolean;
  onRequestCreateChurch: (onCreated: (churchId: string) => void) => void;
};

function BatchTable({ items, stocks, balanceByItem, churches, copy, uid, canEdit, onRequestCreateChurch }: BatchTableProps) {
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
              stocks={stocks}
              balance={balanceByItem.get(item.id) ?? 0}
              churches={churches}
              copy={copy}
              uid={uid}
              canEdit={canEdit}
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

type StockCardProps = {
  stock: SacramentStock;
  /** Every stock, for the destination of a transfer. */
  stocks: SacramentStock[];
  churches: ChurchInfo[];
  copy: Copy;
  uid: string;
  canEdit: boolean;
  onRequestCreateChurch: (onCreated: (churchId: string) => void) => void;
};

export function StockCard({ stock, stocks, churches, copy, uid, canEdit, onRequestCreateChurch }: StockCardProps) {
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
        // Left blank, the scope is cleared (see updateStock).
        scope: stockEditForm.scope || undefined,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['sacramentStocks'] });
      setEditingStock(false);
    },
  });

  const deleteStockMutation = useMutation({
    mutationFn: () => deleteStock(stock.id),
    onError: () => setDeleting(false),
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
              <div>
                <StockScopeField copy={copy} value={stockEditForm.scope} onChange={scope => setStockEditForm(prev => ({ ...prev, scope }))} />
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
              <h2 className="text-base font-semibold text-[color:var(--brand-ink)]">
                {stock.name}
                {stock.scope ? (
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 align-middle text-xs font-medium text-slate-600">
                    {stockScopeLabel(copy, stock.scope)}
                  </span>
                ) : null}
              </h2>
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
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setShowItemForm(v => !v)}
                  className="rounded-full bg-[color:var(--brand-blue-deep)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-80"
                >
                  + {copy.newItem}
                </button>
              )}
              {canEdit && (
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
              {canEdit && (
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
              {deleteStockMutation.isError && (
                <p className="w-full text-right text-xs text-red-600">
                  {deleteStockMutation.error instanceof SacramentInUseError
                    ? (deleteStockMutation.error.reason === 'work' ? copy.stockInUse : copy.stockTransferred)
                    : deleteStockMutation.error.message}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      {/* new item form */}
      {canEdit && showItemForm && (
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
          stocks={stocks}
          balanceByItem={balanceByItem}
          churches={churches}
          copy={copy}
          uid={uid}
          canEdit={canEdit}
          onRequestCreateChurch={onRequestCreateChurch}
        />
      ) : null}
    </div>
  );
}
