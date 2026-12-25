import { describe, expect, it } from 'vitest';

import type { EventRecord } from './events';
import {
  buildEventCapacitySnapshot,
  calculateEventCautionDeposit,
  calculateEventContribution,
  calculateEventNightCount,
  eventCapacityBuckets,
  registrationIsEditable,
  totalEventCapacity,
  totalEventSlotsAvailable,
  validateEventRegistration,
  type EventRegistrationFormValues
} from './eventRegistrations';

function gatheringEvent(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    id: 'encontro-europeu-2026',
    title: { pt: 'Encontro', en: 'Gathering', es: '', it: '' },
    slug: 'encontro-europeu-2026',
    status: 'published',
    kind: 'multi',
    capacityMode: 'total',
    totalSlots: 80,
    cautionDepositRate: 0.3,
    payment: {},
    works: [
      { id: 'fri', label: { pt: '', en: 'Fri', es: '', it: '' }, dateTime: '2026-09-25T19:00' },
      { id: 'sat', label: { pt: '', en: 'Sat', es: '', it: '' }, dateTime: '2026-09-26T19:00' },
      { id: 'mon', label: { pt: '', en: 'Mon', es: '', it: '' }, dateTime: '2026-09-28T19:00' },
      { id: 'wed', label: { pt: '', en: 'Wed', es: '', it: '' }, dateTime: '2026-09-30T19:00' }
    ],
    pricing: {
      lodgingNightRate: 70,
      mealsNightRate: 30,
      extraLinen: 20,
      worksByCount: {
        anyone: [0, 100, 180, 240, 300],
        initiated: [0, 80, 150, 210, 260],
        iceflu: [0, 60, 110, 150, 190]
      }
    },
    ...overrides
  };
}

describe('sending or correcting a registration', () => {
  it('needs a published event', () => {
    expect(registrationIsEditable({ status: 'published' }, null)).toBe(true);
    for (const status of ['draft', 'closed', 'archived'] as const) {
      expect(registrationIsEditable({ status }, null)).toBe(false);
      expect(registrationIsEditable({ status }, { status: 'pending' })).toBe(false);
    }
  });

  it('ends once an event admin has settled the registration', () => {
    expect(registrationIsEditable({ status: 'published' }, { status: 'pending' })).toBe(true);
    for (const status of ['approved', 'under-review', 'payment-overdue', 'rejected', 'archived'] as const) {
      expect(registrationIsEditable({ status: 'published' }, { status })).toBe(false);
    }
  });
});

describe('event contribution', () => {
  it('counts nights', () => {
    expect(calculateEventNightCount('2026-09-25', '2026-09-28')).toBe(3);
    expect(calculateEventNightCount('2026-09-28', '2026-09-25')).toBe(0);
    expect(calculateEventNightCount(undefined, '2026-09-28')).toBe(0);
  });

  it('matches the EG pricing (lodging + ICEFLU tier + extras)', () => {
    expect(
      calculateEventContribution(gatheringEvent(), {
        attendanceMode: 'lodging',
        checkIn: '2026-09-25',
        checkOut: '2026-09-28',
        selectedWorks: ['fri', 'sat'],
        isInitiated: true,
        isIcefluMember: true,
        needsExtraLinen: true
      })
    ).toEqual({ nights: 3, lodging: 210, spiritualWorks: 110, extras: 20, total: 340 });
  });

  it('uses meals rate and no extras when not lodging', () => {
    const result = calculateEventContribution(gatheringEvent(), {
      attendanceMode: 'meals',
      checkIn: '2026-09-25',
      checkOut: '2026-09-27',
      selectedWorks: ['fri'],
      isInitiated: false,
      isIcefluMember: false,
      needsExtraLinen: true
    });
    expect(result).toEqual({ nights: 2, lodging: 60, spiritualWorks: 100, extras: 0, total: 160 });
  });

  it('zeroes lodging for spiritual-only and caps works at the event total', () => {
    const result = calculateEventContribution(gatheringEvent(), {
      attendanceMode: 'spiritual',
      selectedWorks: ['fri', 'sat', 'mon', 'wed', 'extra-ignored'],
      isInitiated: false,
      isIcefluMember: false,
      needsExtraLinen: false
    });
    expect(result).toEqual({ nights: 0, lodging: 0, spiritualWorks: 300, extras: 0, total: 300 });
  });

  it('derives the caution deposit from the event rate', () => {
    expect(calculateEventCautionDeposit(gatheringEvent(), 340)).toBe(102);
    expect(calculateEventCautionDeposit(gatheringEvent({ cautionDepositRate: 0.5 }), 340)).toBe(170);
  });
});

// Room types and contributions by membership (requester's note, 2026-12-14).
describe('event contribution by room type', () => {
  const event = gatheringEvent({
    capacityMode: 'rooms',
    totalSlots: undefined,
    rooms: [
      // Renamed since: registrations hold the id.
      { id: 'Doppia', name: 'Matrimoniale', capacity: 10, pricePerPlace: 45, mealsIncluded: true, linenIncluded: true },
      { id: 'Camerata', name: 'Camerata', capacity: 20, pricePerPlace: 25, mealsIncluded: false, linenIncluded: false },
      // Saved before room prices: the general lodging rate applies.
      { id: 'Vecchia', name: 'Vecchia', capacity: 4 }
    ]
  });
  const stay = {
    attendanceMode: 'lodging' as const,
    checkIn: '2026-09-25',
    checkOut: '2026-09-28',
    selectedWorks: ['fri'],
    isInitiated: false,
    isIcefluMember: false,
    needsExtraLinen: true
  };

  it('charges the type\'s price per place, and nothing more for what it includes', () => {
    expect(calculateEventContribution(event, { ...stay, capacityBucket: 'Doppia' }))
      .toEqual({ nights: 3, lodging: 135, meals: 0, spiritualWorks: 100, extras: 0, total: 235 });
  });

  it('adds meals and extra linen only with a type that does not include them', () => {
    expect(calculateEventContribution(event, { ...stay, capacityBucket: 'Camerata' }))
      .toEqual({ nights: 3, lodging: 75, meals: 90, spiritualWorks: 100, extras: 20, total: 285 });
    expect(calculateEventContribution(event, { ...stay, capacityBucket: 'Camerata', needsExtraLinen: false }).extras).toBe(0);
  });

  it('falls back to the general lodging rate for a type saved without a price', () => {
    expect(calculateEventContribution(event, { ...stay, capacityBucket: 'Vecchia', needsExtraLinen: false }))
      .toMatchObject({ lodging: 210, meals: 90 });
  });

  it('charges no lodging until a type is chosen, and only meals for coming to the meals', () => {
    expect(calculateEventContribution(event, stay)).toMatchObject({ lodging: 0, meals: 0, extras: 0, total: 100 });
    expect(calculateEventContribution(event, { ...stay, attendanceMode: 'meals', capacityBucket: 'Doppia' }))
      .toEqual({ nights: 3, lodging: 0, meals: 90, spiritualWorks: 100, extras: 0, total: 190 });
  });

  it('leaves events counted in total slots as they were', () => {
    expect(calculateEventContribution(gatheringEvent(), { ...stay, capacityBucket: 'Doppia' }))
      .toEqual({ nights: 3, lodging: 210, spiritualWorks: 100, extras: 20, total: 330 });
  });
});

describe('event contribution by membership', () => {
  const event = gatheringEvent({
    works: [
      { id: 'cura-1', label: { pt: '', en: 'Cure', es: '', it: '' }, dateTime: '2026-09-25T19:00', category: 'cura' },
      { id: 'cal-1', label: { pt: '', en: 'Official', es: '', it: '' }, dateTime: '2026-09-26T19:00', category: 'official' },
      { id: 'cal-2', label: { pt: '', en: 'Official 2', es: '', it: '' }, dateTime: '2026-09-27T19:00', category: 'official' }
    ],
    pricing: {
      ...gatheringEvent().pricing,
      worksMode: 'byMembership',
      membershipRates: { italia: { cura: 30, official: 20 }, foreign: { cura: 40, official: 25 }, visitor: 50 }
    }
  });
  const works = (membership: '' | 'iceflu-italia' | 'iceflu-foreign' | 'none', selectedWorks = ['cura-1', 'cal-1', 'cal-2']) =>
    calculateEventContribution(event, {
      attendanceMode: 'spiritual', selectedWorks, isInitiated: true, isIcefluMember: true, needsExtraLinen: false, membership
    }).spiritualWorks;

  it('charges each work by its category and the participant\'s membership', () => {
    expect(works('iceflu-italia')).toBe(70);
    expect(works('iceflu-foreign')).toBe(90);
    expect(works('iceflu-italia', ['cal-1'])).toBe(20);
  });

  it('charges visitors one rate for any work', () => {
    expect(works('none')).toBe(150);
    expect(works('none', ['cura-1'])).toBe(50);
  });

  it('charges nothing until the membership question is answered', () => {
    expect(works('')).toBe(0);
  });
});

describe('event capacity', () => {
  it('uses a single total bucket in total mode', () => {
    const event = gatheringEvent();
    expect(eventCapacityBuckets(event)).toEqual([{ id: 'total', capacity: 80 }]);
    expect(totalEventCapacity(event)).toBe(80);
  });

  it('uses one bucket per room in rooms mode', () => {
    const event = gatheringEvent({
      capacityMode: 'rooms',
      totalSlots: undefined,
      rooms: [
        { id: 'Cedro', name: 'Cedro', capacity: 6 },
        { id: 'Luce', name: 'Stanza della Luce', capacity: 8 }
      ]
    });
    expect(totalEventCapacity(event)).toBe(14);
    const snapshot = buildEventCapacitySnapshot(event, { Cedro: 6, Luce: 2 });
    expect(snapshot).toEqual([
      { id: 'Cedro', capacity: 6, reserved: 6, available: 0 },
      { id: 'Luce', capacity: 8, reserved: 2, available: 6 }
    ]);
    expect(totalEventSlotsAvailable(snapshot)).toBe(6);
  });

  it('clamps reserved counts into range', () => {
    const snapshot = buildEventCapacitySnapshot(gatheringEvent(), { total: 200 });
    expect(snapshot[0]).toEqual({ id: 'total', capacity: 80, reserved: 80, available: 0 });
  });
});

describe('validateEventRegistration', () => {
  const filled: EventRegistrationFormValues = {
    firstName: 'Maria',
    lastName: 'Silva',
    email: 'maria@example.com',
    phone: '123',
    country: 'Italia',
    church: 'Centro',
    centerLeader: 'Dirigente',
    centerLeaderEmail: 'dirigente@example.com',
    isInitiated: false,
    isIcefluMember: false,
    isNovice: false,
    attendanceMode: 'lodging',
    checkIn: '2026-09-25',
    checkOut: '2026-09-28',
    selectedWorks: ['fri'],
    needsExtraLinen: false,
    capacityBucket: '',
    membership: ''
  };
  const someDocs = { paymentProof: new File([''], 'pay.pdf'), consentDocument: null };
  const noDocs = { paymentProof: null, consentDocument: null };

  it('flags the first missing field', () => {
    expect(validateEventRegistration({ ...filled, firstName: '' }, someDocs, {})).toBe('firstName');
    expect(validateEventRegistration({ ...filled, checkOut: '2026-09-24' }, someDocs, {})).toBe('checkOut');
    expect(validateEventRegistration(filled, noDocs, {})).toBe('paymentProof');
  });

  it('requires consent for novices or when aging requires it', () => {
    expect(validateEventRegistration({ ...filled, isNovice: true }, someDocs, {})).toBe('consentDocument');
    expect(validateEventRegistration(filled, someDocs, {}, true)).toBe('consentDocument');
    expect(validateEventRegistration(filled, someDocs, {})).toBeNull();
  });

  it('asks for a room type when lodging by room type, and for the membership answer when it sets the price', () => {
    const rooms = { room: true, membership: false };
    expect(validateEventRegistration(filled, someDocs, {}, false, rooms)).toBe('room');
    expect(validateEventRegistration({ ...filled, capacityBucket: 'Doppia' }, someDocs, {}, false, rooms)).toBeNull();
    // Coming for the meals or the works alone takes no room.
    expect(validateEventRegistration({ ...filled, attendanceMode: 'meals' }, someDocs, {}, false, rooms)).toBeNull();

    const membership = { membership: true };
    expect(validateEventRegistration(filled, someDocs, {}, false, membership)).toBe('membership');
    expect(validateEventRegistration({ ...filled, membership: 'none' }, someDocs, {}, false, membership)).toBeNull();
  });
});
