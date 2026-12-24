import { deleteField, updateDoc } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildChurchPayload, prefillChurchForm, type ChurchFormState } from '../pages/churches/form';
import { buildEventInput, initialEventForm, type EventFormValues } from '../pages/events/form';
import { buildItemPayload, itemToItemForm, type ItemFormState } from '../pages/sacrament/form';
import { movementFields } from '../pages/sacrament/transfer';
import { updateEvent } from './events';
import { updateItem, updateStock, updateTransaction, type SacramentItem } from './sacrament';
import { updateChurch, type ChurchInfo } from './works';

// Emptying an optional field and saving must remove it from the document, and must not touch
// what the person did not edit. updateDoc() is replaced with one that works on `stored`.

vi.mock('firebase/firestore', async importOriginal => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  updateDoc: vi.fn()
}));

let stored: Record<string, unknown>;

beforeEach(() => {
  vi.mocked(updateDoc).mockImplementation(async (_ref: unknown, update: unknown) => {
    for (const [field, value] of Object.entries(update as Record<string, unknown>)) {
      if (value === undefined) throw new Error(`Unsupported field value: undefined (${field})`);
      if (deleteField().isEqual(value as never)) delete stored[field];
      else stored[field] = value;
    }
  });
});

describe('a church', () => {
  const church = {
    id: 'c1', name: 'Casa', city: 'Assisi', country: 'Italia', category: 'iceflu', lineage: 'ICEFLU',
    leaderName: 'Bruno', leaderEmail: 'bruno@example.com', observations: 'nota', lat: 43.07, lng: 12.6
  } satisfies ChurchInfo;

  const save = async (edits: Partial<ChurchFormState>) => {
    const { id, ...fields } = church;
    stored = { ...fields };
    await updateChurch(id, buildChurchPayload({ ...prefillChurchForm(church), ...edits }));
    return stored;
  };

  it('loses the fields the form emptied, and keeps the others', async () => {
    const saved = await save({ leaderEmail: '', city: ' ', lat: '', lng: '' });
    for (const field of ['leaderEmail', 'city', 'lat', 'lng']) expect(saved).not.toHaveProperty(field);
    expect(saved).toMatchObject({ name: 'Casa', country: 'Italia', leaderName: 'Bruno', observations: 'nota', lineage: 'ICEFLU' });
  });

  it('keeps its coordinates when what was typed is not a number', async () => {
    expect(await save({ lat: '43,07', lng: '12.7' })).toMatchObject({ lat: 43.07, lng: 12.7 });
  });

  it('keeps what a partial update does not name', async () => {
    stored = { name: 'Casa', leaderEmail: 'bruno@example.com' };
    await updateChurch('c1', { name: 'Casa nuova' });
    expect(stored).toMatchObject({ name: 'Casa nuova', leaderEmail: 'bruno@example.com' });
  });
});

describe('an event', () => {
  const form: EventFormValues = { ...initialEventForm, titleIt: 'Lavori', slug: 'lavori', totalSlots: '40', paymentIban: 'IT00' };
  const links = { pt: '', en: '', es: '', it: 'https://example.com/programma.pdf' };

  it('loses the dates, the links and the payment details the form emptied', async () => {
    stored = { ...buildEventInput(form), checkInSuggested: '2027-05-01', checkOutSuggested: '2027-05-04', resources: { programUrl: links }, createdBy: 'organizer' };
    await updateEvent('lavori', buildEventInput({ ...form, checkOutSuggested: '2027-05-05', paymentIban: '' }));
    expect(stored).not.toHaveProperty('checkInSuggested');
    expect(stored).not.toHaveProperty('resources');
    expect(stored).toMatchObject({ checkOutSuggested: '2027-05-05', totalSlots: 40, payment: {}, createdBy: 'organizer' });
    expect(stored.payment).not.toHaveProperty('iban');
  });

  it('keeps its room types when the places are counted in one total', async () => {
    const rooms = [{ name: 'Tenda', capacity: 2, pricePerPlace: 10, mealsIncluded: false, linenIncluded: false }];
    stored = { ...buildEventInput(form), capacityMode: 'rooms', rooms };
    await updateEvent('lavori', buildEventInput(form));
    expect(stored).toMatchObject({ capacityMode: 'total', totalSlots: 40, rooms });
  });
});

describe('the Sacrament area', () => {
  it('a stock loses its place, and its churches only when they are unticked', async () => {
    stored = { name: 'Roma', location: 'Via Appia', churchIds: ['c1'], churchNames: ['Casa'], scope: 'local' };
    await updateStock('s1', { name: 'Roma', location: undefined });
    expect(stored).not.toHaveProperty('location');
    expect(stored).toMatchObject({ churchIds: ['c1'], churchNames: ['Casa'], scope: 'local' });

    await updateStock('s1', { churchIds: [], churchNames: [] });
    expect(stored).not.toHaveProperty('churchIds');
    expect(stored).not.toHaveProperty('churchNames');
  });

  const batch = {
    id: 'i1', stockId: 's1', degree: '2', form: 'liquid', concentration: '3x1', originChurchId: 'c1', originChurchName: 'Casa',
    responsiblePerson: 'Bruno', feitioDate: '2026-03-01', feitioDateEnd: '2026-03-10', notes: 'nota', sourceStockId: 's0'
  } satisfies SacramentItem;

  const saveBatch = async (edits: Partial<ItemFormState>, churches = [{ id: 'c1', name: 'Casa' }]) => {
    const { id, ...fields } = batch;
    stored = { ...fields };
    await updateItem(id, buildItemPayload({ ...itemToItemForm(batch), ...edits }, 's1', churches));
    return stored;
  };

  it('a batch loses the fields the form emptied', async () => {
    const saved = await saveBatch({ responsiblePerson: '', originChurchId: '', concentration: '', feitioDate: '' });
    for (const field of ['responsiblePerson', 'originChurchId', 'originChurchName', 'concentration', 'feitioDate', 'feitioDateEnd']) {
      expect(saved).not.toHaveProperty(field);
    }
    expect(saved).toMatchObject({ degree: '2', notes: 'nota', sourceStockId: 's0' });
  });

  it('a batch keeps the end of its feitio, which the form does not show, and the name of a church it cannot find', async () => {
    expect(await saveBatch({ notes: 'altra nota' }, [])).toMatchObject({
      notes: 'altra nota', feitioDate: '2026-03-01', feitioDateEnd: '2026-03-10', originChurchId: 'c1', originChurchName: 'Casa'
    });
  });

  it('a movement loses the missionary and the notes the form emptied', async () => {
    stored = { itemId: 'i1', stockId: 's1', type: 'exit', date: '2026-03-01', quantity: 2, missionaryName: 'Anna', notes: 'nota', destinationChurchId: 'c1', createdBy: 'custodian' };
    await updateTransaction('t1', { type: 'exit', ...movementFields({ date: '2026-03-02', quantity: '2,5', missionary: '', notes: '' }) });
    expect(stored).toEqual({ itemId: 'i1', stockId: 's1', type: 'exit', date: '2026-03-02', quantity: 2.5, destinationChurchId: 'c1', createdBy: 'custodian' });
  });
});
