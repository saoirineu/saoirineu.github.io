// Server-side capacity accounting for event registrations.
//
// This used to run in the browser: adjustEventCapacity() incremented the bucket
// inside the same transaction that wrote the registration, which meant the rule
// had to let clients write the counters — and a rule cannot verify a count, so
// any signed-in member could set reserved to capacity (closing the event for
// everyone) or to zero (overbooking it).
//
// The count is now derived here, from the registrations themselves, so it is
// authoritative and self-healing: whatever a counter says, the next write
// recomputes it from the documents that actually exist.
//
// Pure, so the arithmetic is testable without a Firestore harness.

export type CapacityBucket = { id: string; capacity: number };
export type CapacityRow = CapacityBucket & { reserved: number; available: number };

/** Mirrors capacityBlockingStatuses in frontend/src/lib/eventRegistrations.ts. */
const BLOCKING_STATUSES = ['pending', 'under-review', 'approved'];

export function statusBlocksCapacity(status: unknown): boolean {
  return typeof status === 'string' && BLOCKING_STATUSES.includes(status);
}

/** What says whether a registration counts, and against which bucket. */
export type CountedRegistration = {
  capacityBucket?: unknown;
  status?: unknown;
  leaderApproval?: unknown;
  paymentApproval?: unknown;
};

/**
 * Whether a registration holds its place. While it is pending, a refusal by the leader or of
 * the payment gives the place back, and an approval after it takes the place again: the leader
 * can change their mind, and the person can send another proof of payment. The other statuses
 * are an event admin's decision, so there the status alone counts.
 */
export function holdsPlace(registration: CountedRegistration): boolean {
  if (!statusBlocksCapacity(registration.status)) return false;
  return registration.status !== 'pending'
    || (registration.leaderApproval !== 'rejected' && registration.paymentApproval !== 'rejected');
}

/**
 * Whether a counter can be kept in a document of this name. The ids the event form gives can; the
 * name of a type saved before 2026-12-23, which stands in for its id, may not: "Camera 3/4".
 */
function isDocumentId(name: string): boolean {
  return name !== '' && !name.includes('/') && name !== '.' && name !== '..' && !/^__.*__$/.test(name);
}

/**
 * What identifies a room type, in its counter and in the registrations made for it. A type saved
 * before 2026-12-25 has no id: its name stands in, as mapEvent() has it in the frontend.
 */
export function roomId(room: { id?: unknown; name?: unknown }): string {
  if (typeof room.id === 'string' && room.id) return room.id;
  return typeof room.name === 'string' ? room.name : '';
}

/**
 * Mirrors eventCapacityBuckets in the frontend: 'rooms' mode gives one bucket per
 * room type, anything else a single bucket called 'total'. A room type whose id cannot
 * hold a counter is left out, so that it does not stop the count of the others.
 */
export function eventCapacityBuckets(event: Record<string, unknown> | undefined): CapacityBucket[] {
  if (!event) return [];

  if (event.capacityMode === 'rooms') {
    const rooms = Array.isArray(event.rooms) ? event.rooms : [];
    return rooms
      .map(room => {
        const entry = (room ?? {}) as { id?: unknown; name?: unknown; capacity?: unknown };
        const capacity = typeof entry.capacity === 'number' && entry.capacity >= 0 ? entry.capacity : 0;
        return { id: roomId(entry), capacity };
      })
      .filter(bucket => isDocumentId(bucket.id));
  }

  const totalSlots = typeof event.totalSlots === 'number' && event.totalSlots >= 0 ? event.totalSlots : 0;
  return [{ id: 'total', capacity: totalSlots }];
}

/**
 * Recomputes every bucket from the registrations that exist.
 *
 * A registration counts against a bucket when it still holds a place and its
 * capacityBucket names that bucket. Registrations naming no bucket, or one the
 * event no longer defines, count against nothing — the same as the client did when
 * bucketFor() returned null.
 *
 * `reserved` is clamped into [0, capacity]: an event whose rooms shrank below what
 * is already booked should read as full, not as negative availability.
 */
export function computeCapacityRows(
  buckets: readonly CapacityBucket[],
  registrations: readonly CountedRegistration[]
): CapacityRow[] {
  const counts = new Map<string, number>();
  for (const registration of registrations) {
    if (!holdsPlace(registration)) continue;
    const bucketId = registration.capacityBucket;
    if (typeof bucketId !== 'string' || bucketId === '') continue;
    counts.set(bucketId, (counts.get(bucketId) ?? 0) + 1);
  }

  return buckets.map(bucket => {
    const reserved = Math.max(0, Math.min(bucket.capacity, counts.get(bucket.id) ?? 0));
    return { ...bucket, reserved, available: bucket.capacity - reserved };
  });
}
