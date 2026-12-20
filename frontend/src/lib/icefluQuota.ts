import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from './firebase';
import { asOptionalNumber, asRecord } from './firestoreData';

// What a church owes ICEFLU Brazil for each work: a share of the contributions collected,
// but never less than a minimum per participant, which depends on the church's category.
// Admins keep every amount in catalogs/icefluQuota, together with the transport
// reimbursement rates; each work record keeps the rates it was saved with.

/** From the church's record: ICEFLU, in the process of joining, or another line. */
export type ChurchCategory = 'iceflu' | 'approaching' | 'other';
export const CHURCH_CATEGORIES: ChurchCategory[] = ['iceflu', 'approaching', 'other'];

export function isChurchCategory(value: unknown): value is ChurchCategory {
  return CHURCH_CATEGORIES.includes(value as ChurchCategory);
}

/**
 * A church's category; one saved before categories existed takes it from its line: none
 * recorded or ICEFLU is ICEFLU, anything else is another line. firestore.rules
 * (churchCategoryOf) reads it the same way.
 */
export function churchCategory(church: { category?: unknown; lineage?: string } | undefined): ChurchCategory {
  if (isChurchCategory(church?.category)) return church.category;
  const lineage = church?.lineage?.trim() ?? '';
  return !lineage || lineage.toUpperCase() === 'ICEFLU' ? 'iceflu' : 'other';
}

export type QuotaCatalog = {
  /** Percentage of the contributions collected, 0–100, the same for both categories. */
  sharePercent: number;
  iceflu: {
    /** EUR per ICEFLU member, at works of the official calendar. */
    memberOfficialRate: number;
    /** EUR per ICEFLU member, at any other work. */
    memberOtherRate: number;
    /** EUR per visitor, at every work. */
    visitorRate: number;
  };
  approaching: {
    /** EUR per fardado. */
    fardatoRate: number;
    /** EUR per visitor. */
    visitorRate: number;
  };
  /** What a church refunds for Daime sent from a European stock to a local one. */
  transport: {
    /** EUR per litre. */
    litreRate: number;
    /** EUR per kg of gel. */
    gelKgRate: number;
  };
};

/**
 * Free places ("gratuità") at a work, from the requester's note of 2026-12-17: one when at
 * most `threshold` people take part, two above that. They are taken off the members (or
 * fardados) charged the minimum, never below none. Fixed, not admin-editable; each new work
 * keeps a copy in its rates, so records made before carry none and keep their amounts.
 */
export type FreePlaces = {
  /** The largest group that gets `atMost` free places. */
  threshold: number;
  /** Free places for up to `threshold` participants. */
  atMost: number;
  /** Free places above `threshold` participants. */
  above: number;
};

/** firestore.rules (currentWorkQuota) repeats these values. */
export const FREE_PLACES: FreePlaces = { threshold: 10, atMost: 1, above: 2 };

/**
 * From the December 2026 notes, used until an admin saves other amounts. firestore.rules
 * (currentWorkQuota, hasValidReimbursement) repeats these values.
 */
export const DEFAULT_QUOTA_CATALOG: QuotaCatalog = {
  sharePercent: 50,
  iceflu: { memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25 },
  approaching: { fardatoRate: 20, visitorRate: 25 },
  transport: { litreRate: 100, gelKgRate: 200 }
};

/**
 * The rates a work keeps. Records saved since church categories carry the category of
 * their church and its rates; a non-ICEFLU church owes nothing. Older records have no
 * category and a single member rate (read as `legacy`), which only official-calendar
 * works used: outside it every participant paid the visitor rate.
 */
export type WorkQuotaRates =
  | { category: 'iceflu'; sharePercent: number; memberOfficialRate: number; memberOtherRate: number; visitorRate: number; freePlaces?: FreePlaces }
  | { category: 'approaching'; sharePercent: number; fardatoRate: number; visitorRate: number; freePlaces?: FreePlaces }
  | { category: 'other' }
  | { category: 'legacy'; sharePercent: number; memberRate: number; visitorRate: number };

const quotaRef = doc(db, 'catalogs', 'icefluQuota');

function amountOr(value: unknown, fallback: number) {
  return asOptionalNumber(value) ?? fallback;
}

/**
 * Reads the catalog. One saved before categories held flat member and visitor rates: its
 * percentage still applies, and the category rates take the defaults of the December notes.
 */
export function normalizeQuotaCatalog(value: unknown): QuotaCatalog {
  const data = asRecord(value);
  const iceflu = asRecord(data.iceflu);
  const approaching = asRecord(data.approaching);
  const transport = asRecord(data.transport);
  const defaults = DEFAULT_QUOTA_CATALOG;
  return {
    sharePercent: amountOr(data.sharePercent, defaults.sharePercent),
    iceflu: {
      memberOfficialRate: amountOr(iceflu.memberOfficialRate, defaults.iceflu.memberOfficialRate),
      memberOtherRate: amountOr(iceflu.memberOtherRate, defaults.iceflu.memberOtherRate),
      visitorRate: amountOr(iceflu.visitorRate, defaults.iceflu.visitorRate)
    },
    approaching: {
      fardatoRate: amountOr(approaching.fardatoRate, defaults.approaching.fardatoRate),
      visitorRate: amountOr(approaching.visitorRate, defaults.approaching.visitorRate)
    },
    transport: {
      litreRate: amountOr(transport.litreRate, defaults.transport.litreRate),
      gelKgRate: amountOr(transport.gelKgRate, defaults.transport.gelKgRate)
    }
  };
}

/** The rates a new work of a church in this category takes, free places included. */
export function workQuotaForCategory(catalog: QuotaCatalog, category: ChurchCategory): WorkQuotaRates {
  const freePlaces = { ...FREE_PLACES };
  if (category === 'iceflu') return { category, sharePercent: catalog.sharePercent, ...catalog.iceflu, freePlaces };
  if (category === 'approaching') return { category, sharePercent: catalog.sharePercent, ...catalog.approaching, freePlaces };
  return { category: 'other' };
}

/** The free places a record carries, if it was saved since they exist (2026-12-17). */
function normalizeFreePlaces(value: unknown): FreePlaces | undefined {
  const data = asRecord(value);
  const threshold = asOptionalNumber(data.threshold);
  const atMost = asOptionalNumber(data.atMost);
  const above = asOptionalNumber(data.above);
  return threshold === undefined || atMost === undefined || above === undefined ? undefined : { threshold, atMost, above };
}

/**
 * Reads a work record's rates. Records without a category predate church categories.
 * Those saved before December 2026 had a single `minimumPerPerson` (charged per visitor)
 * and no member rate: that amount is the visitor rate, and members take €20.
 * firestore.rules (upgradedWorkQuota) lets their next save store the same reading.
 */
export function normalizeWorkQuota(value: unknown): WorkQuotaRates {
  const data = asRecord(value);
  const share = amountOr(data.sharePercent, DEFAULT_QUOTA_CATALOG.sharePercent);
  if (data.category === 'other') return { category: 'other' };
  const freePlaces = normalizeFreePlaces(data.freePlaces);
  if (data.category === 'iceflu') {
    const defaults = DEFAULT_QUOTA_CATALOG.iceflu;
    return {
      category: 'iceflu',
      sharePercent: share,
      memberOfficialRate: amountOr(data.memberOfficialRate, defaults.memberOfficialRate),
      memberOtherRate: amountOr(data.memberOtherRate, defaults.memberOtherRate),
      visitorRate: amountOr(data.visitorRate, defaults.visitorRate),
      ...(freePlaces ? { freePlaces } : {})
    };
  }
  if (data.category === 'approaching') {
    const defaults = DEFAULT_QUOTA_CATALOG.approaching;
    return {
      category: 'approaching',
      sharePercent: share,
      fardatoRate: amountOr(data.fardatoRate, defaults.fardatoRate),
      visitorRate: amountOr(data.visitorRate, defaults.visitorRate),
      ...(freePlaces ? { freePlaces } : {})
    };
  }
  return {
    category: 'legacy',
    sharePercent: share,
    memberRate: amountOr(data.memberRate, 20),
    visitorRate: asOptionalNumber(data.visitorRate) ?? amountOr(data.minimumPerPerson, 25)
  };
}

/** The rates as stored on a record: older records keep their shape without a category. */
export function workQuotaPayload(rates: WorkQuotaRates): Record<string, unknown> {
  if (rates.category === 'legacy') {
    return { sharePercent: rates.sharePercent, memberRate: rates.memberRate, visitorRate: rates.visitorRate };
  }
  return { ...rates };
}

/** Whether the church's works owe ICEFLU Brazil anything: not for non-ICEFLU churches. */
export function owesQuota(rates: WorkQuotaRates): rates is Exclude<WorkQuotaRates, { category: 'other' }> {
  return rates.category !== 'other';
}

export async function fetchQuotaCatalog(): Promise<QuotaCatalog> {
  const snapshot = await getDoc(quotaRef);
  return normalizeQuotaCatalog(snapshot.exists() ? snapshot.data() : undefined);
}

export async function saveQuotaCatalog(catalog: QuotaCatalog, uid: string) {
  return setDoc(quotaRef, {
    sharePercent: catalog.sharePercent,
    iceflu: { ...catalog.iceflu },
    approaching: { ...catalog.approaching },
    transport: { ...catalog.transport },
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}
