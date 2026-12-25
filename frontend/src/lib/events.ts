import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where
} from 'firebase/firestore';

import { db } from './firebase';
import { asOptionalBoolean, asOptionalNumber, asOptionalString, asOptionalTimestamp, asRecord, deleteEmptied, removeUndefinedDeep } from './firestoreData';

export type EventLocale = 'pt' | 'en' | 'es' | 'it';
export type LocalizedText = Record<EventLocale, string>;

export type EventKind = 'single' | 'multi';
export type CapacityMode = 'total' | 'rooms';
export type EventStatus = 'draft' | 'published' | 'closed' | 'archived';

// A type of room, in 'rooms' capacity mode. Since 2026-12-14 (requester's note) each type
// has its own price per place and night, which replaces the general lodgingNightRate, and
// says whether meals and linen/towels are included: mealsNightRate is charged only with
// the types without meals, and extra linen is offered only with the types without linen.
// Rooms saved before have no price (lodgingNightRate applies) and include neither.
export type EventRoom = {
  /**
   * What the registrations and the counters hold, so that a type can be renamed: the name it was
   * first saved with (newRoomId). A type saved before 2026-12-25 has none: its name stands in.
   */
  id: string;
  name: string;
  capacity: number;
  pricePerPlace?: number;
  mealsIncluded?: boolean;
  linenIncluded?: boolean;
};
// What a work is, for the contributions by membership: a healing work ('cura') or a work
// of the official calendar.
export type EventWorkCategory = 'cura' | 'official';
export type EventWork = { id: string; label: LocalizedText; dateTime: string; category?: EventWorkCategory };
export type EventPayment = { beneficiary?: string; iban?: string; swift?: string; causale?: string };
// How the works are charged:
// 'byCount' (default) — worksByCount, by how many works and whether the participant is
//   a visitor, fardado or ICEFLU member (the European Gathering's table);
// 'byMembership' (since 2026-12-14, for Stella Azzurra's works) — each work by its
//   category and the participant's answer to "ICEFLU Italia member / ICEFLU member of a
//   church abroad / not an ICEFLU member": membershipRates.
export type EventWorksMode = 'byCount' | 'byMembership';
export type EventMembership = 'iceflu-italia' | 'iceflu-foreign' | 'none';
export type MembershipRates = {
  italia: Record<EventWorkCategory, number>;
  foreign: Record<EventWorkCategory, number>;
  /** Visitors (not ICEFLU members) pay the same for every work. */
  visitor: number;
};
export type EventPricing = {
  lodgingNightRate: number;
  mealsNightRate: number;
  extraLinen: number;
  worksByCount: { anyone: number[]; initiated: number[]; iceflu: number[] };
  worksMode?: EventWorksMode;
  membershipRates?: MembershipRates;
};

export const EVENT_MEMBERSHIPS: EventMembership[] = ['iceflu-italia', 'iceflu-foreign', 'none'];
export const EVENT_WORK_CATEGORIES: EventWorkCategory[] = ['cura', 'official'];

export function chargesWorksByMembership(event: Pick<EventInput, 'pricing'>): boolean {
  return event.pricing.worksMode === 'byMembership';
}

/** The room type with this id, in 'rooms' capacity mode. */
export function eventRoom(event: Pick<EventInput, 'capacityMode' | 'rooms'>, id: string | undefined): EventRoom | undefined {
  if (event.capacityMode !== 'rooms' || !id) return undefined;
  return (event.rooms ?? []).find(room => room.id === id);
}

/** What one work costs a participant, with contributions by membership. */
export function membershipWorkRate(
  rates: MembershipRates | undefined,
  membership: EventMembership | '' | undefined,
  category: EventWorkCategory | undefined
): number {
  if (!rates || !membership) return 0;
  if (membership === 'none') return rates.visitor;
  const byCategory = membership === 'iceflu-italia' ? rates.italia : rates.foreign;
  return byCategory[category ?? 'official'];
}

// Per-locale downloadable resource links (program, how-to-arrive). The consent form to
// sign is the association's, chosen by age (consentFormUrl in consents.ts), not the event's.
export type EventResources = {
  programUrl?: LocalizedText;
  directionsUrl?: LocalizedText;
};

export type EventInput = {
  title: LocalizedText;
  slug: string;
  status: EventStatus;
  kind: EventKind;
  capacityMode: CapacityMode;
  totalSlots?: number;
  rooms?: EventRoom[];
  cautionDepositRate: number;
  payment: EventPayment;
  works: EventWork[];
  pricing: EventPricing;
  resources?: EventResources;
  checkInSuggested?: string;
  checkOutSuggested?: string;
  // How the signed informed consent is required:
  // 'standard' (default) — required when the user has no valid consent on file
  //   or the latest approved one is older than CONSENT_VALIDITY_MONTHS.
  // 'noviceOnly' — required only for first-time participants (isNovice).
  consentPolicy?: EventConsentPolicy;
};

export type EventConsentPolicy = 'standard' | 'noviceOnly';

export type EventRecord = EventInput & {
  id: string;
  createdBy?: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
};

const EVENT_LOCALES: EventLocale[] = ['pt', 'en', 'es', 'it'];

const eventsRef = collection(db, 'events');

export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export type EventValidationError = 'title' | 'slug' | 'capacity' | 'cautionDepositRate' | 'works' | 'workCategory' | 'pricing';

/**
 * Whether this can be a room type's id. It also names the type's counter,
 * events/{id}/capacity/{roomId}, so Firestore's limits on document ids apply; and the rules allow
 * a registration's type 120 characters.
 */
export function isUsableRoomId(id: string): boolean {
  return id !== '' && !id.includes('/') && id !== '.' && id !== '..' && !/^__.*__$/.test(id) && id.length <= 120;
}

/** The id of a room type saved for the first time: its name, or a slug of a name that cannot be one. */
export function newRoomId(name: string, taken: readonly string[]): string {
  const base = isUsableRoomId(name) ? name : slugify(name).slice(0, 110) || 'quarto';
  let id = base;
  for (let copy = 2; taken.includes(id); copy += 1) id = `${base.slice(0, 110)} ${copy}`;
  return id;
}

function isRate(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function validateEventInput(input: EventInput): EventValidationError | null {
  const hasTitle = EVENT_LOCALES.some(locale => (input.title?.[locale] ?? '').trim().length > 0);
  if (!hasTitle) return 'title';

  if (!input.slug || input.slug.length < 2 || slugify(input.slug) !== input.slug) return 'slug';

  if (input.capacityMode === 'total') {
    if (!input.totalSlots || input.totalSlots <= 0) return 'capacity';
  } else if (
    !input.rooms
    || input.rooms.length === 0
    || input.rooms.some(room => !room.name.trim() || room.capacity <= 0)
    // People choose a type by its name.
    || new Set(input.rooms.map(room => room.name.trim())).size !== input.rooms.length
  ) {
    return 'capacity';
  }

  if (input.cautionDepositRate < 0 || input.cautionDepositRate > 1) return 'cautionDepositRate';

  if (!input.works || input.works.length === 0 || input.works.some(work => !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(work.dateTime))) return 'works';
  if (input.kind === 'single' && input.works.length !== 1) return 'works';

  if (input.pricing?.worksMode === 'byMembership' && input.works.some(work => !work.category)) return 'workCategory';

  if (!input.pricing || input.pricing.lodgingNightRate < 0 || input.pricing.mealsNightRate < 0) return 'pricing';
  // Each room type's price per place replaces the general lodging rate (2026-12-14).
  if (input.capacityMode === 'rooms' && input.rooms?.some(room => !isRate(room.pricePerPlace))) return 'pricing';
  if (input.pricing.worksMode === 'byMembership') {
    const rates = input.pricing.membershipRates;
    if (!rates || ![rates.italia.cura, rates.italia.official, rates.foreign.cura, rates.foreign.official, rates.visitor].every(isRate)) {
      return 'pricing';
    }
  }

  return null;
}

function mapLocalizedText(value: unknown): LocalizedText {
  const data = asRecord(value);
  return {
    pt: asOptionalString(data.pt) ?? '',
    en: asOptionalString(data.en) ?? '',
    es: asOptionalString(data.es) ?? '',
    it: asOptionalString(data.it) ?? ''
  };
}

function mapResourceUrls(value: unknown): LocalizedText | undefined {
  const text = mapLocalizedText(value);
  return EVENT_LOCALES.some(locale => text[locale]) ? text : undefined;
}

function mapResources(value: unknown): EventResources | undefined {
  const data = asRecord(value);
  const resources: EventResources = {};
  const program = mapResourceUrls(data.programUrl);
  const directions = mapResourceUrls(data.directionsUrl);
  if (program) resources.programUrl = program;
  if (directions) resources.directionsUrl = directions;
  return Object.keys(resources).length ? resources : undefined;
}

function mapNumberArray(value: unknown): number[] {
  return Array.isArray(value) ? value.map(item => asOptionalNumber(item) ?? 0) : [];
}

function mapRates(value: unknown): Record<EventWorkCategory, number> {
  const data = asRecord(value);
  return { cura: asOptionalNumber(data.cura) ?? 0, official: asOptionalNumber(data.official) ?? 0 };
}

function mapMembershipRates(value: unknown): MembershipRates | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = asRecord(value);
  return { italia: mapRates(data.italia), foreign: mapRates(data.foreign), visitor: asOptionalNumber(data.visitor) ?? 0 };
}

function mapWorkCategory(value: unknown): EventWorkCategory | undefined {
  return value === 'cura' || value === 'official' ? value : undefined;
}

function normalizeEventStatus(value: unknown): EventStatus {
  return value === 'published' || value === 'closed' || value === 'archived' ? value : 'draft';
}

function mapEvent(id: string, value: unknown): EventRecord {
  const data = asRecord(value);
  const pricing = asRecord(data.pricing);
  const worksByCount = asRecord(pricing.worksByCount);
  const createdAt = asOptionalTimestamp(data.createdAt);
  const updatedAt = asOptionalTimestamp(data.updatedAt);

  return {
    id,
    title: mapLocalizedText(data.title),
    slug: asOptionalString(data.slug) ?? id,
    status: normalizeEventStatus(data.status),
    kind: data.kind === 'single' ? 'single' : 'multi',
    capacityMode: data.capacityMode === 'rooms' ? 'rooms' : 'total',
    totalSlots: asOptionalNumber(data.totalSlots),
    rooms: Array.isArray(data.rooms)
      ? data.rooms.map(room => {
          const roomData = asRecord(room);
          const name = asOptionalString(roomData.name) ?? '';
          return {
            id: asOptionalString(roomData.id) || name,
            name,
            capacity: asOptionalNumber(roomData.capacity) ?? 0,
            pricePerPlace: asOptionalNumber(roomData.pricePerPlace),
            mealsIncluded: asOptionalBoolean(roomData.mealsIncluded),
            linenIncluded: asOptionalBoolean(roomData.linenIncluded)
          };
        })
      : undefined,
    cautionDepositRate: asOptionalNumber(data.cautionDepositRate) ?? 0.3,
    payment: {
      beneficiary: asOptionalString(asRecord(data.payment).beneficiary),
      iban: asOptionalString(asRecord(data.payment).iban),
      swift: asOptionalString(asRecord(data.payment).swift),
      causale: asOptionalString(asRecord(data.payment).causale)
    },
    works: Array.isArray(data.works)
      ? data.works.map(work => {
          const workData = asRecord(work);
          return {
            id: asOptionalString(workData.id) ?? '',
            label: mapLocalizedText(workData.label),
            dateTime: asOptionalString(workData.dateTime) ?? '',
            category: mapWorkCategory(workData.category)
          };
        })
      : [],
    pricing: {
      lodgingNightRate: asOptionalNumber(pricing.lodgingNightRate) ?? 0,
      mealsNightRate: asOptionalNumber(pricing.mealsNightRate) ?? 0,
      extraLinen: asOptionalNumber(pricing.extraLinen) ?? 0,
      worksByCount: {
        anyone: mapNumberArray(worksByCount.anyone),
        initiated: mapNumberArray(worksByCount.initiated),
        iceflu: mapNumberArray(worksByCount.iceflu)
      },
      worksMode: pricing.worksMode === 'byMembership' ? 'byMembership' : 'byCount',
      membershipRates: mapMembershipRates(pricing.membershipRates)
    },
    resources: mapResources(data.resources),
    checkInSuggested: asOptionalString(data.checkInSuggested),
    checkOutSuggested: asOptionalString(data.checkOutSuggested),
    consentPolicy: data.consentPolicy === 'noviceOnly' ? 'noviceOnly' : 'standard',
    createdBy: asOptionalString(data.createdBy),
    createdAt: createdAt instanceof Timestamp ? createdAt.toDate() : null,
    updatedAt: updatedAt instanceof Timestamp ? updatedAt.toDate() : null
  };
}

export async function fetchEvents(): Promise<EventRecord[]> {
  const snapshot = await getDocs(eventsRef);
  return snapshot.docs.map(docSnap => mapEvent(docSnap.id, docSnap.data()));
}

/** Members may list these two; drafts and archived events are for event admins. */
export async function fetchEventsByStatus(status: 'published' | 'closed'): Promise<EventRecord[]> {
  const snapshot = await getDocs(query(eventsRef, where('status', '==', status)));
  return snapshot.docs.map(docSnap => mapEvent(docSnap.id, docSnap.data()));
}

export async function fetchEvent(id: string): Promise<EventRecord | null> {
  const snapshot = await getDoc(doc(eventsRef, id));
  return snapshot.exists() ? mapEvent(snapshot.id, snapshot.data()) : null;
}

// The slug is the document id, so Firestore enforces its uniqueness.
export async function createEvent(input: EventInput, createdBy?: string): Promise<string> {
  const ref = doc(eventsRef, input.slug);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    throw new Error('An event with this slug already exists.');
  }

  await setDoc(
    ref,
    removeUndefinedDeep({ ...input, createdBy, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
  );
  return ref.id;
}

/** A field there but undefined is removed from the event; one left out keeps its saved value. */
export async function updateEvent(id: string, input: Partial<EventInput>): Promise<void> {
  await updateDoc(doc(eventsRef, id), { ...deleteEmptied(input), updatedAt: serverTimestamp() });
}

export async function deleteEvent(id: string): Promise<void> {
  await deleteDoc(doc(eventsRef, id));
}
