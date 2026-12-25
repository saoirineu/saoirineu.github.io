import assert from 'node:assert/strict';
import { test } from 'node:test';

import { eventName, eventTitles, namedEvent, registrationMembership, registrationRoom, selectedWorkLabels, subjectWithEvent } from './registrationView';

const event = {
  works: [
    { id: 'work-1-1734567890', label: { pt: 'Trabalho de cura', en: 'Healing work', es: '', it: 'Lavoro di cura' } },
    { id: 'work-2-1734567891', label: { pt: 'Concentração', en: '', es: '', it: '' } },
  ],
};

test('the chosen works are named in the registration\'s language', () => {
  assert.deepEqual(selectedWorkLabels(event, { locale: 'it', selectedWorks: ['work-1-1734567890'] }), ['Lavoro di cura']);
  assert.deepEqual(selectedWorkLabels(event, { locale: 'en', selectedWorks: ['work-1-1734567890'] }), ['Healing work']);
});

test('a work without a name in that language takes the first one it has', () => {
  assert.deepEqual(selectedWorkLabels(event, { locale: 'it', selectedWorks: ['work-2-1734567891'] }), ['Concentração']);
  assert.deepEqual(selectedWorkLabels(event, { selectedWorks: ['work-1-1734567890'] }), ['Trabalho de cura']);
});

test('a work the event no longer lists keeps its id, and nothing chosen is an empty list', () => {
  assert.deepEqual(selectedWorkLabels(event, { locale: 'it', selectedWorks: ['gone', 'work-1-1734567890'] }), ['gone', 'Lavoro di cura']);
  assert.deepEqual(selectedWorkLabels(undefined, { selectedWorks: ['gone'] }), ['gone']);
  assert.deepEqual(selectedWorkLabels(event, {}), []);
});

test('only the three answers to the membership question pass', () => {
  assert.equal(registrationMembership('iceflu-foreign'), 'iceflu-foreign');
  assert.equal(registrationMembership('member'), null);
  assert.equal(registrationMembership(undefined), null);
});

test('the room is named as the event names it now', () => {
  const rooms = { capacityMode: 'rooms', rooms: [{ id: 'Doppia', name: 'Matrimoniale' }, { name: 'Tenda' }] };
  assert.equal(registrationRoom(rooms, { capacityBucket: 'Doppia' }), 'Matrimoniale');
  assert.equal(registrationRoom(rooms, { capacityBucket: 'Tenda' }), 'Tenda');
  assert.equal(registrationRoom(rooms, { capacityBucket: 'Tolta' }), 'Tolta');
});

test('only an event with room types has a room', () => {
  assert.equal(registrationRoom({ capacityMode: 'rooms' }, { capacityBucket: ' Dormitorio ' }), 'Dormitorio');
  assert.equal(registrationRoom({ capacityMode: 'rooms' }, {}), null);
  assert.equal(registrationRoom({ capacityMode: 'total' }, { capacityBucket: 'total' }), null);
  assert.equal(registrationRoom(undefined, { capacityBucket: 'total' }), null);
});

test('the event\'s title comes in every language, empty where it has none', () => {
  assert.deepEqual(eventTitles({ title: { it: 'Lavori in Slovenia', pt: ' Trabalhos na Eslovênia ' } }), { pt: 'Trabalhos na Eslovênia', en: '', es: '', it: 'Lavori in Slovenia' });
  assert.deepEqual(eventTitles(undefined), { pt: '', en: '', es: '', it: '' });
});

test('emails name the event in their language, and read without a name too', () => {
  const slovenia = { title: { it: 'Lavori in Slovenia', pt: '', en: 'Works in Slovenia', es: '' } };
  assert.equal(eventName(slovenia, 'en'), 'Works in Slovenia');
  assert.equal(eventName(slovenia, 'pt'), 'Works in Slovenia');
  assert.equal(eventName(undefined, 'it'), '');
  assert.equal(subjectWithEvent('Iscrizione approvata', 'Lavori in Slovenia'), 'Iscrizione approvata — Lavori in Slovenia');
  assert.equal(subjectWithEvent('Iscrizione approvata', ''), 'Iscrizione approvata');
  assert.equal(`iscrivere all'evento${namedEvent('Lavori in Slovenia')}, e`, "iscrivere all'evento «Lavori in Slovenia», e");
  assert.equal(`iscrivere all'evento${namedEvent('')}, e`, "iscrivere all'evento, e");
});
