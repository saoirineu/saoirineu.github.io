import { owesQuota, type QuotaCatalog, type WorkQuotaRates } from '../../lib/icefluQuota';
import type { SacramentItem, SacramentStock } from '../../lib/sacrament';
import { MAX_WORK_SACRAMENTS, type Work, type WorkInput, type WorkSacrament } from '../../lib/works';
import { OTHER_WORK_TYPE_ID, type WorkType } from '../../lib/workTypes';
import type { SiteLocale } from '../../lib/siteLocale';
import { feitioDateRange, formatSacramentDate } from '../sacrament/form';

// ─── form state ────────────────────────────────────────────────────────────────

export type WorkFormState = {
  churchId: string;
  date: string;
  workTypeId: string;
  workTypeOther: string;
  venueText: string;
  hymnalText: string;
  totalAttendees: string;
  initiatedAttendees: string;
  /** One row per Daime batch used: the batch and the quantity, as typed. */
  sacraments: SacramentRowForm[];
  /** Daime from outside the ICEFLU stocks: the batch rows and the contributions are left out. */
  externalSacrament: boolean;
  contributionsCollected: string;
};

export type SacramentRowForm = { itemId: string; quantity: string };

export const emptySacramentRow: SacramentRowForm = { itemId: '', quantity: '' };

/**
 * The «Seleziona lotto» option for Daime from outside the ICEFLU stocks ("Sacramento di
 * altra provenienza", requester's note of 2026-12-17). Not a batch id: Firestore ids never
 * contain a colon.
 */
export const EXTERNAL_SACRAMENT_OPTION = 'external:';

export function initialWorkForm(churchId = ''): WorkFormState {
  return {
    churchId,
    date: '',
    workTypeId: '',
    workTypeOther: '',
    venueText: '',
    hymnalText: '',
    totalAttendees: '',
    initiatedAttendees: '',
    sacraments: [emptySacramentRow],
    externalSacrament: false,
    contributionsCollected: ''
  };
}

function numberText(value: number | undefined) {
  return value === undefined ? '' : String(value);
}

export function workToForm(work: Work): WorkFormState {
  return {
    churchId: work.churchId,
    date: work.date,
    workTypeId: work.workTypeId,
    workTypeOther: work.workTypeOther ?? '',
    venueText: work.venueText ?? '',
    hymnalText: work.hymnalText ?? '',
    totalAttendees: numberText(work.attendees.total),
    initiatedAttendees: numberText(work.attendees.initiated),
    sacraments: work.sacraments.length && !work.externalSacrament
      ? work.sacraments.map(entry => ({ itemId: entry.itemId, quantity: numberText(entry.quantity) }))
      : [emptySacramentRow],
    externalSacrament: work.externalSacrament,
    contributionsCollected: work.externalSacrament ? '' : numberText(work.contributions.collected)
  };
}

/**
 * Picks a batch, or Daime from outside the ICEFLU stocks, for the first row. The outside
 * option stands for the whole work, so it leaves a single empty row behind.
 */
export function chooseFirstSacrament(form: Pick<WorkFormState, 'sacraments'>, value: string): Pick<WorkFormState, 'sacraments' | 'externalSacrament'> {
  if (value === EXTERNAL_SACRAMENT_OPTION) return { sacraments: [emptySacramentRow], externalSacrament: true };
  const [first = emptySacramentRow, ...rest] = form.sacraments;
  return { sacraments: [{ ...first, itemId: value }, ...rest], externalSacrament: false };
}

// ─── parsing ───────────────────────────────────────────────────────────────────

/** A whole, non-negative head count, or null. */
export function parseCount(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return Number(trimmed);
}

/**
 * A non-negative decimal, or null. Accepts the Italian decimal comma ("12,50")
 * as well as a dot; thousands separators are not accepted, to avoid guessing.
 */
export function parseDecimal(value: string): number | null {
  const trimmed = value.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  return Number(trimmed);
}

/** Visitors = total - ICEFLU members, or null while the two do not make a valid pair. */
export function whiteAttendees(form: Pick<WorkFormState, 'totalAttendees' | 'initiatedAttendees'>): number | null {
  const total = parseCount(form.totalAttendees);
  const initiated = parseCount(form.initiatedAttendees);
  if (total === null || initiated === null || initiated > total) return null;
  return total - initiated;
}

export function todayDateValue(now = new Date()) {
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// ─── Daime options ─────────────────────────────────────────────────────────────

export type SacramentOption = {
  item: SacramentItem;
  stock: SacramentStock;
  balance: number;
};

export function sacramentUnit(item: Pick<SacramentItem, 'form'>): 'L' | 'kg' {
  return item.form === 'gel' ? 'kg' : 'L';
}

export function sacramentItemLabel(item: SacramentItem, stock: Pick<SacramentStock, 'name'>) {
  const parts = [
    item.degree ? `${item.degree}° grau` : '',
    item.form === 'gel' ? 'gel' : item.concentration ?? '',
    item.originChurchName ?? '',
    feitioDateRange(item)
  ].filter(Boolean);
  return `${stock.name} · ${parts.join(' · ') || item.id}`;
}

/** Stocks linked to the church, i.e. the ones its managers may draw Daime from. */
export function stocksForChurch(stocks: readonly SacramentStock[], churchId: string) {
  return churchId ? stocks.filter(stock => stock.churchIds?.includes(churchId)) : [];
}

/**
 * What is left of the batch for this record. When editing, the record's own exit is
 * already in the ledger, so it is added back before comparing.
 */
export function availableForWork(option: SacramentOption, existing?: Work) {
  const own = existing?.sacraments
    .filter(entry => entry.itemId === option.item.id)
    .reduce((sum, entry) => sum + entry.quantity, 0) ?? 0;
  return option.balance + own;
}

/**
 * The batches a row can pick: the church's, less those the other rows already use.
 * An index of -1 asks what a new row could pick.
 */
export function sacramentRowOptions(options: readonly SacramentOption[], rows: readonly SacramentRowForm[], index: number) {
  const taken = new Set(rows.filter((_, other) => other !== index).map(row => row.itemId).filter(Boolean));
  return options.filter(option => !taken.has(option.item.id));
}

/**
 * The batch an edited record names that the church no longer offers (its stock was
 * unlinked since): the record keeps it.
 */
export function keptSacrament(itemId: string, options: readonly SacramentOption[], existing?: Work | null): WorkSacrament | undefined {
  if (!itemId || options.some(option => option.item.id === itemId)) return undefined;
  return existing?.sacraments.find(entry => entry.itemId === itemId);
}

export function canAddSacramentRow(rows: readonly SacramentRowForm[]) {
  return rows.length < MAX_WORK_SACRAMENTS;
}

export function addSacramentRow(rows: readonly SacramentRowForm[]): SacramentRowForm[] {
  return canAddSacramentRow(rows) ? [...rows, emptySacramentRow] : [...rows];
}

/** Removes a row; the last one left is emptied instead, since a work names at least one batch. */
export function removeSacramentRow(rows: readonly SacramentRowForm[], index: number): SacramentRowForm[] {
  const left = rows.filter((_, other) => other !== index);
  return left.length ? left : [emptySacramentRow];
}

// ─── validation ────────────────────────────────────────────────────────────────

export type WorkFormError =
  | 'church'
  | 'date'
  | 'dateInFuture'
  | 'workType'
  | 'workTypeOther'
  | 'totalAttendees'
  | 'initiatedAttendees'
  | 'initiatedAboveTotal'
  | 'sacramentItem'
  | 'sacramentQuantity'
  | 'contributionsCollected';

export function validateWorkForm(form: WorkFormState, options: { today: string }): WorkFormError[] {
  const errors: WorkFormError[] = [];
  if (!form.churchId) errors.push('church');

  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
    errors.push('date');
  } else if (form.date > options.today) {
    errors.push('dateInFuture');
  }

  if (!form.workTypeId) errors.push('workType');
  if (form.workTypeId === OTHER_WORK_TYPE_ID && !form.workTypeOther.trim()) errors.push('workTypeOther');

  const total = parseCount(form.totalAttendees);
  const initiated = parseCount(form.initiatedAttendees);
  if (total === null) errors.push('totalAttendees');
  if (initiated === null) errors.push('initiatedAttendees');
  if (total !== null && initiated !== null && initiated > total) errors.push('initiatedAboveTotal');

  // Daime from outside the ICEFLU stocks names no batch and leaves the contributions out.
  if (form.externalSacrament) return errors;

  if (form.sacraments.length === 0 || form.sacraments.some(row => !row.itemId)) errors.push('sacramentItem');
  if (form.sacraments.some(row => {
    const quantity = parseDecimal(row.quantity);
    return quantity === null || quantity <= 0;
  })) errors.push('sacramentQuantity');

  if (parseDecimal(form.contributionsCollected) === null) errors.push('contributionsCollected');

  return errors;
}

/**
 * Whether the work belongs to the official calendar, from its type's group in the
 * catalog. "Other" never does; a type since removed from the catalog keeps what
 * the record was saved with.
 */
export function isOfficialCalendar(
  workTypeId: string,
  workTypes: readonly WorkType[],
  existing?: Pick<Work, 'workTypeId' | 'officialCalendar'>
) {
  if (workTypeId === OTHER_WORK_TYPE_ID) return false;
  const workType = workTypes.find(type => type.id === workTypeId);
  if (workType) return workType.category === 'official';
  return existing?.workTypeId === workTypeId ? existing.officialCalendar : false;
}

// ─── payload ───────────────────────────────────────────────────────────────────

/**
 * Builds the record from a form that passed validateWorkForm. Each batch is resolved
 * from the church's options; a record whose batch is no longer offered (its stock
 * was unlinked since) keeps the batch it was saved with. `rates` are those in force
 * for the church's category, which only a new record takes: an existing one keeps its own.
 */
export function buildWorkInput(args: {
  form: WorkFormState;
  churchName: string;
  workTypes: readonly WorkType[];
  otherLabel: string;
  sacramentOptions: readonly SacramentOption[];
  rates: WorkQuotaRates;
  existing?: Work;
}): WorkInput {
  const { form, churchName, workTypes, otherLabel, sacramentOptions, rates, existing } = args;
  const isOther = form.workTypeId === OTHER_WORK_TYPE_ID;
  const workType = workTypes.find(type => type.id === form.workTypeId);

  const sacraments = form.externalSacrament ? [] : form.sacraments.flatMap((row): WorkSacrament[] => {
    const quantity = parseDecimal(row.quantity) ?? 0;
    const option = sacramentOptions.find(entry => entry.item.id === row.itemId);
    if (option) {
      return [{
        stockId: option.stock.id,
        itemId: option.item.id,
        itemLabel: sacramentItemLabel(option.item, option.stock),
        quantity,
        unit: sacramentUnit(option.item)
      }];
    }
    const kept = keptSacrament(row.itemId, sacramentOptions, existing);
    return kept ? [{ ...kept, quantity }] : [];
  });

  return {
    churchId: form.churchId,
    churchName,
    date: form.date,
    workTypeId: form.workTypeId,
    workTypeLabel: isOther
      ? otherLabel
      : workType?.label ?? (existing?.workTypeId === form.workTypeId ? existing.workTypeLabel : form.workTypeId),
    workTypeOther: isOther ? form.workTypeOther.trim() : undefined,
    officialCalendar: isOfficialCalendar(form.workTypeId, workTypes, existing),
    venueText: form.venueText.trim() || undefined,
    hymnalText: form.hymnalText.trim() || undefined,
    attendees: {
      total: parseCount(form.totalAttendees) ?? 0,
      initiated: parseCount(form.initiatedAttendees) ?? 0
    },
    sacraments,
    externalSacrament: form.externalSacrament,
    contributions: {
      collected: form.externalSacrament ? 0 : parseDecimal(form.contributionsCollected) ?? 0
    },
    icefluQuota: existing ? existing.icefluQuota : rates
  };
}

// ─── ICEFLU Brazil quota ───────────────────────────────────────────────────────

/** Free places a work is entitled to, and how many of them its members or fardados used. */
export type FreePlacesApplied = { entitled: number; applied: number };

export type WorkQuota = {
  /** The share of the contributions collected. */
  share: number;
  /** ICEFLU members, or fardados at a church joining ICEFLU; all but the free places are charged `initiatedRate`. */
  initiated: number;
  initiatedRate: number;
  /** Null for records saved before free places existed. */
  freePlaces: FreePlacesApplied | null;
  /** People charged `visitorRate`. */
  visitors: number;
  visitorRate: number;
  /** A record saved before church categories, outside the official calendar, charged everyone as a visitor. */
  everyoneAsVisitors: boolean;
  /** initiated × initiated rate + visitors × visitor rate. */
  minimum: number;
  /** What the church owes: the share, but no less than the minimum. */
  owed: number;
};

export type WorkQuotaPreview = {
  share: number | null;
  initiated: number | null;
  /** Null until the counts are valid, and for records saved before free places existed. */
  freePlaces: FreePlacesApplied | null;
  /** Null for an ICEFLU church until the work type says whether it is in the official calendar. */
  initiatedRate: number | null;
  visitors: number | null;
  visitorRate: number;
  everyoneAsVisitors: boolean;
  minimum: number | null;
  owed: number | null;
};

type OwingRates = Exclude<WorkQuotaRates, { category: 'other' }>;

function roundCents(value: number) {
  return Math.round(value * 100) / 100;
}

function shareOf(collected: number, rates: OwingRates) {
  return roundCents((collected * rates.sharePercent) / 100);
}

/**
 * The minimum's rates for a work. ICEFLU churches pay a member rate that depends on the
 * official calendar, churches joining ICEFLU a rate per fardado; both pay the visitor
 * rate for everyone else. Records from before categories charged members only at
 * official-calendar works, and everyone as a visitor at any other.
 */
export function minimumRates(rates: OwingRates, officialCalendar: boolean) {
  switch (rates.category) {
    case 'iceflu':
      return {
        initiatedRate: officialCalendar ? rates.memberOfficialRate : rates.memberOtherRate,
        visitorRate: rates.visitorRate,
        everyoneAsVisitors: false
      };
    case 'approaching':
      return { initiatedRate: rates.fardatoRate, visitorRate: rates.visitorRate, everyoneAsVisitors: false };
    case 'legacy':
      return { initiatedRate: rates.memberRate, visitorRate: rates.visitorRate, everyoneAsVisitors: !officialCalendar };
  }
}

export function minimumHeads(total: number, initiated: number, everyoneAsVisitors: boolean) {
  return everyoneAsVisitors
    ? { initiated: 0, visitors: total }
    : { initiated, visitors: Math.max(0, total - initiated) };
}

/**
 * The free places for this many participants (requester's note of 2026-12-17): one up to
 * ten, two from eleven. Null for rates saved before free places existed, which keep their
 * amounts; none for a work nobody attended.
 */
export function freePlacesFor(rates: WorkQuotaRates, total: number): number | null {
  if (rates.category !== 'iceflu' && rates.category !== 'approaching') return null;
  const free = rates.freePlaces;
  if (!free) return null;
  if (total <= 0) return 0;
  return total <= free.threshold ? free.atMost : free.above;
}

/** Free places come off the members or fardados only, and never below none of them. */
function applyFreePlaces(rates: WorkQuotaRates, total: number, initiated: number): FreePlacesApplied | null {
  const entitled = freePlacesFor(rates, total);
  return entitled === null ? null : { entitled, applied: Math.min(entitled, initiated) };
}

function minimumAmount(heads: { initiated: number; visitors: number }, free: FreePlacesApplied | null, rates: { initiatedRate: number; visitorRate: number }) {
  return roundCents((heads.initiated - (free?.applied ?? 0)) * rates.initiatedRate + heads.visitors * rates.visitorRate);
}

/** Null for a non-ICEFLU church, which owes ICEFLU Brazil nothing. */
export function computeWorkQuota(args: {
  collected: number;
  total: number;
  initiated: number;
  officialCalendar: boolean;
  rates: WorkQuotaRates;
}): WorkQuota | null {
  const { rates } = args;
  if (!owesQuota(rates)) return null;
  const share = shareOf(args.collected, rates);
  const applied = minimumRates(rates, args.officialCalendar);
  const heads = minimumHeads(args.total, args.initiated, applied.everyoneAsVisitors);
  const freePlaces = applyFreePlaces(rates, args.total, heads.initiated);
  const minimum = minimumAmount(heads, freePlaces, applied);
  return { share, ...heads, ...applied, freePlaces, minimum, owed: Math.max(share, minimum) };
}

/** Null for a non-ICEFLU church, and for a work held with Daime from outside the ICEFLU stocks, which skips the calculation. */
export function workQuota(work: Pick<Work, 'attendees' | 'contributions' | 'officialCalendar' | 'icefluQuota' | 'externalSacrament'>): WorkQuota | null {
  if (work.externalSacrament) return null;
  return computeWorkQuota({
    collected: work.contributions.collected,
    total: work.attendees.total,
    initiated: work.attendees.initiated,
    officialCalendar: work.officialCalendar,
    rates: work.icefluQuota
  });
}

/**
 * Preview each amount as soon as its own inputs are valid; null for a non-ICEFLU church.
 * A missing work type has no calendar classification yet.
 */
export function formWorkQuota(form: WorkFormState, officialCalendar: boolean | null, rates: WorkQuotaRates): WorkQuotaPreview | null {
  if (!owesQuota(rates)) return null;
  const collected = parseDecimal(form.contributionsCollected);
  const share = collected === null ? null : shareOf(collected, rates);
  // An approaching church's rates do not depend on the calendar.
  const applied = officialCalendar === null
    ? (rates.category === 'approaching' ? minimumRates(rates, false) : null)
    : minimumRates(rates, officialCalendar);
  const total = parseCount(form.totalAttendees);
  const initiated = parseCount(form.initiatedAttendees);
  const heads = applied === null || total === null || initiated === null || initiated > total
    ? null
    : minimumHeads(total, initiated, applied.everyoneAsVisitors);
  const freePlaces = heads === null || total === null ? null : applyFreePlaces(rates, total, heads.initiated);
  const minimum = heads === null || applied === null ? null : minimumAmount(heads, freePlaces, applied);
  const owed = share === null || minimum === null ? null : Math.max(share, minimum);
  return {
    share,
    initiated: heads?.initiated ?? null,
    freePlaces,
    initiatedRate: applied?.initiatedRate ?? null,
    visitors: heads?.visitors ?? null,
    visitorRate: applied?.visitorRate ?? rates.visitorRate,
    everyoneAsVisitors: applied?.everyoneAsVisitors ?? false,
    minimum,
    owed
  };
}

/** Whom the `initiated` count holds for these rates: ICEFLU members, or fardados. */
export function initiatedKind(rates: WorkQuotaRates): 'member' | 'fardato' {
  return rates.category === 'iceflu' || rates.category === 'legacy' ? 'member' : 'fardato';
}

export type QuotaCatalogForm = {
  sharePercent: string;
  icefluMemberOfficialRate: string;
  icefluMemberOtherRate: string;
  icefluVisitorRate: string;
  approachingFardatoRate: string;
  approachingVisitorRate: string;
  transportLitreRate: string;
  transportGelKgRate: string;
};

export function quotaCatalogToForm(catalog: QuotaCatalog): QuotaCatalogForm {
  return {
    sharePercent: String(catalog.sharePercent),
    icefluMemberOfficialRate: String(catalog.iceflu.memberOfficialRate),
    icefluMemberOtherRate: String(catalog.iceflu.memberOtherRate),
    icefluVisitorRate: String(catalog.iceflu.visitorRate),
    approachingFardatoRate: String(catalog.approaching.fardatoRate),
    approachingVisitorRate: String(catalog.approaching.visitorRate),
    transportLitreRate: String(catalog.transport.litreRate),
    transportGelKgRate: String(catalog.transport.gelKgRate)
  };
}

/** The admin's amounts, or null unless the share is a percentage up to 100 and every rate is an amount. */
export function parseQuotaCatalog(form: QuotaCatalogForm): QuotaCatalog | null {
  const amount = (key: keyof QuotaCatalogForm) => parseDecimal(form[key]);
  const share = amount('sharePercent');
  const rates = {
    memberOfficialRate: amount('icefluMemberOfficialRate'),
    memberOtherRate: amount('icefluMemberOtherRate'),
    icefluVisitorRate: amount('icefluVisitorRate'),
    fardatoRate: amount('approachingFardatoRate'),
    approachingVisitorRate: amount('approachingVisitorRate'),
    litreRate: amount('transportLitreRate'),
    gelKgRate: amount('transportGelKgRate')
  };
  if (share === null || share > 100) return null;
  if (Object.values(rates).some(value => value === null)) return null;
  return {
    sharePercent: share,
    iceflu: {
      memberOfficialRate: rates.memberOfficialRate as number,
      memberOtherRate: rates.memberOtherRate as number,
      visitorRate: rates.icefluVisitorRate as number
    },
    approaching: { fardatoRate: rates.fardatoRate as number, visitorRate: rates.approachingVisitorRate as number },
    transport: { litreRate: rates.litreRate as number, gelKgRate: rates.gelKgRate as number }
  };
}

// ─── display ───────────────────────────────────────────────────────────────────

/**
 * A member's name as written in their profile: first name and surname, else the full name,
 * else the account's display name (a Google sign-in may carry another name).
 */
export function profileName(user: { firstName?: string; surname?: string; fullName?: string; displayName?: string }) {
  const parts = [user.firstName?.trim(), user.surname?.trim()].filter(Boolean);
  return parts.length ? parts.join(' ') : user.fullName?.trim() || user.displayName?.trim() || '';
}

/** Church managers by the name of their church, then by their own name. */
export function sortManagersByChurch<T extends { churchIds: string[]; name: string }>(
  managers: readonly T[],
  churchName: (id: string) => string
): T[] {
  const firstChurch = (manager: T) => (manager.churchIds.length ? churchName(manager.churchIds[0]) : '');
  return [...managers].sort((a, b) =>
    firstChurch(a).localeCompare(firstChurch(b), undefined, { sensitivity: 'base' })
    || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export function formatWorkDate(value: string, locale: SiteLocale) {
  return formatSacramentDate(value, locale) || '—';
}

export function workTypeDisplay(work: Pick<Work, 'workTypeId' | 'workTypeLabel' | 'workTypeOther'>) {
  if (work.workTypeId === OTHER_WORK_TYPE_ID && work.workTypeOther) {
    return work.workTypeOther;
  }
  return work.workTypeLabel || work.workTypeId || '—';
}

export function formatEuro(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(value);
}

/** `value` is a percentage, e.g. 50 for 50%. */
export function formatPercent(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(value / 100);
}

export type WorkTotals = {
  count: number;
  attendees: number;
  initiated: number;
  liters: number;
  kg: number;
  collected: number;
  /** What the works owe ICEFLU Brazil. */
  quota: number;
};

export function summarizeWorks(works: readonly Work[]): WorkTotals {
  return works.reduce<WorkTotals>(
    (totals, work) => {
      totals.count += 1;
      totals.attendees += work.attendees.total;
      totals.initiated += work.attendees.initiated;
      for (const entry of work.sacraments) {
        if (entry.unit === 'kg') totals.kg += entry.quantity;
        else totals.liters += entry.quantity;
      }
      totals.collected += work.contributions.collected;
      totals.quota += workQuota(work)?.owed ?? 0;
      return totals;
    },
    { count: 0, attendees: 0, initiated: 0, liters: 0, kg: 0, collected: 0, quota: 0 }
  );
}

export type WorkFilter = { churchId: string; status: '' | Work['reviewStatus']; year: string };

export const initialWorkFilter: WorkFilter = { churchId: '', status: '', year: '' };

export function filterWorks(works: readonly Work[], filter: WorkFilter) {
  return works.filter(work =>
    (!filter.churchId || work.churchId === filter.churchId)
    && (!filter.status || work.reviewStatus === filter.status)
    && (!filter.year || work.date.startsWith(`${filter.year}-`))
  );
}

export function workYears(works: readonly Work[]) {
  return [...new Set(works.map(work => work.date.slice(0, 4)).filter(year => /^\d{4}$/.test(year)))].sort().reverse();
}
