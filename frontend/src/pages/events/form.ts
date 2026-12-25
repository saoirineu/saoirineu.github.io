import {
  isUsableRoomId,
  newRoomId,
  slugify,
  type CapacityMode,
  type EventConsentPolicy,
  type EventInput,
  type EventKind,
  type EventRecord,
  type EventResources,
  type EventStatus,
  type EventWorkCategory,
  type EventWorksMode,
  type LocalizedText
} from '../../lib/events';

const emptyLocalized = (): LocalizedText => ({ pt: '', en: '', es: '', it: '' });

export type EventFormWork = {
  id: string;
  labelPt: string;
  labelEn: string;
  labelEs: string;
  labelIt: string;
  dateTime: string;
  /** With contributions by membership: a healing work or one of the official calendar. */
  category: EventWorkCategory | '';
};

/** A room type: places, price per place and night, and what it includes (requester's note, 2026-12-14). */
export type EventFormRoom = {
  /** '' until the type is first saved. */
  id: string;
  name: string;
  capacity: string;
  pricePerPlace: string;
  mealsIncluded: boolean;
  linenIncluded: boolean;
};

export const emptyEventFormRoom: EventFormRoom = { id: '', name: '', capacity: '', pricePerPlace: '', mealsIncluded: false, linenIncluded: false };

export type EventFormValues = {
  titlePt: string;
  titleEn: string;
  titleEs: string;
  titleIt: string;
  slug: string;
  status: EventStatus;
  kind: EventKind;
  capacityMode: CapacityMode;
  totalSlots: string;
  rooms: EventFormRoom[];
  cautionDepositPercent: string;
  paymentBeneficiary: string;
  paymentIban: string;
  paymentSwift: string;
  paymentCausale: string;
  works: EventFormWork[];
  lodgingNightRate: string;
  mealsNightRate: string;
  extraLinen: string;
  worksAnyone: string;
  worksInitiated: string;
  worksIceflu: string;
  worksMode: EventWorksMode;
  rateItaliaCura: string;
  rateItaliaOfficial: string;
  rateForeignCura: string;
  rateForeignOfficial: string;
  rateVisitor: string;
  resources: { programUrl: LocalizedText; directionsUrl: LocalizedText };
  checkInSuggested: string;
  checkOutSuggested: string;
  consentPolicy: EventConsentPolicy;
};

export const initialEventForm: EventFormValues = {
  titlePt: '',
  titleEn: '',
  titleEs: '',
  titleIt: '',
  slug: '',
  status: 'draft',
  kind: 'multi',
  capacityMode: 'total',
  totalSlots: '',
  rooms: [],
  cautionDepositPercent: '30',
  paymentBeneficiary: '',
  paymentIban: '',
  paymentSwift: '',
  paymentCausale: '',
  works: [{ id: 'work-1', labelPt: '', labelEn: '', labelEs: '', labelIt: '', dateTime: '', category: '' }],
  lodgingNightRate: '70',
  mealsNightRate: '30',
  extraLinen: '20',
  worksAnyone: '',
  worksInitiated: '',
  worksIceflu: '',
  worksMode: 'byCount',
  rateItaliaCura: '',
  rateItaliaOfficial: '',
  rateForeignCura: '',
  rateForeignOfficial: '',
  rateVisitor: '',
  resources: { programUrl: emptyLocalized(), directionsUrl: emptyLocalized() },
  checkInSuggested: '',
  checkOutSuggested: '',
  consentPolicy: 'standard'
};

function cleanLocalized(text: LocalizedText): LocalizedText | undefined {
  const trimmed: LocalizedText = { pt: text.pt.trim(), en: text.en.trim(), es: text.es.trim(), it: text.it.trim() };
  return trimmed.pt || trimmed.en || trimmed.es || trimmed.it ? trimmed : undefined;
}

function buildResources(values: EventFormValues['resources']): EventResources | undefined {
  const out: EventResources = {};
  const programUrl = cleanLocalized(values.programUrl);
  const directionsUrl = cleanLocalized(values.directionsUrl);
  if (programUrl) out.programUrl = programUrl;
  if (directionsUrl) out.directionsUrl = directionsUrl;
  return Object.keys(out).length ? out : undefined;
}

/**
 * A work starts at one YYYY-MM-DDTHH:mm value, edited as separate date and time
 * fields so the date can be shown the portal's way. A half-filled value is kept
 * while the admin types; validateEventInput rejects it.
 */
export function splitWorkDateTime(value: string) {
  const [date = '', time = ''] = value.split('T');
  return { date, time };
}

export function joinWorkDateTime(date: string, time: string) {
  return date || time ? `${date}T${time}` : '';
}

export function parseNumberList(value: string): number[] {
  return value
    .split(',')
    .map(part => part.trim())
    .filter(part => part.length > 0)
    .map(part => Number(part))
    .filter(num => !Number.isNaN(num));
}

/** A number typed in the admin form; a decimal comma (12,50) counts as a point, as phones in Italian type it. */
function toNumber(value: string, fallback = 0): number {
  const parsed = Number(value.trim().replace(',', '.'));
  return Number.isNaN(parsed) ? fallback : parsed;
}

/** A price the admin may leave empty: empty or not a number stays undefined, so validation catches it. */
function toOptionalRate(value: string): number | undefined {
  const trimmed = value.trim().replace(',', '.');
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/** Room types that do not include meals, or linen: the meals and extra-linen prices apply to these. */
export function roomsWithout(rooms: readonly EventFormRoom[], included: 'mealsIncluded' | 'linenIncluded'): string[] {
  return rooms.filter(room => !room[included]).map(room => room.name.trim() || '—');
}

/**
 * A saved type keeps its id whatever its name becomes; a new one gets its own. So does an old one
 * whose name, standing in for the id, had a slash: nobody could register for it.
 */
function roomIds(rooms: readonly EventFormRoom[]): string[] {
  const ids: string[] = [];
  const saved = rooms.map(room => room.id);
  for (const { id, name } of rooms) {
    ids.push(isUsableRoomId(id) && !ids.includes(id) ? id : newRoomId(name.trim(), [...saved, ...ids]));
  }
  return ids;
}

export function buildEventInput(values: EventFormValues): EventInput {
  const ids = roomIds(values.rooms);
  const slugSource = values.slug.trim() || values.titleEn || values.titlePt || values.titleEs || values.titleIt;

  return {
    title: {
      pt: values.titlePt.trim(),
      en: values.titleEn.trim(),
      es: values.titleEs.trim(),
      it: values.titleIt.trim()
    },
    slug: slugify(slugSource),
    status: values.status,
    kind: values.kind,
    capacityMode: values.capacityMode,
    // Only the mode's own field: updateEvent() removes one that is undefined, and the other
    // mode's stays saved, for an event that goes back to it.
    ...(values.capacityMode === 'rooms'
      ? {
          rooms: values.rooms.map((room, index) => ({
            id: ids[index],
            name: room.name.trim(),
            capacity: toNumber(room.capacity),
            pricePerPlace: toOptionalRate(room.pricePerPlace),
            mealsIncluded: room.mealsIncluded,
            linenIncluded: room.linenIncluded
          }))
        }
      : { totalSlots: toNumber(values.totalSlots) }),
    cautionDepositRate: toNumber(values.cautionDepositPercent) / 100,
    payment: {
      beneficiary: values.paymentBeneficiary.trim() || undefined,
      iban: values.paymentIban.trim() || undefined,
      swift: values.paymentSwift.trim() || undefined,
      causale: values.paymentCausale.trim() || undefined
    },
    works: values.works.map(work => ({
      id: work.id,
      label: { pt: work.labelPt.trim(), en: work.labelEn.trim(), es: work.labelEs.trim(), it: work.labelIt.trim() },
      dateTime: work.dateTime,
      category: values.worksMode === 'byMembership' && work.category ? work.category : undefined
    })),
    pricing: {
      lodgingNightRate: toNumber(values.lodgingNightRate),
      mealsNightRate: toNumber(values.mealsNightRate),
      extraLinen: toNumber(values.extraLinen),
      worksByCount: {
        anyone: parseNumberList(values.worksAnyone),
        initiated: parseNumberList(values.worksInitiated),
        iceflu: parseNumberList(values.worksIceflu)
      },
      worksMode: values.worksMode,
      membershipRates: values.worksMode === 'byMembership'
        ? {
            italia: { cura: toOptionalRate(values.rateItaliaCura) ?? -1, official: toOptionalRate(values.rateItaliaOfficial) ?? -1 },
            foreign: { cura: toOptionalRate(values.rateForeignCura) ?? -1, official: toOptionalRate(values.rateForeignOfficial) ?? -1 },
            // An empty rate reads as -1, which validateEventInput refuses.
            visitor: toOptionalRate(values.rateVisitor) ?? -1
          }
        : undefined
    },
    resources: buildResources(values.resources),
    checkInSuggested: values.checkInSuggested.trim() || undefined,
    checkOutSuggested: values.checkOutSuggested.trim() || undefined,
    consentPolicy: values.consentPolicy
  };
}

function rateText(value: number | undefined) {
  return value === undefined ? '' : String(value);
}

export function prefillEventForm(record: EventRecord): EventFormValues {
  return {
    titlePt: record.title.pt,
    titleEn: record.title.en,
    titleEs: record.title.es,
    titleIt: record.title.it,
    slug: record.slug,
    status: record.status,
    kind: record.kind,
    capacityMode: record.capacityMode,
    totalSlots: record.totalSlots != null ? String(record.totalSlots) : '',
    rooms: (record.rooms ?? []).map(room => ({
      id: room.id,
      name: room.name,
      capacity: String(room.capacity),
      // A type saved before room prices charged the general lodging rate: start from it.
      pricePerPlace: String(room.pricePerPlace ?? record.pricing.lodgingNightRate),
      mealsIncluded: room.mealsIncluded ?? false,
      linenIncluded: room.linenIncluded ?? false
    })),
    cautionDepositPercent: String(Math.round(record.cautionDepositRate * 100)),
    paymentBeneficiary: record.payment.beneficiary ?? '',
    paymentIban: record.payment.iban ?? '',
    paymentSwift: record.payment.swift ?? '',
    paymentCausale: record.payment.causale ?? '',
    works: record.works.length
      ? record.works.map(work => ({
          id: work.id,
          labelPt: work.label.pt,
          labelEn: work.label.en,
          labelEs: work.label.es,
          labelIt: work.label.it,
          dateTime: work.dateTime,
          category: work.category ?? ''
        }))
      : initialEventForm.works,
    lodgingNightRate: String(record.pricing.lodgingNightRate),
    mealsNightRate: String(record.pricing.mealsNightRate),
    extraLinen: String(record.pricing.extraLinen),
    worksAnyone: record.pricing.worksByCount.anyone.join(', '),
    worksInitiated: record.pricing.worksByCount.initiated.join(', '),
    worksIceflu: record.pricing.worksByCount.iceflu.join(', '),
    worksMode: record.pricing.worksMode ?? 'byCount',
    rateItaliaCura: rateText(record.pricing.membershipRates?.italia.cura),
    rateItaliaOfficial: rateText(record.pricing.membershipRates?.italia.official),
    rateForeignCura: rateText(record.pricing.membershipRates?.foreign.cura),
    rateForeignOfficial: rateText(record.pricing.membershipRates?.foreign.official),
    rateVisitor: rateText(record.pricing.membershipRates?.visitor),
    resources: {
      programUrl: record.resources?.programUrl ?? emptyLocalized(),
      directionsUrl: record.resources?.directionsUrl ?? emptyLocalized()
    },
    checkInSuggested: record.checkInSuggested ?? '',
    checkOutSuggested: record.checkOutSuggested ?? '',
    consentPolicy: record.consentPolicy ?? 'standard'
  };
}
