import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where
} from 'firebase/firestore';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';

import { db, storage } from './firebase';
import { asOptionalNumber, asOptionalString, asOptionalTimestamp, asRecord, asStringArray } from './firestoreData';
import { getUploadContentType, validateUploadFile } from './uploads';
import type { WorkReviewStatus } from './works';

// Donations a church sent to ICEFLU Brazil, with proof of payment: the bank
// statement for a transfer, or the recipient's receipt for money handed over.
// Recorded by the church's managers (lib/churchManagers.ts); reviewed by admins,
// like work records. Receipts live in Storage under the donation's own folder:
// churches/{churchId}/donations/{donationId}/receipt-*.

// Since December 2026 a church's donation either refunds the transport of Daime sent to it
// from a European stock ('transport', naming the transfers it settles) or goes to the
// environmental and social projects in the Amazon ('amazon', naming the year of works it
// pays). The reasons used before stay on the donations that have them; no new one takes them.
export type CurrentDonationReason = 'transport' | 'amazon';
export type LegacyDonationReason = 'feitio' | 'membership' | 'jurua';
export type DonationReason = CurrentDonationReason | LegacyDonationReason;
export type DonationMethod = 'bank-transfer' | 'in-person';

/** The reasons a new donation can take. */
export const DONATION_REASONS: CurrentDonationReason[] = ['transport', 'amazon'];
export const LEGACY_DONATION_REASONS: LegacyDonationReason[] = ['feitio', 'membership', 'jurua'];
export const ALL_DONATION_REASONS: DonationReason[] = [...DONATION_REASONS, ...LEGACY_DONATION_REASONS];
export const DONATION_METHODS: DonationMethod[] = ['bank-transfer', 'in-person'];

/** Where the approval request goes (the same constant sits in functions/src/treasurerMail.ts). */
export const TREASURER_EMAIL = 'amministrazione.iceflu@santodaime.it';

export function isCurrentDonationReason(reason: unknown): reason is CurrentDonationReason {
  return DONATION_REASONS.includes(reason as CurrentDonationReason);
}

export type Donation = {
  id: string;
  churchId: string;
  churchName: string;
  /** Day the donation was sent, YYYY-MM-DD. */
  date: string;
  /** EUR. */
  amount: number;
  reason: DonationReason;
  /** With reason 'transport': the transfers (exits in sacramentTransactions) this donation refunds. */
  transportMovementIds?: string[];
  /** With reason 'amazon': the year of works whose contributions this donation pays. */
  referenceYear?: number;
  recipient: string;
  method: DonationMethod;
  receiptPath: string;
  receiptName: string;
  reviewStatus: WorkReviewStatus;
  reviewedAt?: Timestamp;
  reviewedBy?: string;
  /**
   * Sent to the treasurer for approval ("Invia al tesoriere per approvazione", requester's
   * note of 2026-12-17): from then on managers can neither change nor delete it, and
   * onDonationSentToTreasurer has emailed TREASURER_EMAIL. Admins can lift it.
   */
  finalizedAt?: Timestamp;
  finalizedBy?: string;
  createdBy?: string;
  createdAt?: Timestamp;
  updatedBy?: string;
  updatedAt?: Timestamp;
};

export type DonationInput = Pick<
  Donation,
  | 'churchId' | 'churchName' | 'date' | 'amount' | 'reason' | 'transportMovementIds' | 'referenceYear'
  | 'recipient' | 'method' | 'receiptPath' | 'receiptName'
>;

const donationsRef = collection(db, 'icefluDonations');

function mapDonation(id: string, value: unknown): Donation {
  const data = asRecord(value);
  return {
    id,
    churchId: asOptionalString(data.churchId) ?? '',
    churchName: asOptionalString(data.churchName) ?? '',
    date: asOptionalString(data.date) ?? '',
    amount: asOptionalNumber(data.amount) ?? 0,
    reason: ALL_DONATION_REASONS.includes(data.reason as DonationReason) ? (data.reason as DonationReason) : 'feitio',
    transportMovementIds: data.reason === 'transport' ? asStringArray(data.transportMovementIds) : undefined,
    referenceYear: data.reason === 'amazon' ? asOptionalNumber(data.referenceYear) : undefined,
    recipient: asOptionalString(data.recipient) ?? '',
    method: data.method === 'in-person' ? 'in-person' : 'bank-transfer',
    receiptPath: asOptionalString(data.receiptPath) ?? '',
    receiptName: asOptionalString(data.receiptName) ?? '',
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

function sortDonations(donations: Donation[]) {
  return donations.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

/** Every donation — admins only. */
export async function fetchDonations(): Promise<Donation[]> {
  const snapshot = await getDocs(donationsRef);
  return sortDonations(snapshot.docs.map(docSnapshot => mapDonation(docSnapshot.id, docSnapshot.data())));
}

/** One equality query per church, which is what the rules can prove for a manager. */
export async function fetchDonationsForChurches(churchIds: string[]): Promise<Donation[]> {
  const snapshots = await Promise.all(
    churchIds.map(churchId => getDocs(query(donationsRef, where('churchId', '==', churchId))))
  );
  return sortDonations(snapshots.flatMap(snapshot => snapshot.docs.map(docSnapshot => mapDonation(docSnapshot.id, docSnapshot.data()))));
}

/** The id is chosen before saving, because the receipt is uploaded into the donation's folder first. */
export function newDonationId() {
  return doc(donationsRef).id;
}

function sanitizeFileName(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export async function uploadDonationReceipt(churchId: string, donationId: string, file: File) {
  const validationError = validateUploadFile(file);
  if (validationError === 'invalid-type') {
    throw new Error('Only PDF, JPG, and PNG files are allowed.');
  }
  if (validationError === 'file-too-large') {
    throw new Error('Uploaded files must be 10 MB or smaller.');
  }

  const path = `churches/${churchId}/donations/${donationId}/receipt-${Date.now()}-${sanitizeFileName(file.name)}`;
  await uploadBytes(ref(storage, path), file, { contentType: getUploadContentType(file) });
  return { path, name: file.name };
}

/** Best effort: an orphaned receipt is harmless, a failed save is not. */
export async function deleteDonationReceipt(path: string) {
  try {
    await deleteObject(ref(storage, path));
  } catch {
    // Already gone, or not ours to remove.
  }
}

/** `absent` stands for a field the reason does not take: left out on create, removed on update. */
function donationPayload(input: DonationInput, absent: () => unknown) {
  const transport = input.reason === 'transport' && input.transportMovementIds?.length;
  const amazon = input.reason === 'amazon' && input.referenceYear !== undefined;
  const payload: Record<string, unknown> = {
    churchId: input.churchId,
    churchName: input.churchName,
    date: input.date,
    amount: input.amount,
    reason: input.reason,
    transportMovementIds: transport ? input.transportMovementIds : absent(),
    referenceYear: amazon ? input.referenceYear : absent(),
    recipient: input.recipient,
    method: input.method,
    receiptPath: input.receiptPath,
    receiptName: input.receiptName
  };
  for (const key of Object.keys(payload)) {
    if (payload[key] === undefined) delete payload[key];
  }
  return payload;
}

export async function createDonation(id: string, input: DonationInput, uid: string) {
  return setDoc(doc(donationsRef, id), {
    ...donationPayload(input, () => undefined),
    reviewStatus: 'pre-approved' satisfies WorkReviewStatus,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}

/**
 * Saves an edit. A manager's edit sends a reviewed donation back to pre-approved;
 * an admin's own edit keeps its status.
 */
export async function updateDonation(id: string, input: DonationInput, options: { uid: string; keepReview: boolean }) {
  const payload: Record<string, unknown> = {
    ...donationPayload(input, () => deleteField()),
    updatedBy: options.uid,
    updatedAt: serverTimestamp()
  };

  if (!options.keepReview) {
    payload.reviewStatus = 'pre-approved' satisfies WorkReviewStatus;
    payload.reviewedAt = deleteField();
    payload.reviewedBy = deleteField();
  }

  return updateDoc(doc(donationsRef, id), payload);
}

export async function setDonationReviewStatus(id: string, status: WorkReviewStatus, uid: string) {
  const reviewed = status === 'reviewed';
  return updateDoc(doc(donationsRef, id), {
    reviewStatus: status,
    reviewedAt: reviewed ? serverTimestamp() : deleteField(),
    reviewedBy: reviewed ? uid : deleteField(),
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}

/** Sends the donation to the treasurer: it becomes definitive, and the treasurer is emailed. */
export async function sendDonationToTreasurer(id: string, uid: string) {
  return updateDoc(doc(donationsRef, id), {
    finalizedAt: serverTimestamp(),
    finalizedBy: uid,
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}

/** Admins only: lets the church's managers change the donation again. */
export async function reopenDonation(id: string, uid: string) {
  return updateDoc(doc(donationsRef, id), {
    finalizedAt: deleteField(),
    finalizedBy: deleteField(),
    updatedBy: uid,
    updatedAt: serverTimestamp()
  });
}

/** Removes the record first, so a failure never leaves a donation pointing at a missing receipt. */
export async function deleteDonation(donation: Pick<Donation, 'id' | 'receiptPath'>) {
  await deleteDoc(doc(donationsRef, donation.id));
  if (donation.receiptPath) {
    await deleteDonationReceipt(donation.receiptPath);
  }
}
