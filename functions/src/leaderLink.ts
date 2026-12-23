// When a registration's review link goes out, and when one is out of date. Kept pure so it is
// testable without Firestore.
//
// The link is signed for the registration and for the leader's address, so it stops working
// the moment the address changes: unless a new one goes out, nobody can answer any more.

type Registration = Record<string, unknown> | undefined;

/** An address as the link is signed for it: capitals and outer spaces do not count. */
export function normalizeLeaderAddress(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function leaderAddress(registration: Registration): string {
  return normalizeLeaderAddress(registration?.centerLeaderEmail);
}

/** What the reference church has answered so far; null until it does. */
function leaderAnswer(registration: Registration): string | null {
  const value = registration?.leaderApproval;
  return typeof value === 'string' && value ? value : null;
}

/** Whether both versions of a registration name the same leader. */
export function sameLeader(one: Registration, other: Registration): boolean {
  return leaderAddress(one) === leaderAddress(other);
}

/**
 * Whether the reference church still has something to say: it has not answered, or it asked
 * for an interview and has not recorded the outcome. An administrator who settled the
 * registration by its status needs no answer any more.
 */
export function awaitsLeader(registration: Registration): boolean {
  if (!registration || ['approved', 'rejected', 'archived'].includes(String(registration.status))) return false;
  const answer = leaderAnswer(registration);
  return answer !== 'approved' && answer !== 'rejected';
}

/**
 * Whether an edit sends a link by itself: it named another leader before anyone answered.
 * Once a leader has asked for an interview, the person registered must not be able to pick
 * who records its outcome, so from then on an event admin sends the link.
 */
export function leaderChangedBeforeAnswer(before: Registration, after: Registration): boolean {
  return leaderAddress(after) !== ''
    && !sameLeader(before, after)
    && awaitsLeader(after)
    && leaderAnswer(after) === null;
}

/** Condition on a queued link: the registration still names this leader, who has not answered since. */
export type LeaderReviewGuard = { type: 'leaderReview'; path: string; address: string; answer: string | null };

export function leaderReviewGuard(path: string, registration: Registration): LeaderReviewGuard {
  return { type: 'leaderReview', path, address: leaderAddress(registration), answer: leaderAnswer(registration) };
}

export function leaderReviewGuardAllows(
  guard: LeaderReviewGuard,
  document: { exists: boolean; data?: Record<string, unknown> }
): boolean {
  return document.exists
    && awaitsLeader(document.data)
    && leaderAddress(document.data) === guard.address
    && leaderAnswer(document.data) === guard.answer;
}
