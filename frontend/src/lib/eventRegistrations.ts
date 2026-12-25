import { FirebaseError } from 'firebase/app';
import {
  Timestamp,
  Transaction,
  collection,
  deleteField,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';

import { createConsentRecord } from './consents';
import {
  chargesWorksByMembership,
  EVENT_MEMBERSHIPS,
  eventRoom,
  fetchEventsByStatus,
  membershipWorkRate,
  type EventMembership,
  type EventRecord
} from './events';
import type { LeaderApprovalDecision, LeaderComment, RegistrationInterview } from './leaderReview';
import { getUploadContentType, validateUploadFile } from './uploads';
import { db, storage } from './firebase';
import {
  asOptionalBoolean,
  asOptionalNumber,
  asOptionalString,
  asOptionalTimestamp,
  asRecord,
  asStringArray,
  removeUndefinedDeep
} from './firestoreData';

// Pure, event-parameterized registration logic (Phase 4c, part 1).
// The Firestore CRUD, capacity transactions, rules and the generic renderer build on these.

export type EventAttendanceMode = 'lodging' | 'meals' | 'spiritual';

export type EventContributionInputs = {
  attendanceMode: EventAttendanceMode;
  checkIn?: string;
  checkOut?: string;
  selectedWorks: string[];
  isInitiated: boolean;
  isIcefluMember: boolean;
  needsExtraLinen: boolean;
  /** The room type's id, in 'rooms' capacity mode. */
  capacityBucket?: string;
  /** With contributions by membership. */
  membership?: EventMembership | '';
};

export type EventContributionBreakdown = {
  nights: number;
  lodging: number;
  /**
   * In 'rooms' capacity mode only: meals per night, for a room type without meals or
   * for coming to the meals alone. Events counted in total slots keep meals inside
   * `lodging`, as the European Gathering's registrations have them.
   */
  meals?: number;
  spiritualWorks: number;
  extras: number;
  total: number;
};

function asDate(value?: string): Date | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function calculateEventNightCount(checkIn?: string, checkOut?: string): number {
  const start = asDate(checkIn);
  const end = asDate(checkOut);
  if (!start || !end) return 0;
  const diffDays = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return diffDays > 0 ? diffDays : 0;
}

function calculateWorksContribution(event: EventRecord, values: EventContributionInputs): number {
  if (chargesWorksByMembership(event)) {
    return event.works
      .filter(work => values.selectedWorks.includes(work.id))
      .reduce((sum, work) => sum + membershipWorkRate(event.pricing.membershipRates, values.membership, work.category), 0);
  }
  const tier = values.isIcefluMember
    ? event.pricing.worksByCount.iceflu
    : values.isInitiated
      ? event.pricing.worksByCount.initiated
      : event.pricing.worksByCount.anyone;
  const worksCount = Math.min(values.selectedWorks.length, event.works.length);
  return tier[worksCount] ?? 0;
}

export function calculateEventContribution(event: EventRecord, values: EventContributionInputs): EventContributionBreakdown {
  const nights = values.attendanceMode === 'spiritual' ? 0 : calculateEventNightCount(values.checkIn, values.checkOut);
  const spiritualWorks = calculateWorksContribution(event, values);
  const { mealsNightRate, lodgingNightRate, extraLinen } = event.pricing;

  if (event.capacityMode !== 'rooms') {
    const lodging = nights * (values.attendanceMode === 'meals' ? mealsNightRate : lodgingNightRate);
    const extras = values.attendanceMode === 'lodging' && values.needsExtraLinen ? extraLinen : 0;
    return { nights, lodging, spiritualWorks, extras, total: lodging + spiritualWorks + extras };
  }

  // By room type (requester's note, 2026-12-14): its price per place, meals only with a
  // type that does not include them, extra linen only with a type without linen.
  const room = values.attendanceMode === 'lodging' ? eventRoom(event, values.capacityBucket) : undefined;
  const lodging = room ? nights * (room.pricePerPlace ?? lodgingNightRate) : 0;
  const meals = values.attendanceMode === 'meals' || (room && !room.mealsIncluded) ? nights * mealsNightRate : 0;
  const extras = room && !room.linenIncluded && values.needsExtraLinen ? extraLinen : 0;
  return { nights, lodging, meals, spiritualWorks, extras, total: lodging + meals + spiritualWorks + extras };
}

export function calculateEventCautionDeposit(event: EventRecord, total: number): number {
  return Math.round(total * event.cautionDepositRate);
}

// ---- Capacity ---------------------------------------------------------------

export type EventCapacityBucket = { id: string; capacity: number };
export type EventCapacitySnapshotRow = EventCapacityBucket & { reserved: number; available: number };

// 'total' mode → a single bucket id 'total'; 'rooms' mode → one bucket per room type, by its id.
export function eventCapacityBuckets(event: EventRecord): EventCapacityBucket[] {
  if (event.capacityMode === 'rooms') {
    return (event.rooms ?? []).map(room => ({ id: room.id, capacity: room.capacity }));
  }
  return [{ id: 'total', capacity: event.totalSlots ?? 0 }];
}

export function totalEventCapacity(event: EventRecord): number {
  return eventCapacityBuckets(event).reduce((sum, bucket) => sum + bucket.capacity, 0);
}

export function buildEventCapacitySnapshot(
  event: EventRecord,
  reservedByBucket: Record<string, number>
): EventCapacitySnapshotRow[] {
  return eventCapacityBuckets(event).map(bucket => {
    const reserved = Math.max(0, Math.min(bucket.capacity, reservedByBucket[bucket.id] ?? 0));
    return { ...bucket, reserved, available: bucket.capacity - reserved };
  });
}

export function totalEventSlotsAvailable(snapshot: EventCapacitySnapshotRow[]): number {
  return snapshot.reduce((sum, row) => sum + row.available, 0);
}

// ---- Validation -------------------------------------------------------------

export type EventRegistrationFormValues = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  country: string;
  church: string;
  centerLeader: string;
  centerLeaderEmail: string;
  isInitiated: boolean;
  isIcefluMember: boolean;
  isNovice: boolean;
  attendanceMode: EventAttendanceMode;
  checkIn: string;
  checkOut: string;
  selectedWorks: string[];
  needsExtraLinen: boolean;
  /** The room type's id, in 'rooms' capacity mode ('' until chosen). */
  capacityBucket: string;
  /** With contributions by membership ('' until chosen). */
  membership: EventMembership | '';
};

export type EventRegistrationValidationError =
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'country'
  | 'church'
  | 'centerLeader'
  | 'centerLeaderEmail'
  | 'membership'
  | 'selectedWorks'
  | 'room'
  | 'checkIn'
  | 'checkOut'
  | 'paymentProof'
  | 'consentDocument';

/** What the event asks of a registration beyond the common fields. */
export type EventRegistrationRequirements = {
  /** A room type to stay in, for 'lodging' in 'rooms' capacity mode. */
  room?: boolean;
  /** The answer to the membership question, with contributions by membership. */
  membership?: boolean;
};

export function eventRegistrationRequirements(event: EventRecord): EventRegistrationRequirements {
  return { room: event.capacityMode === 'rooms', membership: chargesWorksByMembership(event) };
}

export function validateEventRegistration(
  values: EventRegistrationFormValues,
  docs: { paymentProof: File | null; consentDocument: File | null },
  existingPaths: { paymentProofPath?: string; consentDocumentPath?: string },
  requireConsent = false,
  requirements: EventRegistrationRequirements = {}
): EventRegistrationValidationError | null {
  if (!values.firstName.trim()) return 'firstName';
  if (!values.lastName.trim()) return 'lastName';
  if (!values.email.trim()) return 'email';
  if (!values.phone.trim()) return 'phone';
  if (!values.country.trim()) return 'country';
  if (!values.church.trim()) return 'church';
  if (!values.centerLeader.trim()) return 'centerLeader';
  if (!values.centerLeaderEmail.trim()) return 'centerLeaderEmail';
  if (requirements.membership && !EVENT_MEMBERSHIPS.includes(values.membership as EventMembership)) return 'membership';
  if (values.selectedWorks.length === 0) return 'selectedWorks';
  if (requirements.room && values.attendanceMode === 'lodging' && !values.capacityBucket) return 'room';

  if (values.attendanceMode !== 'spiritual') {
    if (!values.checkIn) return 'checkIn';
    if (!values.checkOut) return 'checkOut';
    if (calculateEventNightCount(values.checkIn, values.checkOut) <= 0) return 'checkOut';
  }

  if (!docs.paymentProof && !existingPaths.paymentProofPath) return 'paymentProof';
  if ((values.isNovice || requireConsent) && !docs.consentDocument && !existingPaths.consentDocumentPath) {
    return 'consentDocument';
  }

  return null;
}

// ---- Firestore persistence (Phase 4c.2) -------------------------------------

export type EventRegistrationStatus =
  | 'pending'
  | 'approved'
  | 'under-review'
  | 'payment-overdue'
  | 'rejected'
  | 'archived';

type EventDocumentKey = 'identityDocument' | 'paymentProof' | 'consentDocument';
export type EventUploadableDocuments = Partial<Record<EventDocumentKey, File | null>>;

export type EventRegistrationInput = {
  locale: string;
  firstName: string;
  lastName: string;
  country: string;
  church: string;
  centerLeader: string;
  centerLeaderEmail?: string;
  isInitiated: boolean;
  isIcefluMember: boolean;
  isNovice: boolean;
  attendanceMode: EventAttendanceMode;
  checkIn?: string;
  checkOut?: string;
  selectedWorks: string[];
  needsExtraLinen: boolean;
  capacityBucket?: string;
  membership?: EventMembership;
  identityDocumentName?: string;
  identityDocumentPath?: string;
  paymentProofName?: string;
  paymentProofPath?: string;
  consentDocumentName?: string;
  consentDocumentPath?: string;
  phone?: string;
  phoneCountryCode?: string;
  email?: string;
  contribution: EventContributionBreakdown;
  status: 'pending';
};

export type EventRegistrationRecord = Omit<EventRegistrationInput, 'status'> & {
  id: string;
  eventId: string;
  status: EventRegistrationStatus;
  submittedAt?: Date | null;
  userId?: string;
  leaderApproval?: LeaderApprovalDecision;
  paymentApproval?: 'approved' | 'rejected';
  interview?: RegistrationInterview;
  /** What the leader wrote. Only what is marked `forPerson` is shown to the person. */
  leaderComments?: LeaderComment[];
  /** The applicant gave their own address as the leader's, so no review link was sent. */
  leaderReviewBlocked?: 'self-nominated';
};

const capacityBlockingStatuses: EventRegistrationStatus[] = ['pending', 'under-review', 'approved'];

export function eventStatusBlocksCapacity(status: EventRegistrationStatus) {
  return capacityBlockingStatuses.includes(status);
}

/** Whether the form can send or correct a registration. The Firestore rules refuse anything else. */
export function registrationIsEditable(
  event: Pick<EventRecord, 'status'>,
  registration: Pick<EventRegistrationRecord, 'status'> | null
) {
  return event.status === 'published' && (!registration || registration.status === 'pending');
}

/**
 * The room type a registration is for, by the name it has now. One the event no longer lists
 * shows its id, which is the name it first had. An event without room types has none.
 */
export function registrationRoom(
  event: Pick<EventRecord, 'capacityMode' | 'rooms'>,
  { capacityBucket }: Pick<EventRegistrationRecord, 'capacityBucket'>
): string | undefined {
  if (event.capacityMode !== 'rooms') return undefined;
  return eventRoom(event, capacityBucket)?.name ?? capacityBucket;
}

function registrationsRef(eventId: string) {
  return collection(db, 'events', eventId, 'registrations');
}

function capacityRef(eventId: string) {
  return collection(db, 'events', eventId, 'capacity');
}

function sanitizeFileName(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function bucketFor(event: EventRecord, input: { capacityBucket?: string }): EventCapacityBucket | null {
  const buckets = eventCapacityBuckets(event);
  if (event.capacityMode === 'rooms') {
    return input.capacityBucket ? buckets.find(bucket => bucket.id === input.capacityBucket) ?? null : null;
  }
  return buckets[0] ?? null;
}

async function deleteStoredDocumentIfPresent(path: string) {
  try {
    await deleteObject(ref(storage, path));
  } catch (error) {
    if (error instanceof FirebaseError && error.code === 'storage/object-not-found') return;
    throw error;
  }
}

type StoredDocument = { name: string; path: string };

async function uploadEventRegistrationDocuments(args: {
  eventId: string;
  registrationId: string;
  documents: EventUploadableDocuments;
}): Promise<Partial<Record<EventDocumentKey, StoredDocument>>> {
  const uploaded: StoredDocument[] = [];
  try {
    const entries = await Promise.all(
      Object.entries(args.documents).map(async ([key, file]) => {
        if (!file) return null;
        const validationError = validateUploadFile(file);
        if (validationError === 'invalid-type') throw new Error('Only PDF, JPG, and PNG files are allowed.');
        if (validationError === 'file-too-large') throw new Error('Uploaded files must be 10 MB or smaller.');

        const path = `events/${args.eventId}/registrations/${args.registrationId}/${key}-${sanitizeFileName(file.name)}`;
        await uploadBytes(ref(storage, path), file, { contentType: getUploadContentType(file) });
        const stored = { name: file.name, path };
        uploaded.push(stored);
        return [key, stored] as const;
      })
    );
    return Object.fromEntries(entries.filter((entry): entry is readonly [string, StoredDocument] => entry !== null));
  } catch (error) {
    await Promise.all(uploaded.map(file => deleteStoredDocumentIfPresent(file.path).catch(() => undefined)));
    throw error;
  }
}

/**
 * Refuses a registration when the bucket is already full.
 *
 * Read-only on purpose. The counters are maintained by the
 * onRegistrationCapacityChange Cloud Function and are not client-writable: a rule
 * cannot verify a count, so while the browser wrote these, any member could mark
 * the event full or wipe the reservations.
 *
 * That makes this a check rather than a reservation — it reads a counter the
 * server last wrote, so two people submitting for the final place within the same
 * moment can both pass it. Both registrations then sit in the review queue, where
 * the reference church and the administration see the overbooking long before
 * anyone travels.
 */
async function assertBucketHasRoom(eventId: string, bucket: EventCapacityBucket, transaction: Transaction) {
  const snapshot = await transaction.get(doc(capacityRef(eventId), bucket.id));
  const reserved = snapshot.exists() ? asOptionalNumber(snapshot.data().reserved) ?? 0 : 0;
  if (reserved >= bucket.capacity) {
    throw new Error('No remaining availability for this event.');
  }
}

function mapEventLeaderApproval(value: unknown): LeaderApprovalDecision | undefined {
  return value === 'approved' || value === 'approved-interview' || value === 'approved-psychologist' || value === 'rejected'
    ? value
    : undefined;
}

function mapEventInterview(value: unknown): RegistrationInterview | undefined {
  const data = asRecord(value);
  const required = asOptionalString(data.required);
  if (required !== 'standard' && required !== 'psychologist') return undefined;
  const status = asOptionalString(data.status);
  return { required, status: status === 'approved' || status === 'rejected' ? status : 'awaiting' };
}

function mapLeaderComments(value: unknown): LeaderComment[] {
  return (Array.isArray(value) ? value.map(asRecord) : []).flatMap(({ text, at, forPerson }) =>
    typeof text === 'string' && text ? [{ text, at: asOptionalTimestamp(at)?.toDate() ?? null, forPerson: forPerson === true }] : []
  );
}

function mapEventRegistration(id: string, eventId: string, value: unknown): EventRegistrationRecord {
  const data = asRecord(value);
  const contribution = asRecord(data.contribution);
  const submittedAt = asOptionalTimestamp(data.submittedAt);
  const status = (asOptionalString(data.status) as EventRegistrationStatus) ?? 'pending';

  return {
    id,
    eventId,
    locale: asOptionalString(data.locale) ?? 'pt',
    firstName: asOptionalString(data.firstName) ?? '',
    lastName: asOptionalString(data.lastName) ?? '',
    country: asOptionalString(data.country) ?? '',
    church: asOptionalString(data.church) ?? '',
    centerLeader: asOptionalString(data.centerLeader) ?? '',
    centerLeaderEmail: asOptionalString(data.centerLeaderEmail),
    isInitiated: asOptionalBoolean(data.isInitiated) ?? false,
    isIcefluMember: asOptionalBoolean(data.isIcefluMember) ?? false,
    isNovice: asOptionalBoolean(data.isNovice) ?? false,
    attendanceMode: (asOptionalString(data.attendanceMode) as EventAttendanceMode) ?? 'lodging',
    checkIn: asOptionalString(data.checkIn),
    checkOut: asOptionalString(data.checkOut),
    selectedWorks: asStringArray(data.selectedWorks) ?? [],
    needsExtraLinen: asOptionalBoolean(data.needsExtraLinen) ?? false,
    capacityBucket: asOptionalString(data.capacityBucket),
    membership: EVENT_MEMBERSHIPS.includes(data.membership as EventMembership) ? (data.membership as EventMembership) : undefined,
    identityDocumentName: asOptionalString(data.identityDocumentName),
    identityDocumentPath: asOptionalString(data.identityDocumentPath),
    paymentProofName: asOptionalString(data.paymentProofName),
    paymentProofPath: asOptionalString(data.paymentProofPath),
    consentDocumentName: asOptionalString(data.consentDocumentName),
    consentDocumentPath: asOptionalString(data.consentDocumentPath),
    phone: asOptionalString(data.phone),
    phoneCountryCode: asOptionalString(data.phoneCountryCode),
    email: asOptionalString(data.email),
    contribution: {
      nights: asOptionalNumber(contribution.nights) ?? 0,
      lodging: asOptionalNumber(contribution.lodging) ?? 0,
      meals: asOptionalNumber(contribution.meals),
      spiritualWorks: asOptionalNumber(contribution.spiritualWorks) ?? 0,
      extras: asOptionalNumber(contribution.extras) ?? 0,
      total: asOptionalNumber(contribution.total) ?? 0
    },
    status,
    submittedAt: submittedAt instanceof Timestamp ? submittedAt.toDate() : null,
    userId: asOptionalString(data.userId),
    leaderApproval: mapEventLeaderApproval(data.leaderApproval),
    paymentApproval: mapEventPaymentApproval(data.paymentApproval),
    interview: mapEventInterview(data.interview),
    leaderComments: mapLeaderComments(data.leaderComments),
    leaderReviewBlocked: data.leaderReviewBlocked === 'self-nominated' ? 'self-nominated' : undefined
  };
}

function mapEventPaymentApproval(value: unknown): 'approved' | 'rejected' | undefined {
  return value === 'approved' || value === 'rejected' ? value : undefined;
}

export async function createEventRegistration(args: {
  event: EventRecord;
  input: EventRegistrationInput;
  userId?: string;
  documents?: EventUploadableDocuments;
}) {
  const registrationRef = doc(registrationsRef(args.event.id));
  const registrationId = registrationRef.id;
  const uploaded = await uploadEventRegistrationDocuments({
    eventId: args.event.id,
    registrationId,
    documents: args.documents ?? {}
  });
  const bucket = bucketFor(args.event, args.input);

  const payload = removeUndefinedDeep({
    ...args.input,
    eventId: args.event.id,
    userId: args.userId,
    capacityBucket: bucket?.id,
    identityDocumentName: uploaded.identityDocument?.name ?? args.input.identityDocumentName,
    identityDocumentPath: uploaded.identityDocument?.path ?? args.input.identityDocumentPath,
    paymentProofName: uploaded.paymentProof?.name ?? args.input.paymentProofName,
    paymentProofPath: uploaded.paymentProof?.path ?? args.input.paymentProofPath,
    consentDocumentName: uploaded.consentDocument?.name ?? args.input.consentDocumentName,
    consentDocumentPath: uploaded.consentDocument?.path ?? args.input.consentDocumentPath,
    submittedAt: serverTimestamp()
  });

  try {
    await runTransaction(db, async transaction => {
      if (bucket && eventStatusBlocksCapacity(args.input.status)) {
        await assertBucketHasRoom(args.event.id, bucket, transaction);
      }
      transaction.set(registrationRef, payload);
    });

    if (args.userId && uploaded.consentDocument) {
      await createConsentRecord(args.userId, {
        documentName: uploaded.consentDocument.name,
        documentPath: uploaded.consentDocument.path,
        eventId: registrationId
      }).catch(() => undefined);
    }

    return registrationRef;
  } catch (error) {
    await Promise.all(Object.values(uploaded).map(file => deleteStoredDocumentIfPresent(file.path).catch(() => undefined)));
    if (error instanceof FirebaseError) throw new Error(error.message);
    throw error;
  }
}

export async function fetchMyEventRegistration(eventId: string, userId: string) {
  const snapshot = await getDocs(query(registrationsRef(eventId), where('userId', '==', userId), limit(1)));
  if (snapshot.empty) return null;
  return mapEventRegistration(snapshot.docs[0].id, eventId, snapshot.docs[0].data());
}

/** The closed events this person registered for: their page still shows what they sent. */
export async function fetchMyClosedEvents(userId: string): Promise<EventRecord[]> {
  const closed = await fetchEventsByStatus('closed');
  const mine = await Promise.all(closed.map(event => fetchMyEventRegistration(event.id, userId)));
  return closed.filter((_, index) => mine[index]);
}

export async function fetchEventRegistrations(eventId: string) {
  const snapshot = await getDocs(registrationsRef(eventId));
  return snapshot.docs.map(docSnap => mapEventRegistration(docSnap.id, eventId, docSnap.data()));
}

export async function fetchEventCapacity(event: EventRecord) {
  const snapshot = await getDocs(capacityRef(event.id));
  const reservedByBucket: Record<string, number> = {};
  snapshot.docs.forEach(docSnap => {
    reservedByBucket[docSnap.id] = asOptionalNumber(docSnap.data().reserved) ?? 0;
  });
  return buildEventCapacitySnapshot(event, reservedByBucket);
}

export async function updateMyEventRegistration(args: {
  event: EventRecord;
  id: string;
  input: Omit<EventRegistrationInput, 'status'>;
  documents?: EventUploadableDocuments;
  userId?: string;
}) {
  const registrationDocRef = doc(registrationsRef(args.event.id), args.id);
  const uploaded = await uploadEventRegistrationDocuments({
    eventId: args.event.id,
    registrationId: args.id,
    documents: args.documents ?? {}
  });

  const bucket = bucketFor(args.event, args.input);
  const patch = removeUndefinedDeep({
    ...args.input,
    identityDocumentName: uploaded.identityDocument?.name ?? args.input.identityDocumentName,
    identityDocumentPath: uploaded.identityDocument?.path ?? args.input.identityDocumentPath,
    paymentProofName: uploaded.paymentProof?.name ?? args.input.paymentProofName,
    paymentProofPath: uploaded.paymentProof?.path ?? args.input.paymentProofPath,
    consentDocumentName: uploaded.consentDocument?.name ?? args.input.consentDocumentName,
    consentDocumentPath: uploaded.consentDocument?.path ?? args.input.consentDocumentPath
  });

  try {
    await runTransaction(db, async transaction => {
      const snap = await transaction.get(registrationDocRef);
      if (!snap.exists()) throw new Error('Registration not found.');
      const before = snap.data();
      const status = (asOptionalString(before.status) as EventRegistrationStatus) ?? 'pending';
      // Moving to another room type takes a place there: check it has one, as on create.
      if (bucket && bucket.id !== before.capacityBucket && eventStatusBlocksCapacity(status)) {
        await assertBucketHasRoom(args.event.id, bucket, transaction);
      }
      transaction.update(registrationDocRef, {
        ...patch,
        // In 'rooms' mode, leaving the rooms (meals or works only) gives the place back.
        ...(args.event.capacityMode === 'rooms' && !bucket && before.capacityBucket ? { capacityBucket: deleteField() } : {})
      });
    });

    if (args.userId && uploaded.consentDocument) {
      await createConsentRecord(args.userId, {
        documentName: uploaded.consentDocument.name,
        documentPath: uploaded.consentDocument.path,
        eventId: args.id
      }).catch(() => undefined);
    }
  } catch (error) {
    await Promise.all(Object.values(uploaded).map(file => deleteStoredDocumentIfPresent(file.path).catch(() => undefined)));
    if (error instanceof FirebaseError) throw new Error(error.message);
    throw error;
  }
}

export async function updateEventRegistrationStatus(args: { event: EventRecord; id: string; status: EventRegistrationStatus }) {
  const registrationDocRef = doc(registrationsRef(args.event.id), args.id);
  await runTransaction(db, async transaction => {
    const snap = await transaction.get(registrationDocRef);
    if (!snap.exists()) throw new Error('Registration not found.');
    // Capacity follows from the status; onRegistrationCapacityChange recounts.
    transaction.update(registrationDocRef, { status: args.status });
  });
}

// Administration (payment) approval, written from the authenticated eventadmin panel.
// The both-approved → status:'approved' + user email is handled by the onRegistrationBothApproved trigger.
export async function updateEventRegistrationPaymentApproval(args: {
  event: EventRecord;
  id: string;
  paymentApproval: 'approved' | 'rejected';
}) {
  const registrationDocRef = doc(registrationsRef(args.event.id), args.id);
  await updateDoc(registrationDocRef, {
    paymentApproval: args.paymentApproval,
    paymentApprovalRespondedAt: serverTimestamp()
  });
}

export async function deleteEventRegistration(args: { event: EventRecord; registration: EventRegistrationRecord }) {
  const paths = [
    args.registration.identityDocumentPath,
    args.registration.paymentProofPath,
    args.registration.consentDocumentPath
  ].filter((value): value is string => typeof value === 'string' && value.length > 0);

  await Promise.all(paths.map(path => deleteStoredDocumentIfPresent(path).catch(() => undefined)));

  await runTransaction(db, async transaction => {
    transaction.delete(doc(registrationsRef(args.event.id), args.registration.id));
  });
}

export async function resolveEventDocumentUrl(path: string) {
  return getDownloadURL(ref(storage, path));
}
