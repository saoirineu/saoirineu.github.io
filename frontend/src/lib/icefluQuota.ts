import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from './firebase';
import { asOptionalNumber, asRecord } from './firestoreData';

// What a church owes ICEFLU Brazil for each work: a share of the contributions collected,
// but never less than a minimum per participant. The rates are the same for every church
// and kept in catalogs/icefluQuota, where only admins change them; each work record keeps
// the rates it was saved with.

export type IcefluQuotaRates = {
  /** Percentage of the contributions collected, 0–100. */
  sharePercent: number;
  /** EUR per ICEFLU member, at works of the official calendar. */
  memberRate: number;
  /** EUR per visitor, and per participant at works outside the official calendar. */
  visitorRate: number;
};

/**
 * From the 2026-12 meeting notes (50%, €20 per member, €25 per visitor), used until an
 * admin saves other rates. firestore.rules (hasCurrentIcefluQuota) repeats these values.
 */
export const DEFAULT_ICEFLU_QUOTA: IcefluQuotaRates = { sharePercent: 50, memberRate: 20, visitorRate: 25 };

const quotaRef = doc(db, 'catalogs', 'icefluQuota');

/**
 * Reads the rates of the catalog or of a work record. Rates saved before December 2026
 * had a single `minimumPerPerson` (charged per visitor) and no member rate: that amount
 * is the visitor rate, and members take the default, so old records are worked out by
 * the current rules. firestore.rules (upgradedWorkQuota) lets their next save store
 * the same reading.
 */
export function normalizeIcefluQuota(value: unknown): IcefluQuotaRates {
  const data = asRecord(value);
  return {
    sharePercent: asOptionalNumber(data.sharePercent) ?? DEFAULT_ICEFLU_QUOTA.sharePercent,
    memberRate: asOptionalNumber(data.memberRate) ?? DEFAULT_ICEFLU_QUOTA.memberRate,
    visitorRate: asOptionalNumber(data.visitorRate) ?? asOptionalNumber(data.minimumPerPerson) ?? DEFAULT_ICEFLU_QUOTA.visitorRate
  };
}

export async function fetchIcefluQuota(): Promise<IcefluQuotaRates> {
  const snapshot = await getDoc(quotaRef);
  return normalizeIcefluQuota(snapshot.exists() ? snapshot.data() : undefined);
}

export async function saveIcefluQuota(rates: IcefluQuotaRates, uid: string) {
  return setDoc(quotaRef, {
    sharePercent: rates.sharePercent,
    memberRate: rates.memberRate,
    visitorRate: rates.visitorRate,
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}
