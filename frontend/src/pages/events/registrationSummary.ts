import { formatDateTime, formatIsoDate } from '../../lib/dateFormat';
import { chargesWorksByMembership, type EventLocale, type EventMembership, type EventRecord, type LocalizedText } from '../../lib/events';
import type { EventRegistrationRecord } from '../../lib/eventRegistrations';
import type { RegistrationCopy } from './registrationCopy';

export function formatCurrency(value: number) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(value);
}

export function localized(text: LocalizedText, locale: EventLocale) {
  return text[locale] || text.en || text.pt || text.es || text.it || '';
}

export type RegistrationOutcome = 'confirmed' | 'rejected' | 'interview' | 'awaitingPayment' | 'awaitingLeader';

/** Where a registration stands, for the person who sent it; null when there is nothing to say. */
export function registrationOutcome(
  { status, leaderApproval, paymentApproval }: Pick<EventRegistrationRecord, 'status' | 'leaderApproval' | 'paymentApproval'>
): RegistrationOutcome | null {
  // Both the reference church and the administration signed off.
  if (status === 'approved') return 'confirmed';
  if (status === 'rejected' || leaderApproval === 'rejected' || paymentApproval === 'rejected') return 'rejected';
  if (leaderApproval === 'approved-interview' || leaderApproval === 'approved-psychologist') return 'interview';
  if (leaderApproval === 'approved') return 'awaitingPayment';
  return status === 'pending' || status === 'under-review' ? 'awaitingLeader' : null;
}

/** What the leader last wrote to the person about the interview they are waiting for. */
export function interviewNote(
  registration: Pick<EventRegistrationRecord, 'status' | 'leaderApproval' | 'paymentApproval' | 'leaderComments'>
): string | undefined {
  if (registrationOutcome(registration) !== 'interview') return undefined;
  return registration.leaderComments?.filter(comment => comment.forPerson).pop()?.text;
}

export type SummaryRow = { label: string; value: string };

/** What the person sent, ready to show; what they left empty is left out. */
export function registrationSummary(
  event: Pick<EventRecord, 'capacityMode' | 'pricing' | 'works'>,
  registration: EventRegistrationRecord,
  copy: RegistrationCopy,
  locale: EventLocale
): { participation: SummaryRow[]; works: { id: string; label: string; when: string }[]; personal: SummaryRow[] } {
  const rows = (entries: [string, string | undefined][]): SummaryRow[] =>
    entries.flatMap(([label, value]) => (value ? [{ label, value }] : []));

  const modes = { lodging: copy.modeLodging, meals: copy.modeMeals, spiritual: copy.modeSpiritual };
  const memberships: Record<EventMembership, string> = {
    'iceflu-italia': copy.membershipItalia,
    'iceflu-foreign': copy.membershipForeign,
    none: copy.membershipNone
  };
  const membership = chargesWorksByMembership(event)
    ? registration.membership && memberships[registration.membership]
    : registration.isIcefluMember && copy.icefluMember;

  return {
    participation: rows([
      [copy.attendanceMode, modes[registration.attendanceMode]],
      [copy.checkIn, formatIsoDate(registration.checkIn, locale)],
      [copy.checkOut, formatIsoDate(registration.checkOut, locale)],
      // Without room types the counter is called 'total', which is no room.
      [copy.room, event.capacityMode === 'rooms' ? registration.capacityBucket : undefined],
      [copy.priceTableExtraLinen, registration.needsExtraLinen ? copy.yes : undefined]
    ]),
    works: registration.selectedWorks.map(id => {
      const work = event.works.find(candidate => candidate.id === id);
      const when = work ? formatDateTime(work.dateTime, locale) : '';
      const label = work ? localized(work.label, locale) : id;
      return label ? { id, label, when } : { id, label: when, when: '' };
    }),
    personal: rows([
      [copy.firstName, registration.firstName],
      [copy.lastName, registration.lastName],
      [copy.email, registration.email],
      [copy.phone, registration.phone],
      [copy.country, registration.country],
      [copy.church, registration.church],
      [copy.centerLeader, registration.centerLeader],
      [copy.centerLeaderEmail, registration.centerLeaderEmail],
      [
        copy.statusTitle,
        [registration.isInitiated && copy.initiated, membership, registration.isNovice && copy.novice].filter(Boolean).join(' · ')
      ]
    ])
  };
}
