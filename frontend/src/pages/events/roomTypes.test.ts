import { getDoc, updateDoc } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { eventCapacityBuckets, registrationRoom } from '../../lib/eventRegistrations';
import { fetchEvent, updateEvent, validateEventInput } from '../../lib/events';
import { buildEventInput, emptyEventFormRoom, prefillEventForm, type EventFormRoom } from './form';

// Room types through the event form and Firestore, which is replaced with `stored`. Registrations
// hold a type's id, so whatever the event admin does to its name, the id must stay.

vi.mock('firebase/firestore', async importOriginal => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  getDoc: vi.fn(),
  updateDoc: vi.fn()
}));

let stored: Record<string, unknown>;

beforeEach(() => {
  vi.mocked(getDoc).mockImplementation(async () => ({ id: 'lavori', exists: () => true, data: () => stored }) as never);
  vi.mocked(updateDoc).mockImplementation(async (_ref: unknown, update: unknown) => { stored = { ...stored, ...(update as object) }; });
  // Saved before 2026-12-25: the types have no id.
  stored = {
    title: { it: 'Lavori' }, slug: 'lavori', status: 'published', capacityMode: 'rooms',
    rooms: [{ name: 'Doppia', capacity: 4, pricePerPlace: 40 }, { name: 'Camerata', capacity: 10, pricePerPlace: 20 }],
    works: [{ id: 'w1', label: { it: 'Concentrazione' }, dateTime: '2027-05-01T19:00' }]
  };
});

/** Opens the event in the form, changes its room types and saves it. */
async function save(change: (rooms: EventFormRoom[]) => EventFormRoom[]) {
  const form = prefillEventForm((await fetchEvent('lavori'))!);
  const input = buildEventInput({ ...form, rooms: change(form.rooms) });
  expect(validateEventInput(input)).toBeNull();
  await updateEvent('lavori', input);
  return (await fetchEvent('lavori'))!;
}

const typed = (name: string): EventFormRoom => ({ ...emptyEventFormRoom, name, capacity: '2', pricePerPlace: '30' });
const rename = (from: string, to: string) => (rooms: EventFormRoom[]) => rooms.map(room => (room.name === from ? { ...room, name: to } : room));

describe('the room types of an event', () => {
  it('keep the registrations made for them when they are renamed', async () => {
    const before = eventCapacityBuckets((await fetchEvent('lavori'))!);
    expect(before).toEqual([{ id: 'Doppia', capacity: 4 }, { id: 'Camerata', capacity: 10 }]);

    const event = await save(rename('Doppia', 'Matrimoniale'));
    expect(eventCapacityBuckets(event)).toEqual(before);
    expect(registrationRoom(event, { capacityBucket: 'Doppia' })).toBe('Matrimoniale');

    expect(eventCapacityBuckets(await save(rename('Matrimoniale', 'Camera 1/2')))).toEqual(before);
  });

  it('can swap names', async () => {
    await save(rename('Doppia', 'x'));
    await save(rename('Camerata', 'Doppia'));
    const event = await save(rename('x', 'Camerata'));
    expect(event.rooms?.map(room => [room.id, room.name])).toEqual([['Doppia', 'Camerata'], ['Camerata', 'Doppia']]);
  });

  it('never share an id with a new type, whatever its name', async () => {
    await save(rename('Doppia', 'Tripla'));
    const event = await save(rooms => [typed('Doppia'), ...rooms, typed('Tenda 3/4')]);
    expect(event.rooms?.map(room => [room.id, room.name])).toEqual([
      ['Doppia 2', 'Doppia'], ['Doppia', 'Tripla'], ['Camerata', 'Camerata'], ['tenda-3-4', 'Tenda 3/4']
    ]);
  });

  it('find their registrations again when one is removed and added back', async () => {
    const without = await save(rooms => rooms.filter(room => room.name !== 'Doppia'));
    // Meanwhile the registration still says what it was for.
    expect(registrationRoom(without, { capacityBucket: 'Doppia' })).toBe('Doppia');
    const event = await save(rooms => [...rooms, typed('Doppia')]);
    expect(eventCapacityBuckets(event).map(bucket => bucket.id)).toEqual(['Camerata', 'Doppia']);
  });

  it('get a proper id at the next save when the old name could not be one', async () => {
    stored.rooms = [{ name: 'Camera 3/4', capacity: 4, pricePerPlace: 40 }];
    const event = await save(rooms => rooms);
    expect(event.rooms?.map(room => [room.id, room.name])).toEqual([['camera-3-4', 'Camera 3/4']]);
  });

  it('tell two types with one id apart from the next save', async () => {
    stored.rooms = [{ name: 'Doppia', capacity: 4, pricePerPlace: 40 }, { name: 'Doppia', capacity: 2, pricePerPlace: 30 }];
    const event = await save(rooms => [rooms[0], { ...rooms[1], name: 'Singola' }]);
    expect(event.rooms?.map(room => room.id)).toEqual(['Doppia', 'Singola']);
  });
});

describe('the room type of a registration', () => {
  it('is none for an event that counts its places in one total', async () => {
    stored = { ...stored, capacityMode: 'total', totalSlots: 5 };
    expect(registrationRoom((await fetchEvent('lavori'))!, { capacityBucket: 'total' })).toBeUndefined();
  });

  it('is none for someone who does not stay the night', async () => {
    expect(registrationRoom((await fetchEvent('lavori'))!, { capacityBucket: undefined })).toBeUndefined();
  });
});
