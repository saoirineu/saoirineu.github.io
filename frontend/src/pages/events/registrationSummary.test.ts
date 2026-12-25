import { describe, expect, it } from 'vitest';

import type { EventRecord } from '../../lib/events';
import type { EventRegistrationRecord } from '../../lib/eventRegistrations';
import { registrationCopyByLocale } from './registrationCopy';
import { interviewNote, registrationOutcome, registrationSummary } from './registrationSummary';

const label = (text: string) => ({ pt: text, en: text, es: text, it: text });

const event: Pick<EventRecord, 'capacityMode' | 'rooms' | 'pricing' | 'works'> = {
  capacityMode: 'rooms',
  rooms: [{ id: 'Doppia', name: 'Camera doppia', capacity: 4 }],
  pricing: {
    lodgingNightRate: 0,
    mealsNightRate: 0,
    extraLinen: 0,
    worksByCount: { anyone: [0], initiated: [0], iceflu: [0] },
    worksMode: 'byMembership'
  },
  works: [
    { id: 'w1', label: { ...label('Concentration'), it: 'Concentrazione' }, dateTime: '2026-09-25T19:00' },
    { id: 'w2', label: label(''), dateTime: '2026-09-26T19:00' }
  ]
};

const registration: EventRegistrationRecord = {
  id: 'r1',
  eventId: 'e1',
  status: 'pending',
  locale: 'it',
  firstName: 'Ana',
  lastName: 'Prova',
  country: 'Italia',
  church: 'Centro di prova',
  centerLeader: 'Dirigente di prova',
  isInitiated: true,
  isIcefluMember: true,
  isNovice: false,
  membership: 'iceflu-italia',
  attendanceMode: 'lodging',
  checkIn: '2026-09-25',
  checkOut: '2026-09-27',
  capacityBucket: 'Doppia',
  needsExtraLinen: true,
  selectedWorks: ['w1', 'w2', 'removed'],
  contribution: { nights: 2, lodging: 0, spiritualWorks: 0, extras: 0, total: 0 }
};

const italian = registrationCopyByLocale.it;
const valueOf = (rows: { label: string; value: string }[], name: string) => rows.find(row => row.label === name)?.value;

describe('where a registration stands', () => {
  it.each([
    [{ status: 'pending' }, 'awaitingLeader'],
    [{ status: 'under-review' }, 'awaitingLeader'],
    [{ status: 'pending', leaderApproval: 'approved' }, 'awaitingPayment'],
    [{ status: 'pending', leaderApproval: 'approved-interview' }, 'interview'],
    [{ status: 'pending', leaderApproval: 'rejected' }, 'rejected'],
    [{ status: 'pending', leaderApproval: 'approved', paymentApproval: 'rejected' }, 'rejected'],
    // The event admin has the last word, whatever the leader answered.
    [{ status: 'rejected', leaderApproval: 'approved' }, 'rejected'],
    [{ status: 'approved', leaderApproval: 'rejected' }, 'confirmed'],
    [{ status: 'payment-overdue' }, null],
    [{ status: 'archived' }, null]
  ] as const)('%o is %s', (sent, outcome) => {
    expect(registrationOutcome(sent)).toBe(outcome);
  });
});

describe('what the leader wrote about the interview', () => {
  const comment = (text: string, forPerson: boolean) => ({ text, forPerson, at: null });
  const awaited = { status: 'pending', leaderApproval: 'approved-interview' } as const;

  it('is the last text written for the person, never another comment', () => {
    const leaderComments = [comment('Lunedì', true), comment('Martedì', true), comment('Non lo conosco', false)];
    expect(interviewNote({ ...awaited, leaderComments })).toBe('Martedì');
    expect(interviewNote({ ...awaited, leaderComments: [comment('Non lo conosco', false)] })).toBeUndefined();
    expect(interviewNote(awaited)).toBeUndefined();
  });

  it('goes once the interview has an answer', () => {
    const leaderComments = [comment('Lunedì', true)];
    expect(interviewNote({ ...awaited, leaderApproval: 'approved', leaderComments })).toBeUndefined();
    expect(interviewNote({ ...awaited, status: 'rejected', leaderComments })).toBeUndefined();
  });
});

describe('what a registration says once the event is closed', () => {
  it('shows the stay with dates in the site language', () => {
    expect(registrationSummary(event, registration, italian, 'it').participation).toEqual([
      { label: 'Modalità', value: 'Vitto, alloggio e lavori spirituali' },
      { label: 'Check-in', value: '25/set/2026' },
      { label: 'Check-out', value: '27/set/2026' },
      { label: 'Tipologia di camera', value: 'Camera doppia' },
      { label: 'Lenzuolo di sopra + kit asciugamani', value: 'Sì' }
    ]);
    const english = registrationSummary(event, registration, registrationCopyByLocale.en, 'en').participation;
    expect(valueOf(english, 'Check-in')).toBe('Sep/25/2026');
  });

  it('leaves out what was not chosen', () => {
    const spiritual: EventRegistrationRecord = {
      ...registration, attendanceMode: 'spiritual', checkIn: undefined, checkOut: undefined, needsExtraLinen: false, capacityBucket: undefined
    };
    expect(registrationSummary(event, spiritual, italian, 'it').participation).toEqual([{ label: 'Modalità', value: 'Solo lavori spirituali' }]);
  });

  it('does not take the counter of an event without room types for a room', () => {
    const { participation } = registrationSummary({ ...event, capacityMode: 'total' }, { ...registration, capacityBucket: 'total' }, italian, 'it');
    expect(valueOf(participation, 'Tipologia di camera')).toBeUndefined();
  });

  it('names each work, by its date without a name, and keeps one since removed from the event', () => {
    expect(registrationSummary(event, registration, italian, 'it').works).toEqual([
      { id: 'w1', label: 'Concentrazione', when: '25/set/2026 19:00' },
      { id: 'w2', label: '26/set/2026 19:00', when: '' },
      { id: 'removed', label: 'removed', when: '' }
    ]);
  });

  it('shows the personal data that was given', () => {
    const { personal } = registrationSummary(event, { ...registration, phone: '+39 000', email: 'ana@example.org' }, italian, 'it');
    expect(valueOf(personal, 'Nome')).toBe('Ana');
    expect(valueOf(personal, 'Email')).toBe('ana@example.org');
    expect(personal.some(row => row.label === italian.centerLeaderEmail)).toBe(false);
  });

  it('tells the membership the way the event asked for it', () => {
    const status = (over: Partial<EventRegistrationRecord>, byMembership = true) =>
      valueOf(registrationSummary(
        byMembership ? event : { ...event, pricing: { ...event.pricing, worksMode: 'byCount' } }, { ...registration, ...over }, italian, 'it'
      ).personal, italian.statusTitle);
    expect(status({})).toBe('Fardado · Sono membro ICEFLU Italia');
    expect(status({ isInitiated: false, isNovice: true, membership: 'none' })).toBe('Non sono membro ICEFLU · Prima partecipazione');
    expect(status({ membership: undefined }, false)).toBe('Fardado · Membro ICEFLU in pari con le mensilità');
    expect(status({ isInitiated: false, isIcefluMember: false, membership: undefined }, false)).toBeUndefined();
  });
});
