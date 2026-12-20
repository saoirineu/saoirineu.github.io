import {
  addDoc,
  collection,
  doc,
  deleteDoc,
  deleteField,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where
} from 'firebase/firestore';

import { db } from './firebase';
import { isChurchCategory, normalizeWorkQuota, workQuotaPayload, type ChurchCategory, type WorkQuotaRates } from './icefluQuota';
import { ITALIAN_REFERENCE_CHURCHES } from './profileCatalog';
import {
  asOptionalNumber,
  asOptionalString,
  asOptionalTimestamp,
  asRecord,
  removeUndefinedDeep
} from './firestoreData';

// A record of a work already held, filed by one of the church's managers
// (see lib/churchManagers.ts). Its Daime usage is booked as an exit movement in
// the Sacrament ledger by the onWorkSacramentChange Cloud Function.

export type WorkReviewStatus = 'pre-approved' | 'reviewed';

export type WorkSacramentUnit = 'L' | 'kg';

export type WorkSacrament = {
  stockId: string;
  itemId: string;
  itemLabel?: string;
  quantity: number;
  unit: WorkSacramentUnit;
};

/**
 * How many batches a work can name. firestore.rules checks each one (about 120 of the 1000
 * expressions a write may evaluate, and two of its ten document reads); a third no longer fits.
 */
export const MAX_WORK_SACRAMENTS = 2;

export type Work = {
  id: string;
  churchId: string;
  churchName: string;
  /** Day the work was held, YYYY-MM-DD. */
  date: string;
  workTypeId: string;
  /** Label at the time of recording: the work-type catalog is admin-editable. */
  workTypeLabel: string;
  workTypeOther?: string;
  /** From the work type's group when saved. Outside the official calendar, the ICEFLU minimum counts everyone. */
  officialCalendar: boolean;
  venueText?: string;
  hymnalText?: string;
  /**
   * `initiated` is shown as ICEFLU members, or as fardados for a church in the process of
   * joining; visitors are derived as total - initiated and never stored. Before the
   * 2026-10-20 meeting these were fardados and bianchi; older records keep that meaning.
   */
  attendees: { total: number; initiated: number };
  /**
   * The Daime batches the work used, each from a stock linked to its church; up to
   * MAX_WORK_SACRAMENTS since 2026-12-11. Records saved before hold a single `sacrament`,
   * read here as a one-batch list and stored as `sacraments` at their next save.
   */
  sacraments: WorkSacrament[];
  /**
   * The work used Daime from outside the ICEFLU stocks ("Sacramento di altra provenienza",
   * requester's note of 2026-12-17): no batch, nothing deducted, no contributions and no
   * ICEFLU Brazil quota.
   */
  externalSacrament: boolean;
  /**
   * EUR. The ICEFLU share is derived, never stored. Records saved before December 2026 may
   * still hold a `venueCost`; it no longer counts and is dropped at their next save. A work
   * with `externalSacrament` stores none, read here as 0.
   */
  contributions: { collected: number };
  /**
   * The ICEFLU Brazil rates in force when the record was created, for its church's category;
   * the rules keep them fixed.
   */
  icefluQuota: WorkQuotaRates;
  reviewStatus: WorkReviewStatus;
  reviewedAt?: Timestamp;
  reviewedBy?: string;
  /**
   * Set when the church's manager approves the record definitively ("Approva
   * definitivamente", 2026-12-17): from then on managers can neither edit nor delete it.
   * Admins can still edit it, and reopen it by clearing these.
   */
  finalizedAt?: Timestamp;
  finalizedBy?: string;
  createdBy?: string;
  createdAt?: Timestamp;
  updatedBy?: string;
  updatedAt?: Timestamp;
};

export type WorkInput = Omit<
  Work,
  'id' | 'reviewStatus' | 'reviewedAt' | 'reviewedBy' | 'finalizedAt' | 'finalizedBy' | 'createdBy' | 'createdAt' | 'updatedBy' | 'updatedAt'
>;

const worksRef = collection(db, 'trabalhos');
const churchesRef = collection(db, 'churches');

function dateString(value: unknown): string {
  if (typeof value === 'string') return value;
  // Early prototype records stored the day as a Timestamp.
  const timestamp = asOptionalTimestamp(value);
  if (!timestamp) return '';
  const date = timestamp.toDate();
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function mapWorkSacrament(value: unknown): WorkSacrament | null {
  const sacrament = asRecord(value);
  const itemId = asOptionalString(sacrament.itemId);
  const stockId = asOptionalString(sacrament.stockId);
  if (!itemId || !stockId) return null;
  return {
    stockId,
    itemId,
    itemLabel: asOptionalString(sacrament.itemLabel),
    quantity: asOptionalNumber(sacrament.quantity) ?? 0,
    unit: sacrament.unit === 'kg' ? 'kg' : 'L'
  };
}

/** `sacraments`, or the single `sacrament` of a record saved before 2026-12-11. */
function mapWorkSacraments(data: Record<string, unknown>): WorkSacrament[] {
  const stored = Array.isArray(data.sacraments) ? data.sacraments : data.sacrament ? [data.sacrament] : [];
  return stored.map(mapWorkSacrament).filter((entry): entry is WorkSacrament => entry !== null);
}

function mapWork(id: string, value: unknown): Work {
  const data = asRecord(value);
  const attendees = asRecord(data.attendees);
  const contributions = asRecord(data.contributions);

  return {
    id,
    churchId: asOptionalString(data.churchId) ?? '',
    churchName: asOptionalString(data.churchName) ?? '',
    date: dateString(data.date),
    workTypeId: asOptionalString(data.workTypeId) ?? '',
    workTypeLabel: asOptionalString(data.workTypeLabel) ?? asOptionalString(data.title) ?? '',
    workTypeOther: asOptionalString(data.workTypeOther),
    officialCalendar: data.officialCalendar === true,
    venueText: asOptionalString(data.venueText),
    hymnalText: asOptionalString(data.hymnalText),
    attendees: {
      total: asOptionalNumber(attendees.total) ?? 0,
      initiated: asOptionalNumber(attendees.initiated) ?? 0
    },
    sacraments: mapWorkSacraments(data),
    externalSacrament: data.externalSacrament === true,
    contributions: {
      collected: asOptionalNumber(contributions.collected) ?? 0
    },
    icefluQuota: normalizeWorkQuota(data.icefluQuota),
    reviewStatus: data.reviewStatus === 'reviewed' ? 'reviewed' : 'pre-approved',
    reviewedAt: asOptionalTimestamp(data.reviewedAt) ?? undefined,
    reviewedBy: asOptionalString(data.reviewedBy),
    finalizedAt: asOptionalTimestamp(data.finalizedAt) ?? undefined,
    finalizedBy: asOptionalString(data.finalizedBy),
    createdBy: asOptionalString(data.createdBy),
    createdAt: asOptionalTimestamp(data.createdAt) ?? undefined,
    updatedBy: asOptionalString(data.updatedBy),
    updatedAt: asOptionalTimestamp(data.updatedAt) ?? undefined
  };
}

function sortWorks(works: Work[]) {
  return works.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

/** Every record — admins only. */
export async function fetchWorks(): Promise<Work[]> {
  const snapshot = await getDocs(worksRef);
  return sortWorks(snapshot.docs.map(docSnapshot => mapWork(docSnapshot.id, docSnapshot.data())));
}

/**
 * The records of the given churches. One equality query per church, because the
 * rules can only prove a manager's access against a single churchId.
 */
export async function fetchWorksForChurches(churchIds: string[]): Promise<Work[]> {
  const snapshots = await Promise.all(
    churchIds.map(churchId => getDocs(query(worksRef, where('churchId', '==', churchId))))
  );
  return sortWorks(snapshots.flatMap(snapshot => snapshot.docs.map(docSnapshot => mapWork(docSnapshot.id, docSnapshot.data()))));
}

function workPayload(input: WorkInput) {
  return {
    churchId: input.churchId,
    churchName: input.churchName,
    date: input.date,
    workTypeId: input.workTypeId,
    workTypeLabel: input.workTypeLabel,
    officialCalendar: input.officialCalendar,
    attendees: { total: input.attendees.total, initiated: input.attendees.initiated },
    icefluQuota: workQuotaPayload(input.icefluQuota)
  };
}

/** A work with Daime from outside the ICEFLU stocks has no contributions, and no batches. */
function contributionsPayload(input: WorkInput) {
  return input.externalSacrament ? undefined : { collected: input.contributions.collected };
}

function sacramentPayload(sacrament: WorkSacrament) {
  return removeUndefinedDeep({
    stockId: sacrament.stockId,
    itemId: sacrament.itemId,
    itemLabel: sacrament.itemLabel || undefined,
    quantity: sacrament.quantity,
    unit: sacrament.unit
  });
}

export async function createWork(input: WorkInput, uid: string) {
  const payload = removeUndefinedDeep({
    ...workPayload(input),
    workTypeOther: input.workTypeOther || undefined,
    venueText: input.venueText || undefined,
    hymnalText: input.hymnalText || undefined,
    externalSacrament: input.externalSacrament || undefined,
    contributions: contributionsPayload(input),
    sacraments: !input.externalSacrament && input.sacraments.length ? input.sacraments.map(sacramentPayload) : undefined,
    reviewStatus: 'pre-approved' satisfies WorkReviewStatus,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });

  return addDoc(worksRef, payload);
}

/**
 * Saves an edit. A manager's edit sends a reviewed record back to pre-approved,
 * since the admin reviewed different figures; an admin's own edit keeps its status.
 */
export async function updateWork(id: string, input: WorkInput, options: { uid: string; keepReview: boolean }) {
  const payload: Record<string, unknown> = {
    ...workPayload(input),
    workTypeOther: input.workTypeOther || deleteField(),
    venueText: input.venueText || deleteField(),
    hymnalText: input.hymnalText || deleteField(),
    externalSacrament: input.externalSacrament || deleteField(),
    contributions: contributionsPayload(input) ?? deleteField(),
    sacraments: !input.externalSacrament && input.sacraments.length ? input.sacraments.map(sacramentPayload) : deleteField(),
    // An older record's single batch is now the list's first.
    sacrament: deleteField(),
    updatedBy: options.uid,
    updatedAt: serverTimestamp()
  };

  if (!options.keepReview) {
    payload.reviewStatus = 'pre-approved' satisfies WorkReviewStatus;
    payload.reviewedAt = deleteField();
    payload.reviewedBy = deleteField();
  }

  return updateDoc(doc(worksRef, id), payload);
}

export async function setWorkReviewStatus(id: string, status: WorkReviewStatus, uid: string) {
  const reviewed = status === 'reviewed';
  return updateDoc(doc(worksRef, id), {
    reviewStatus: status,
    reviewedAt: reviewed ? serverTimestamp() : deleteField(),
    reviewedBy: reviewed ? uid : deleteField(),
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}

/**
 * The manager's definitive approval: the record is locked for managers from then on. Only
 * the approval is written, so it keeps an admin's review.
 */
export async function finalizeWork(id: string, uid: string) {
  return updateDoc(doc(worksRef, id), {
    finalizedAt: serverTimestamp(),
    finalizedBy: uid,
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}

/** Admins only: lifts the definitive approval, so the church's managers can correct the record. */
export async function reopenWork(id: string, uid: string) {
  return updateDoc(doc(worksRef, id), {
    finalizedAt: deleteField(),
    finalizedBy: deleteField(),
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}

export async function deleteWork(id: string) {
  return deleteDoc(doc(worksRef, id));
}

export type ChurchInfo = {
  id: string;
  name: string;
  city?: string;
  state?: string;
  country?: string;
  lineage?: string;
  /** As saved; read it through churchCategory(), which covers churches saved before categories. */
  category?: ChurchCategory;
  leaderName?: string;
  leaderEmail?: string;
  churchEmail?: string;
  observations?: string;
  lat?: number;
  lng?: number;
};

function mergeCatalogChurches(churches: ChurchInfo[]) {
  const byId = new Map<string, ChurchInfo>();
  for (const church of ITALIAN_REFERENCE_CHURCHES) {
    byId.set(church.id, church);
  }
  for (const church of churches) {
    byId.set(church.id, church);
  }
  return Array.from(byId.values());
}

export async function fetchChurches(): Promise<ChurchInfo[]> {
  try {
    const q = query(churchesRef);
    const snapshot = await getDocs(q);
    const churches = snapshot.docs.map(docSnapshot => {
      const data = asRecord(docSnapshot.data());
      return {
        id: docSnapshot.id,
        name: typeof data.name === 'string' && data.name ? data.name : docSnapshot.id,
        city: typeof data.city === 'string' ? data.city : undefined,
        state: typeof data.state === 'string' ? data.state : undefined,
        country: typeof data.country === 'string' ? data.country : undefined,
        lineage: typeof data.lineage === 'string' ? data.lineage : undefined,
        category: isChurchCategory(data.category) ? data.category : undefined,
        leaderName: typeof data.leaderName === 'string' ? data.leaderName : undefined,
        leaderEmail: typeof data.leaderEmail === 'string' ? data.leaderEmail : undefined,
        churchEmail: typeof data.churchEmail === 'string' ? data.churchEmail : undefined,
        observations: typeof data.observations === 'string' ? data.observations : undefined,
        lat: typeof data.lat === 'number' ? data.lat : undefined,
        lng: typeof data.lng === 'number' ? data.lng : undefined
      };
    });
    return mergeCatalogChurches(churches);
  } catch {
    return mergeCatalogChurches([]);
  }
}

export type ChurchInput = {
  name: string;
  city?: string;
  state?: string;
  country?: string;
  lineage?: string;
  category?: ChurchCategory;
  leaderName?: string;
  leaderEmail?: string;
  churchEmail?: string;
  observations?: string;
  lat?: number;
  lng?: number;
};

function buildChurchFirestorePayload(input: ChurchInput, includeCreatedAt = true) {
  return removeUndefinedDeep({
    name: input.name,
    city: input.city || undefined,
    state: input.state || undefined,
    country: input.country || undefined,
    lineage: input.lineage || undefined,
    category: input.category,
    leaderName: input.leaderName || undefined,
    leaderEmail: input.leaderEmail || undefined,
    churchEmail: input.churchEmail || undefined,
    observations: input.observations || undefined,
    lat: typeof input.lat === 'number' ? input.lat : undefined,
    lng: typeof input.lng === 'number' ? input.lng : undefined,
    createdAt: includeCreatedAt ? Timestamp.now() : undefined,
    updatedAt: Timestamp.now()
  });
}

export async function ensureItalianReferenceChurches() {
  await Promise.all(ITALIAN_REFERENCE_CHURCHES.map(church => {
    const payload = buildChurchFirestorePayload(church, false);
    return setDoc(doc(churchesRef, church.id), payload as Record<string, unknown>, { merge: true });
  }));
}

export async function createChurch(input: ChurchInput) {
  const payload = buildChurchFirestorePayload(input);

  return addDoc(churchesRef, payload as Record<string, unknown>);
}

export async function updateChurch(id: string, input: Partial<ChurchInput>) {
  const ref = doc(churchesRef, id);
  const payload = removeUndefinedDeep({
    name: input.name,
    city: input.city,
    state: input.state,
    country: input.country,
    lineage: input.lineage,
    category: input.category,
    leaderName: input.leaderName,
    leaderEmail: input.leaderEmail,
    churchEmail: input.churchEmail,
    observations: input.observations,
    lat: typeof input.lat === 'number' ? input.lat : undefined,
    lng: typeof input.lng === 'number' ? input.lng : undefined,
    updatedAt: Timestamp.now()
  });

  // A church that joins ICEFLU or enters it no longer names another line.
  return updateDoc(ref, {
    ...(payload as Record<string, unknown>),
    ...('lineage' in input && !input.lineage ? { lineage: deleteField() } : {})
  });
}

export async function deleteChurch(id: string) {
  const ref = doc(churchesRef, id);
  return deleteDoc(ref);
}
