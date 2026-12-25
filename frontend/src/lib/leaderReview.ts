import { httpsCallable } from 'firebase/functions';

import type { EventMembership } from './events';
import type { SiteLocale } from './siteLocale';
import { functions } from './firebase';
import { asOptionalString, asRecord } from './firestoreData';

// Leader-review client + shared types. Used by the generic events flow
// (LeaderReviewPage, eventRegistrations); previously lived in europeanGathering.ts.

export type LeaderApprovalDecision = 'approved' | 'approved-interview' | 'approved-psychologist' | 'rejected';

export type InterviewRequirement = 'standard' | 'psychologist';
export type InterviewStatus = 'awaiting' | 'approved' | 'rejected';
export type InterviewOutcome = 'approved' | 'rejected';

export type RegistrationInterview = {
  required: InterviewRequirement;
  status: InterviewStatus;
  resolvedAt?: Date | null;
  resolvedBy?: string;
};

export type LeaderComment = {
  text: string;
  at: Date | null;
  /** Written with the request for an interview: the person was emailed it. */
  forPerson: boolean;
};

export type LeaderView = {
  id: string;
  firstName: string;
  lastName: string;
  country: string;
  church: string;
  centerLeader: string;
  isInitiated: boolean;
  isIcefluMember: boolean;
  isNovice: boolean;
  attendanceMode: 'lodging' | 'meals' | 'spiritual' | null;
  checkIn: string | null;
  checkOut: string | null;
  selectedWorks: string[];
  /** The chosen works by name (missing from views served before 2026-12-20). */
  selectedWorkLabels?: string[];
  /** The event's title in each language, empty where it has none (since 2026-12-20). */
  eventTitle?: Record<SiteLocale, string>;
  /** The room type, in 'rooms' capacity mode. */
  capacityBucket?: string | null;
  /** The answer to the membership question, with contributions by membership. */
  membership?: EventMembership | null;
  contribution: {
    nights: number;
    lodging: number;
    /** Only with room types, where meals are charged apart. */
    meals?: number;
    spiritualWorks: number;
    extras: number;
    total: number;
  };
  leaderApproval: LeaderApprovalDecision | null;
  leaderApprovalRespondedAt: number | null;
  interview: {
    required: InterviewRequirement;
    status: InterviewStatus;
    resolvedAt: number | null;
  } | null;
  /** `forPerson` is missing from views served before 2026-12-25. */
  leaderComments: Array<{ text: string; at: number | null; forPerson?: boolean }>;
};

const leaderViewCallable = httpsCallable<{ id: string; token: string; eventId?: string }, LeaderView>(
  functions,
  'leaderView'
);

const leaderRespondCallable = httpsCallable<
  { id: string; token: string; eventId?: string; comment?: string; decision?: LeaderApprovalDecision; interviewOutcome?: InterviewOutcome },
  LeaderView
>(functions, 'leaderRespond');

const resendLeaderReviewCallable = httpsCallable<
  { id: string; eventId: string; address: string; confirmSelfNominated?: boolean },
  { status: 'sent' | 'queued'; email: string }
>(functions, 'resendLeaderReviewCallable');

/** Why one of these functions refused, when it says so. */
export function refusalReason(error: unknown): string | undefined {
  return asOptionalString(asRecord(asRecord(error).details).reason);
}

/**
 * An event admin sends the leader the review link again, to the address they were shown: it
 * is refused if the registration names another one by now. `confirmSelfNominated` sends it
 * even to an address of the applicant's own, for someone who does lead their church.
 */
export async function resendLeaderReview(args: { id: string; eventId: string; address: string; confirmSelfNominated?: boolean }) {
  const result = await resendLeaderReviewCallable(args);
  return result.data;
}

export async function fetchLeaderView(args: { id: string; token: string; eventId?: string }) {
  const result = await leaderViewCallable(args);
  return result.data;
}

export async function submitLeaderResponse(args: {
  id: string;
  token: string;
  eventId?: string;
  comment?: string;
  decision?: LeaderApprovalDecision;
  interviewOutcome?: InterviewOutcome;
}) {
  const result = await leaderRespondCallable(args);
  return result.data;
}
