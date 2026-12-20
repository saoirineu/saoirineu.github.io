import { useEffect, useState, type ReactNode } from 'react';

import type { ChurchManager } from '../../lib/churchManagers';
import { owesQuota, type QuotaCatalog, type WorkQuotaRates } from '../../lib/icefluQuota';
import type { UserProfile } from '../../lib/users';
import type { Work, WorkReviewStatus } from '../../lib/works';
import { OTHER_WORK_TYPE_ID, newWorkTypeId, type WorkType, type WorkTypeCatalog } from '../../lib/workTypes';
import { DateInput } from '../../components/DateInput';
import { formatIsoDatesInText } from '../../lib/dateFormat';
import { useSiteLocale } from '../../providers/useSiteLocale';
import type { ChurchOption } from '../../providers/useChurchRecordAccess';
import { formatQuantity, inputCls, labelCls } from '../sacrament/form';
import type { WorksCopy } from './copy';
import {
  addSacramentRow,
  availableForWork,
  canAddSacramentRow,
  chooseFirstSacrament,
  EXTERNAL_SACRAMENT_OPTION,
  filterWorks,
  formatEuro,
  formatPercent,
  formatWorkDate,
  formWorkQuota,
  freePlacesFor,
  initiatedKind,
  isOfficialCalendar,
  keptSacrament,
  parseCount,
  parseDecimal,
  parseQuotaCatalog,
  profileName,
  quotaCatalogToForm,
  removeSacramentRow,
  sacramentItemLabel,
  sacramentRowOptions,
  sacramentUnit,
  sortManagersByChurch,
  summarizeWorks,
  whiteAttendees,
  workQuota,
  workTypeDisplay,
  workYears,
  type FreePlacesApplied,
  type SacramentOption,
  type WorkFilter,
  type WorkFormError,
  type QuotaCatalogForm,
  type WorkFormState,
  type WorkQuotaPreview
} from './form';


function errorCls(hasError: boolean) {
  return hasError ? 'border-red-300 ring-1 ring-red-200' : '';
}

function FieldError({ copy, errors, keys }: { copy: WorksCopy; errors: WorkFormError[]; keys: WorkFormError[] }) {
  const found = keys.find(key => errors.includes(key));
  return found ? <p className="mt-0.5 text-xs text-red-600">{copy.errors[found]}</p> : null;
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</legend>
      {children}
    </fieldset>
  );
}

function ContributionValue({ id, label, value, computedLabel, hint, emphasized = false }: {
  id: string;
  label: string;
  value: string;
  computedLabel?: string;
  hint?: string;
  emphasized?: boolean;
}) {
  return (
    <div>
      <label className={labelCls()} htmlFor={id}>
        {label}
        {computedLabel ? <span className="font-normal text-slate-400"> ({computedLabel})</span> : null}
      </label>
      <output id={id} className={`block rounded-lg border border-dashed border-slate-200 bg-white px-3 py-1.5 text-sm ${emphasized ? 'font-semibold text-slate-800' : 'text-slate-700'}`}>
        {value}
      </output>
      {hint ? <p className="mt-0.5 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

/** The label of the `initiated` count for these rates: ICEFLU members, or fardados. */
function initiatedLabel(copy: WorksCopy, rates: WorkQuotaRates) {
  return initiatedKind(rates) === 'member' ? copy.initiatedAttendees : copy.initiatedFardati;
}

/** The minimum's breakdown, e.g. "minimum €20 × (11 − 2 free) members + €25 × 7 visitors". */
function minimumText(copy: WorksCopy, numberLocale: string, rates: WorkQuotaRates, quota: {
  initiated: number;
  initiatedRate: number;
  visitors: number;
  visitorRate: number;
  everyoneAsVisitors: boolean;
  freePlaces: FreePlacesApplied | null;
}) {
  return copy.minimumFor(
    formatEuro(quota.initiatedRate, numberLocale),
    quota.initiated,
    formatEuro(quota.visitorRate, numberLocale),
    quota.visitors,
    quota.everyoneAsVisitors ? 'everyone' : initiatedKind(rates),
    quota.freePlaces?.applied ?? 0
  );
}

/**
 * Show the rates even while the figures needed for the share or minimum are missing.
 * The member rate of an ICEFLU church depends on the calendar, so until the work type is
 * chosen both are shown.
 */
function QuotaBreakdown({ copy, numberLocale, quota, rates, officialCalendar, totalAttendees }: {
  copy: WorksCopy;
  numberLocale: string;
  quota: WorkQuotaPreview | null;
  rates: WorkQuotaRates;
  officialCalendar: boolean | null;
  /** As typed, or null while it is not a valid count. */
  totalAttendees: number | null;
}) {
  if (quota === null || rates.category === 'other') {
    return <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">{copy.noQuota}</p>;
  }
  const euro = (amount: number | null) => amount === null ? '—' : formatEuro(amount, numberLocale);
  const initiatedRate = (() => {
    switch (rates.category) {
      case 'iceflu':
        return {
          label: copy.memberRate,
          value: quota.initiatedRate === null
            ? `${euro(rates.memberOfficialRate)} / ${euro(rates.memberOtherRate)}`
            : euro(quota.initiatedRate),
          hint: officialCalendar === null
            ? copy.memberRateBoth(euro(rates.memberOfficialRate), euro(rates.memberOtherRate))
            : officialCalendar ? copy.memberRateOfficialHint : copy.memberRateOtherHint
        };
      case 'approaching':
        return { label: copy.fardatoRate, value: euro(rates.fardatoRate), hint: undefined };
      case 'legacy':
        return { label: copy.memberRate, value: euro(rates.memberRate), hint: copy.memberRateOfficialHint };
    }
  })();
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <ContributionValue
          id="work-share-percent"
          label={copy.sharePercent}
          value={formatPercent(rates.sharePercent, numberLocale)}
        />
        <ContributionValue
          id="work-share-amount"
          label={`${copy.shareAmount} (€)`}
          value={euro(quota.share)}
          computedLabel={copy.computed}
          hint={copy.shareOfCollected(formatPercent(rates.sharePercent, numberLocale))}
        />
        {/* Free places come with the rates of works recorded since 2026-12-17; older records have none. */}
        {(rates.category === 'iceflu' || rates.category === 'approaching') && rates.freePlaces ? (
          <ContributionValue
            id="work-free-places"
            label={copy.freePlaces}
            value={totalAttendees === null ? '—' : String(freePlacesFor(rates, totalAttendees) ?? 0)}
            computedLabel={copy.computed}
            hint={totalAttendees === null ? copy.freePlacesPending : copy.freePlacesHint(initiatedKind(rates) === 'member' ? 'member' : 'fardato')}
          />
        ) : (
          <div className="hidden sm:block" />
        )}
        <ContributionValue
          id="work-member-rate"
          label={initiatedRate.label}
          value={initiatedRate.value}
          hint={initiatedRate.hint}
        />
        <ContributionValue
          id="work-visitor-rate"
          label={copy.visitorRate}
          value={euro(rates.visitorRate)}
          hint={rates.category === 'legacy' ? copy.visitorRateLegacyHint : copy.visitorRateHint}
        />
        <ContributionValue
          id="work-minimum-quota"
          label={copy.minimumQuota}
          value={euro(quota.minimum)}
          computedLabel={copy.computed}
          hint={quota.initiated === null || quota.visitors === null || quota.initiatedRate === null
            ? copy.minimumPending
            : minimumText(copy, numberLocale, rates, { ...quota, initiated: quota.initiated, initiatedRate: quota.initiatedRate, visitors: quota.visitors })}
        />
        <div className="sm:col-span-3">
          <ContributionValue
            id="work-quota-due"
            label={copy.quotaDue}
            value={euro(quota.owed)}
            computedLabel={copy.computed}
            hint={copy.quotaDueHint}
            emphasized
          />
        </div>
      </div>
      <p className="text-xs text-slate-500">{copy.quotaRatesHint}</p>
    </>
  );
}

// ─── record form ───────────────────────────────────────────────────────────────

type WorkRecordFormProps = {
  copy: WorksCopy;
  numberLocale: string;
  form: WorkFormState;
  setField: <K extends keyof WorkFormState>(key: K, value: WorkFormState[K]) => void;
  /** Sets several fields at once, e.g. the batches and the outside-Sacrament choice. */
  setFields: (patch: Partial<WorkFormState>) => void;
  errors: WorkFormError[];
  churchOptions: ChurchOption[];
  workTypes: WorkType[];
  sacramentOptions: SacramentOption[];
  sacramentLoading: boolean;
  /** The record's own rates when editing, those in force for the church's category otherwise. */
  quotaRates: WorkQuotaRates;
  editing: Work | null;
  today: string;
  saving: boolean;
  saveError: boolean;
  saved: boolean;
  onSubmit: () => void;
  onCancel: () => void;
};

export function WorkRecordForm({
  copy,
  numberLocale,
  form,
  setField,
  setFields,
  errors,
  churchOptions,
  workTypes,
  sacramentOptions,
  sacramentLoading,
  quotaRates,
  editing,
  today,
  saving,
  saveError,
  saved,
  onSubmit,
  onCancel
}: WorkRecordFormProps) {
  const { locale } = useSiteLocale();
  const has = (...keys: WorkFormError[]) => keys.some(key => errors.includes(key));
  const whites = whiteAttendees(form);
  const officialCalendar = isOfficialCalendar(form.workTypeId, workTypes, editing ?? undefined);
  const calendar = form.workTypeId ? officialCalendar : null;
  const quota = formWorkQuota(form, calendar, quotaRates);
  const activeTypes = workTypes.filter(type => type.active);
  // A record keeps its type even after an admin deactivates or renames it.
  const retiredType = editing && form.workTypeId === editing.workTypeId && form.workTypeId !== OTHER_WORK_TYPE_ID
    && !activeTypes.some(type => type.id === form.workTypeId)
    ? { id: editing.workTypeId, label: editing.workTypeLabel }
    : null;

  const setRow = (index: number, row: WorkFormState['sacraments'][number]) =>
    setField('sacraments', form.sacraments.map((other, position) => (position === index ? row : other)));
  const keptRows = form.sacraments.map(row => keptSacrament(row.itemId, sacramentOptions, editing));

  return (
    <form
      noValidate
      className="space-y-3 rounded-xl border border-[color:var(--brand-sand)] bg-white p-4 shadow-sm"
      onSubmit={event => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <h2 className="text-base font-semibold text-[color:var(--brand-ink)]">
        {editing ? copy.editRecord : copy.newRecord}
      </h2>

      <FormSection title={copy.sectionWork}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls()} htmlFor="work-church">{copy.church}</label>
            <select
              id="work-church"
              className={inputCls(`w-full ${errorCls(has('church'))}`)}
              value={form.churchId}
              disabled={!!editing || churchOptions.length === 1}
              onChange={event => setField('churchId', event.target.value)}
            >
              <option value="">{copy.selectChurch}</option>
              {churchOptions.map(church => (
                <option key={church.id} value={church.id}>{church.name}</option>
              ))}
            </select>
            <FieldError copy={copy} errors={errors} keys={['church']} />
          </div>
          <div>
            <label className={labelCls()} htmlFor="work-date">{copy.date}</label>
            <DateInput
              id="work-date"
              max={today}
              className={inputCls(`w-full ${errorCls(has('date', 'dateInFuture'))}`)}
              value={form.date}
              onChange={value => setField('date', value)}
            />
            <FieldError copy={copy} errors={errors} keys={['date', 'dateInFuture']} />
          </div>
          <div>
            <label className={labelCls()} htmlFor="work-type">{copy.workType}</label>
            <select
              id="work-type"
              className={inputCls(`w-full ${errorCls(has('workType'))}`)}
              value={form.workTypeId}
              onChange={event => setField('workTypeId', event.target.value)}
            >
              <option value="">{copy.selectWorkType}</option>
              {retiredType ? <option value={retiredType.id}>{retiredType.label}</option> : null}
              <optgroup label={copy.officialCalendar}>
                {activeTypes.filter(type => type.category === 'official').map(type => (
                  <option key={type.id} value={type.id}>{type.label}</option>
                ))}
              </optgroup>
              <optgroup label={copy.otherWorks}>
                {activeTypes.filter(type => type.category === 'other').map(type => (
                  <option key={type.id} value={type.id}>{type.label}</option>
                ))}
                <option value={OTHER_WORK_TYPE_ID}>{copy.other}</option>
              </optgroup>
            </select>
            <FieldError copy={copy} errors={errors} keys={['workType']} />
            {form.workTypeId ? (
              <p className="mt-0.5 text-xs text-slate-500">{officialCalendar ? copy.officialCalendar : copy.offCalendar}</p>
            ) : null}
          </div>
          {form.workTypeId === OTHER_WORK_TYPE_ID ? (
            <div>
              <label className={labelCls()} htmlFor="work-type-other">{copy.workTypeOther}</label>
              <input
                id="work-type-other"
                type="text"
                maxLength={200}
                className={inputCls(`w-full ${errorCls(has('workTypeOther'))}`)}
                value={form.workTypeOther}
                onChange={event => setField('workTypeOther', event.target.value)}
              />
              <FieldError copy={copy} errors={errors} keys={['workTypeOther']} />
            </div>
          ) : null}
          <div>
            <label className={labelCls()} htmlFor="work-venue">{copy.venue} <span className="font-normal text-slate-400">({copy.optional})</span></label>
            <input
              id="work-venue"
              type="text"
              maxLength={200}
              className={inputCls('w-full')}
              value={form.venueText}
              onChange={event => setField('venueText', event.target.value)}
            />
          </div>
          <div>
            <label className={labelCls()} htmlFor="work-hymnal">{copy.hymnal} <span className="font-normal text-slate-400">({copy.optional})</span></label>
            <input
              id="work-hymnal"
              type="text"
              maxLength={500}
              placeholder="O Cruzeiro"
              className={inputCls('w-full')}
              value={form.hymnalText}
              onChange={event => setField('hymnalText', event.target.value)}
            />
          </div>
        </div>
      </FormSection>

      <FormSection title={copy.sectionParticipants}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={labelCls()} htmlFor="work-total">{copy.totalAttendees}</label>
            <input
              id="work-total"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              className={inputCls(`w-full ${errorCls(has('totalAttendees'))}`)}
              value={form.totalAttendees}
              onChange={event => setField('totalAttendees', event.target.value)}
            />
            <FieldError copy={copy} errors={errors} keys={['totalAttendees']} />
          </div>
          <div>
            <label className={labelCls()} htmlFor="work-initiated">{initiatedLabel(copy, quotaRates)}</label>
            <input
              id="work-initiated"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              className={inputCls(`w-full ${errorCls(has('initiatedAttendees', 'initiatedAboveTotal'))}`)}
              value={form.initiatedAttendees}
              onChange={event => setField('initiatedAttendees', event.target.value)}
            />
            <FieldError copy={copy} errors={errors} keys={['initiatedAttendees', 'initiatedAboveTotal']} />
          </div>
          <div>
            <span className={labelCls()}>{copy.whiteAttendees} <span className="font-normal text-slate-400">({copy.computed})</span></span>
            <output className="block rounded-lg border border-dashed border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700">
              {whites ?? '—'}
            </output>
          </div>
        </div>
      </FormSection>

      <FormSection title={copy.sectionDaime}>
        {form.churchId && !form.externalSacrament && !sacramentLoading && sacramentOptions.length === 0 && !keptRows.some(Boolean) ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{copy.noLinkedStock}</p>
        ) : null}
        <p className="text-xs text-slate-500">{form.externalSacrament ? copy.externalSacramentHint : copy.sacramentsHint}</p>
        {form.sacraments.map((row, index) => {
          const options = sacramentRowOptions(sacramentOptions, form.sacraments, index);
          const selected = sacramentOptions.find(option => option.item.id === row.itemId);
          const kept = keptRows[index];
          const unit = selected ? sacramentUnit(selected.item) : kept?.unit ?? 'L';
          const quantity = parseDecimal(row.quantity);
          const exceedsBalance = selected && quantity !== null
            && quantity > availableForWork(selected, editing ?? undefined) + 1e-9;
          const stocks = [...new Map(options.map(option => [option.stock.id, option.stock])).values()];
          const batchId = index === 0 ? 'work-batch' : `work-batch-${index + 1}`;
          const quantityId = index === 0 ? 'work-quantity' : `work-quantity-${index + 1}`;
          return (
            <div key={index} className={form.sacraments.length > 1 ? 'rounded-lg border border-slate-200 p-3' : ''}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-start">
                <div>
                  <label className={labelCls()} htmlFor={batchId}>{copy.sacramentItem}</label>
                  <select
                    id={batchId}
                    className={inputCls(`w-full ${errorCls(has('sacramentItem') && !row.itemId && !form.externalSacrament)}`)}
                    value={index === 0 && form.externalSacrament ? EXTERNAL_SACRAMENT_OPTION : row.itemId}
                    disabled={!form.churchId}
                    onChange={event => (index === 0
                      ? setFields(chooseFirstSacrament(form, event.target.value))
                      : setRow(index, { ...row, itemId: event.target.value }))}
                  >
                    <option value="">{sacramentLoading ? copy.loading : copy.selectBatch}</option>
                    {/* Daime from outside the ICEFLU stocks stands for the whole work, so only a lone first row offers it. */}
                    {index === 0 && form.sacraments.length === 1 ? (
                      <option value={EXTERNAL_SACRAMENT_OPTION}>{copy.externalSacrament}</option>
                    ) : null}
                    {kept ? (
                      <option value={kept.itemId}>{formatIsoDatesInText(kept.itemLabel, locale) || kept.itemId}</option>
                    ) : null}
                    {/* Grouped by stock: each batch is drawn from its own stock. */}
                    {stocks.map(stock => (
                      <optgroup key={stock.id} label={stock.name}>
                        {options.filter(option => option.stock.id === stock.id).map(option => (
                          <option key={option.item.id} value={option.item.id}>
                            {formatIsoDatesInText(sacramentItemLabel(option.item, option.stock), locale)} — {copy.balance} {formatQuantity(availableForWork(option, editing ?? undefined), sacramentUnit(option.item))}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  {!row.itemId && !form.externalSacrament ? <FieldError copy={copy} errors={errors} keys={['sacramentItem']} /> : null}
                </div>
                {form.externalSacrament ? null : (
                <div>
                  <label className={labelCls()} htmlFor={quantityId}>{copy.quantity} ({unit})</label>
                  <input
                    id={quantityId}
                    type="text"
                    inputMode="decimal"
                    placeholder="0,50"
                    className={inputCls(`w-full ${errorCls(has('sacramentQuantity') && !(quantity !== null && quantity > 0))}`)}
                    value={row.quantity}
                    onChange={event => setRow(index, { ...row, quantity: event.target.value })}
                  />
                  {!(quantity !== null && quantity > 0) ? <FieldError copy={copy} errors={errors} keys={['sacramentQuantity']} /> : null}
                </div>
                )}
                {form.sacraments.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setField('sacraments', removeSacramentRow(form.sacraments, index))}
                    className="self-end rounded-full border border-red-100 px-3 py-1.5 text-xs text-red-500 hover:bg-red-50"
                  >
                    {copy.removeSacrament}
                  </button>
                ) : null}
              </div>
              {exceedsBalance ? <p className="mt-1 text-xs text-amber-700">{copy.aboveBalance}</p> : null}
            </div>
          );
        })}
        {!form.externalSacrament
          && canAddSacramentRow(form.sacraments)
          && sacramentRowOptions(sacramentOptions, form.sacraments, -1).length > 0 ? (
          <button
            type="button"
            disabled={!form.churchId}
            onClick={() => setField('sacraments', addSacramentRow(form.sacraments))}
            className="rounded-full border border-slate-200 px-3 py-1.5 text-xs text-[color:var(--brand-blue-deep)] hover:bg-slate-50 disabled:opacity-50"
          >
            + {copy.addSacrament}
          </button>
        ) : null}
      </FormSection>

      <FormSection title={copy.sectionContributions}>
        {form.externalSacrament ? (
          <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">{copy.externalSacramentList}</p>
        ) : (
        <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={labelCls()} htmlFor="work-collected">{copy.contributionsCollected} (€)</label>
            <input
              id="work-collected"
              type="text"
              inputMode="decimal"
              className={inputCls(`w-full ${errorCls(has('contributionsCollected'))}`)}
              value={form.contributionsCollected}
              onChange={event => setField('contributionsCollected', event.target.value)}
            />
            <FieldError copy={copy} errors={errors} keys={['contributionsCollected']} />
          </div>
        </div>
        <QuotaBreakdown
          copy={copy}
          numberLocale={numberLocale}
          quota={quota}
          rates={quotaRates}
          officialCalendar={calendar}
          totalAttendees={parseCount(form.totalAttendees)}
        />
        </>
        )}
      </FormSection>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-[color:var(--brand-green)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {saving ? copy.saving : copy.save}
        </button>
        {editing ? (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600"
          >
            {copy.cancel}
          </button>
        ) : null}
        {errors.length ? <span className="text-xs text-red-600">{copy.fixErrors}</span> : null}
        {saveError ? <span className="text-xs text-red-600">{copy.saveError}</span> : null}
        {saved && !errors.length ? <span className="text-xs text-green-700">{copy.saved}</span> : null}
      </div>
    </form>
  );
}

// ─── record list ───────────────────────────────────────────────────────────────

type WorkRecordListProps = {
  copy: WorksCopy;
  numberLocale: string;
  works: Work[];
  filter: WorkFilter;
  setFilter: (filter: WorkFilter) => void;
  churchOptions: ChurchOption[];
  isAdmin: boolean;
  busyId: string | null;
  actionError: boolean;
  onEdit: (work: Work) => void;
  onDelete: (work: Work) => void;
  onReview: (work: Work, status: WorkReviewStatus) => void;
  /** The manager's definitive approval, which locks the record for managers. */
  onFinalize: (work: Work) => void;
  /** Admins only: lifts the definitive approval. */
  onReopen: (work: Work) => void;
  /** The selected records, in the list's order. */
  onExport: (works: Work[]) => void;
};

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className="font-medium text-slate-800">{value}</div>
    </div>
  );
}

export function WorkRecordList({
  copy,
  numberLocale,
  works,
  filter,
  setFilter,
  churchOptions,
  isAdmin,
  busyId,
  actionError,
  onEdit,
  onDelete,
  onReview,
  onFinalize,
  onReopen,
  onExport
}: WorkRecordListProps) {
  const { locale } = useSiteLocale();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const visible = filterWorks(works, filter);
  // Only what the filters show can be exported, even if more was ticked before filtering.
  const selectedVisible = visible.filter(work => selected.has(work.id));
  const allSelected = visible.length > 0 && selectedVisible.length === visible.length;
  const toggle = (id: string) => setSelected(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const totals = summarizeWorks(visible);
  // Members and fardados are summed together; the label says which the list holds.
  const kinds = new Set(visible.map(work => initiatedKind(work.icefluQuota)));
  const initiatedTotalLabel = kinds.size > 1
    ? copy.initiatedMixed
    : kinds.has('fardato') ? copy.initiatedFardati : copy.initiatedAttendees;
  const years = workYears(works);
  const daimeTotal = [
    totals.liters ? formatQuantity(totals.liters, 'L') : '',
    totals.kg ? formatQuantity(totals.kg, 'kg') : ''
  ].filter(Boolean).join(' · ') || '—';

  return (
    <section className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <h2 className="text-base font-semibold text-[color:var(--brand-ink)]">{copy.records}</h2>
        <div className="flex flex-wrap gap-2">
          {churchOptions.length > 1 ? (
            <select
              aria-label={copy.church}
              className={inputCls()}
              value={filter.churchId}
              onChange={event => setFilter({ ...filter, churchId: event.target.value })}
            >
              <option value="">{copy.allChurches}</option>
              {churchOptions.map(church => <option key={church.id} value={church.id}>{church.name}</option>)}
            </select>
          ) : null}
          <select
            aria-label={copy.date}
            className={inputCls()}
            value={filter.year}
            onChange={event => setFilter({ ...filter, year: event.target.value })}
          >
            <option value="">{copy.allYears}</option>
            {years.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
          <select
            aria-label={copy.reviewed}
            className={inputCls()}
            value={filter.status}
            onChange={event => setFilter({ ...filter, status: event.target.value as WorkFilter['status'] })}
          >
            <option value="">{copy.allStatuses}</option>
            <option value="pre-approved">{copy.preApproved}</option>
            <option value="reviewed">{copy.reviewed}</option>
          </select>
        </div>
      </div>

      {actionError ? <p className="text-xs text-red-600">{copy.actionError}</p> : null}

      {visible.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          {copy.noRecords}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
            <label className="flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map(work => work.id)))}
              />
              {copy.selectAll}
            </label>
            <span className="text-xs text-slate-500">{copy.selectedCount(selectedVisible.length)}</span>
            <button
              type="button"
              disabled={selectedVisible.length === 0}
              onClick={() => onExport(selectedVisible)}
              className="ml-auto rounded-full border border-[color:var(--brand-green)] px-3 py-1 text-xs font-medium text-[color:var(--brand-green)] hover:bg-emerald-50 disabled:opacity-40"
            >
              {copy.exportExcel}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[color:var(--brand-sand)] bg-[rgba(247,244,234,0.6)] p-3 text-sm sm:grid-cols-3">
            <Figure label={copy.totals} value={`${totals.count} ${copy.works}`} />
            <Figure label={copy.totalAttendees} value={`${totals.attendees} (${initiatedTotalLabel} ${totals.initiated})`} />
            <Figure label={copy.sacramentItem} value={daimeTotal} />
            <Figure label={copy.contributionsCollected} value={formatEuro(totals.collected, numberLocale)} />
            <Figure label={copy.icefluBrazilQuota} value={formatEuro(totals.quota, numberLocale)} />
          </div>

          <ul className="space-y-3">
            {visible.map(work => {
              const reviewed = work.reviewStatus === 'reviewed';
              const finalized = !!work.finalizedAt;
              const busy = busyId === work.id;
              // Once approved definitively, a record is locked for managers; admins keep every action.
              const canEdit = isAdmin || !finalized;
              const canDelete = isAdmin || (!reviewed && !finalized);
              const quota = workQuota(work);
              return (
                <li key={work.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1"
                      aria-label={copy.selectRecord}
                      checked={selected.has(work.id)}
                      onChange={() => toggle(work.id)}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{workTypeDisplay(work)}</div>
                      <div className="text-xs text-slate-500">{work.officialCalendar ? copy.officialCalendar : copy.offCalendar}</div>
                      <div className="text-sm text-slate-600">
                        {formatWorkDate(work.date, locale)} · {work.churchName || work.churchId || '—'}
                        {work.venueText ? ` · ${work.venueText}` : ''}
                      </div>
                      {work.hymnalText ? <div className="text-xs text-slate-500">{copy.hymnal}: {work.hymnalText}</div> : null}
                    </div>
                    </div>
                    <div className="flex flex-wrap gap-1 self-start sm:flex-col sm:items-end">
                      <span
                        className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
                          reviewed ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {reviewed ? copy.reviewed : copy.preApproved}
                      </span>
                      {finalized ? (
                        <span className="whitespace-nowrap rounded-full bg-[rgba(63,132,194,0.12)] px-2 py-0.5 text-xs font-medium text-[color:var(--brand-blue-deep)]">
                          {copy.finalized}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <Figure label={copy.totalAttendees} value={work.attendees.total} />
                    <Figure
                      label={`${initiatedLabel(copy, work.icefluQuota)} / ${copy.whiteAttendees}`}
                      value={`${work.attendees.initiated} / ${Math.max(0, work.attendees.total - work.attendees.initiated)}`}
                    />
                    <Figure
                      label={copy.sacramentItem}
                      value={work.externalSacrament ? (
                        <span className="text-xs font-normal">{copy.externalSacrament}</span>
                      ) : work.sacraments.length ? work.sacraments.map((entry, index) => (
                        <span key={entry.itemId} title={formatIsoDatesInText(entry.itemLabel, locale)}>
                          {index > 0 ? ' + ' : ''}{formatQuantity(entry.quantity, entry.unit)}
                        </span>
                      )) : '—'}
                    />
                    <Figure label={copy.contributionsCollected} value={work.externalSacrament ? '—' : formatEuro(work.contributions.collected, numberLocale)} />
                    <Figure
                      label={copy.icefluBrazilQuota}
                      value={work.externalSacrament ? (
                        <span className="text-xs font-normal text-slate-500">{copy.externalSacramentList}</span>
                      ) : quota === null || !owesQuota(work.icefluQuota) ? (
                        <span className="text-xs font-normal text-slate-500">{copy.noQuota}</span>
                      ) : (
                        <>
                          {formatEuro(quota.owed, numberLocale)}
                          <span className="block text-[11px] font-normal text-slate-400">
                            {quota.minimum > quota.share
                              ? minimumText(copy, numberLocale, work.icefluQuota, quota)
                              : copy.shareOfCollected(formatPercent(work.icefluQuota.sharePercent, numberLocale))}
                          </span>
                        </>
                      )}
                    />
                  </div>
                  {work.sacraments.filter(entry => entry.itemLabel).map(entry => (
                    <p key={entry.itemId} className="mt-1 truncate text-xs text-slate-400">{formatIsoDatesInText(entry.itemLabel, locale)}</p>
                  ))}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {canEdit ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onEdit(work)}
                        className="rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {copy.edit}
                      </button>
                    ) : null}
                    {canDelete ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDelete(work)}
                        className="rounded-full border border-red-100 px-3 py-1 text-xs text-red-500 hover:bg-red-50 disabled:opacity-50"
                      >
                        {busy ? copy.deleting : copy.delete}
                      </button>
                    ) : null}
                    {!finalized ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onFinalize(work)}
                        className="rounded-full border border-[color:var(--brand-blue-deep)] px-3 py-1 text-xs font-medium text-[color:var(--brand-blue-deep)] hover:bg-[rgba(63,132,194,0.12)] disabled:opacity-50"
                      >
                        {copy.finalize}
                      </button>
                    ) : isAdmin ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onReopen(work)}
                        className="rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {copy.reopen}
                      </button>
                    ) : null}
                    {isAdmin ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onReview(work, reviewed ? 'pre-approved' : 'reviewed')}
                        className={`rounded-full px-3 py-1 text-xs font-medium disabled:opacity-50 ${
                          reviewed
                            ? 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                            : 'bg-[color:var(--brand-blue-deep)] text-white hover:opacity-80'
                        }`}
                      >
                        {reviewed ? copy.unmarkReviewed : copy.markReviewed}
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

// ─── church managers (admin) ───────────────────────────────────────────────────

type ChurchManagersPanelProps = {
  copy: WorksCopy;
  managers: ChurchManager[];
  users: UserProfile[];
  churches: ChurchOption[];
  loading: boolean;
  saving: boolean;
  error: boolean;
  onSave: (manager: ChurchManager) => void;
};

function userLabel(user: { name: string; email?: string; uid: string }) {
  return user.name && user.email ? `${user.name} <${user.email}>` : user.name || user.email || user.uid;
}

// One church per account (requester, 2026-12-11). Grants saved earlier may list several;
// they keep working until an admin saves them with a single church.
export function ChurchManagersPanel({ copy, managers, users, churches, loading, saving, error, onSave }: ChurchManagersPanelProps) {
  const [editingUid, setEditingUid] = useState('');
  const [selected, setSelected] = useState('');
  const churchName = (id: string) => churches.find(church => church.id === id)?.name ?? id;
  const current = managers.find(manager => manager.uid === editingUid);
  const profiles = new Map(users.map(user => [user.uid, user]));
  const accountOptions = users
    .map(user => ({ uid: user.uid, email: user.email, name: profileName(user) }))
    .sort((a, b) => userLabel(a).localeCompare(userLabel(b), undefined, { sensitivity: 'base' }));
  // The name each manager gave in their profile (the one stored with the grant may be older),
  // listed by church: one church per row, alphabetically.
  const rows = sortManagersByChurch(
    managers.map(manager => {
      const profile = profiles.get(manager.uid);
      return {
        ...manager,
        name: (profile ? profileName(profile) : '') || manager.displayName || '',
        email: profile?.email ?? manager.email
      };
    }),
    id => churches.find(church => church.id === id)?.name ?? managers.find(manager => manager.churchIds.includes(id))?.churchNames[0] ?? id
  );

  function startEditing(uid: string) {
    setEditingUid(uid);
    setSelected(managers.find(manager => manager.uid === uid)?.churchIds[0] ?? '');
  }

  function save(uid: string, churchIds: string[]) {
    const user = users.find(entry => entry.uid === uid);
    const known = managers.find(manager => manager.uid === uid);
    onSave({
      uid,
      churchIds,
      churchNames: churchIds.map(churchName),
      email: user?.email ?? known?.email,
      displayName: (user ? profileName(user) : '') || known?.displayName
    });
    setEditingUid('');
    setSelected('');
  }

  return (
    <section className="space-y-3 rounded-xl border border-[color:var(--brand-sand)] bg-white p-4 shadow-sm">
      <div>
        <h2 className="text-base font-semibold text-[color:var(--brand-ink)]">{copy.managersTitle}</h2>
        <p className="text-xs text-slate-500">{copy.managersIntro}</p>
      </div>

      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <label className={labelCls()} htmlFor="manager-account">{copy.account}</label>
        <select
          id="manager-account"
          className={inputCls('w-full')}
          value={editingUid}
          onChange={event => startEditing(event.target.value)}
        >
          <option value="">{loading ? copy.loading : copy.selectAccount}</option>
          {accountOptions.map(user => <option key={user.uid} value={user.uid}>{userLabel(user)}</option>)}
        </select>
        {editingUid ? (
          <>
            <label className={labelCls()} htmlFor="manager-church">{copy.church}</label>
            <select
              id="manager-church"
              className={inputCls('w-full')}
              value={selected}
              onChange={event => setSelected(event.target.value)}
            >
              <option value="">{copy.selectChurch}</option>
              {churches.map(church => (
                <option key={church.id} value={church.id}>
                  {church.detail ? `${church.name} (${church.detail})` : church.name}
                </option>
              ))}
            </select>
            {current && current.churchIds.length > 1 ? (
              <p className="text-xs text-amber-700">{copy.managerHasSeveralChurches}</p>
            ) : null}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving || !selected}
                onClick={() => save(editingUid, [selected])}
                className="rounded-lg bg-[color:var(--brand-green)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {saving ? copy.saving : current ? copy.saveManager : copy.addManager}
              </button>
              <button
                type="button"
                onClick={() => { setEditingUid(''); setSelected(''); }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
              >
                {copy.cancel}
              </button>
            </div>
          </>
        ) : null}
        {error ? <p className="text-xs text-red-600">{copy.actionError}</p> : null}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">{loading ? copy.loading : copy.noManagers}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map(manager => (
            <li key={manager.uid} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-slate-800">
                  {userLabel(manager)}
                </div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {manager.churchIds.map(id => (
                    <span key={id} className="rounded-full bg-[rgba(63,132,194,0.12)] px-2 py-0.5 text-xs text-[color:var(--brand-blue-deep)]">
                      {churches.find(church => church.id === id)?.name ?? manager.churchNames[manager.churchIds.indexOf(id)] ?? id}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => startEditing(manager.uid)}
                  className="rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  {copy.edit}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    if (window.confirm(copy.confirmRemoveManager)) save(manager.uid, []);
                  }}
                  className="rounded-full border border-red-100 px-3 py-1 text-xs text-red-500 hover:bg-red-50 disabled:opacity-50"
                >
                  {copy.removeManager}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ─── ICEFLU Brazil rates (admin) ───────────────────────────────────────────────

type IcefluQuotaPanelProps = {
  copy: WorksCopy;
  catalog: QuotaCatalog | undefined;
  saving: boolean;
  saved: boolean;
  error: boolean;
  onSave: (catalog: QuotaCatalog) => void;
};

function AmountField({ id, label, hint, value, invalid, onChange }: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label className={labelCls()} htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        className={inputCls(`w-full ${errorCls(invalid)}`)}
        value={value}
        onChange={event => onChange(event.target.value)}
      />
      {hint ? <p className="mt-0.5 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

function PanelGroup({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</legend>
      {intro ? <p className="text-xs text-slate-500">{intro}</p> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{children}</div>
    </fieldset>
  );
}

export function IcefluQuotaPanel({ copy, catalog, saving, saved, error, onSave }: IcefluQuotaPanelProps) {
  const [values, setValues] = useState<QuotaCatalogForm | null>(catalog ? quotaCatalogToForm(catalog) : null);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (catalog) setValues(quotaCatalogToForm(catalog));
  }, [catalog]);

  const field = (key: keyof QuotaCatalogForm, label: string, hint?: string) => (
    <AmountField
      id={`quota-${key}`}
      label={label}
      hint={hint}
      value={values?.[key] ?? ''}
      invalid={invalid}
      onChange={value => setValues(prev => (prev ? { ...prev, [key]: value } : prev))}
    />
  );

  return (
    <section className="space-y-3 rounded-xl border border-[color:var(--brand-sand)] bg-white p-4 shadow-sm">
      <div>
        <h2 className="text-base font-semibold text-[color:var(--brand-ink)]">{copy.quotaTitle}</h2>
        <p className="text-xs text-slate-500">{copy.quotaIntro}</p>
      </div>

      {!values ? (
        <p className="text-sm text-slate-400">{copy.loading}</p>
      ) : (
        <form
          noValidate
          className="space-y-3"
          onSubmit={event => {
            event.preventDefault();
            const next = parseQuotaCatalog(values);
            setInvalid(!next);
            if (next) onSave(next);
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {field('sharePercent', copy.sharePercent)}
          </div>
          <PanelGroup title={copy.quotaIcefluTitle}>
            {field('icefluMemberOfficialRate', copy.memberOfficialRate)}
            {field('icefluMemberOtherRate', copy.memberOtherRate)}
            {field('icefluVisitorRate', copy.perVisitor, copy.visitorRateHint)}
          </PanelGroup>
          <PanelGroup title={copy.quotaApproachingTitle}>
            {field('approachingFardatoRate', copy.perFardato)}
            {field('approachingVisitorRate', copy.perVisitor)}
          </PanelGroup>
          <PanelGroup title={copy.quotaTransportTitle} intro={copy.quotaTransportIntro}>
            {field('transportLitreRate', copy.perLitre)}
            {field('transportGelKgRate', copy.perGelKg)}
          </PanelGroup>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[color:var(--brand-green)] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving ? copy.saving : copy.saveQuota}
            </button>
            {invalid ? <span className="text-xs text-red-600">{copy.quotaInvalid}</span> : null}
            {saved && !invalid ? <span className="text-xs text-green-700">{copy.quotaSaved}</span> : null}
            {error ? <span className="text-xs text-red-600">{copy.actionError}</span> : null}
          </div>
        </form>
      )}
    </section>
  );
}

// ─── work types (admin) ────────────────────────────────────────────────────────

type WorkTypesPanelProps = {
  copy: WorksCopy;
  catalog: WorkTypeCatalog | undefined;
  saving: boolean;
  saved: boolean;
  error: boolean;
  onSave: (items: WorkType[]) => void;
};

const NEW_WORK_TYPE_PREFIX = '__new-';

/** Gives entries added in the editor an id derived from their label, unique in the list. */
function resolveNewWorkTypeIds(items: WorkType[]): WorkType[] {
  const resolved: WorkType[] = items.filter(item => !item.id.startsWith(NEW_WORK_TYPE_PREFIX));
  return items.map(item => {
    if (!item.id.startsWith(NEW_WORK_TYPE_PREFIX)) return item;
    const next = { ...item, id: newWorkTypeId(item.label, resolved) };
    resolved.push(next);
    return next;
  });
}

export function WorkTypesPanel({ copy, catalog, saving, saved, error, onSave }: WorkTypesPanelProps) {
  const [items, setItems] = useState<WorkType[]>(catalog?.items ?? []);
  const [added, setAdded] = useState(0);

  useEffect(() => {
    if (catalog) setItems(catalog.items);
  }, [catalog]);

  function update(index: number, patch: Partial<WorkType>) {
    setItems(prev => prev.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  }

  function move(index: number, offset: number) {
    setItems(prev => {
      const target = index + offset;
      if (target < 0 || target >= prev.length) return prev;
      const next = prev.slice();
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  return (
    <section className="space-y-3 rounded-xl border border-[color:var(--brand-sand)] bg-white p-4 shadow-sm">
      <div>
        <h2 className="text-base font-semibold text-[color:var(--brand-ink)]">{copy.workTypesTitle}</h2>
        <p className="text-xs text-slate-500">{copy.workTypesIntro}</p>
        <p className="text-xs text-slate-500">{copy.otherAlwaysOffered}</p>
      </div>
      {catalog && !catalog.saved ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{copy.draftNotice}</p>
      ) : null}

      {!catalog ? (
        <p className="text-sm text-slate-400">{copy.loading}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item, index) => (
            <li key={item.id} className="grid grid-cols-1 items-center gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[1fr_11rem_auto_auto]">
              <input
                type="text"
                aria-label={copy.label}
                maxLength={200}
                className={inputCls(`w-full ${item.active ? '' : 'text-slate-400'}`)}
                value={item.label}
                onChange={event => update(index, { label: event.target.value })}
              />
              <select
                aria-label={copy.category}
                className={inputCls('w-full')}
                value={item.category}
                onChange={event => update(index, { category: event.target.value as WorkType['category'] })}
              >
                <option value="official">{copy.officialCalendar}</option>
                <option value="other">{copy.otherWorks}</option>
              </select>
              <label className="flex items-center gap-1 text-xs text-slate-600">
                <input type="checkbox" checked={item.active} onChange={event => update(index, { active: event.target.checked })} />
                {copy.active}
              </label>
              <div className="flex gap-1">
                <button type="button" title={copy.moveUp} aria-label={copy.moveUp} disabled={index === 0} onClick={() => move(index, -1)} className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600 disabled:opacity-30">↑</button>
                <button type="button" title={copy.moveDown} aria-label={copy.moveDown} disabled={index === items.length - 1} onClick={() => move(index, 1)} className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600 disabled:opacity-30">↓</button>
                <button type="button" title={copy.remove} aria-label={copy.remove} onClick={() => setItems(prev => prev.filter((_, position) => position !== index))} className="rounded border border-red-100 px-2.5 py-1 text-xs text-red-500">✕</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!catalog}
          onClick={() => {
            setItems(prev => [...prev, { id: `${NEW_WORK_TYPE_PREFIX}${added}`, label: '', category: 'other', active: true }]);
            setAdded(count => count + 1);
          }}
          className="rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
        >
          + {copy.addWorkType}
        </button>
        <button
          type="button"
          disabled={!catalog || saving}
          onClick={() => onSave(resolveNewWorkTypeIds(items))}
          className="rounded-lg bg-[color:var(--brand-green)] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
        >
          {saving ? copy.saving : copy.saveWorkTypes}
        </button>
        {saved ? <span className="text-xs text-green-700">{copy.workTypesSaved}</span> : null}
        {error ? <span className="text-xs text-red-600">{copy.actionError}</span> : null}
      </div>
    </section>
  );
}
