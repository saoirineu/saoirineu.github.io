import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildTreasurerRequestMail, planTreasurerRequest, TREASURER_EMAIL } from './treasurerMail';

const stamp = { seconds: 1, nanoseconds: 0 };
// Intl puts a non-breaking space before the euro sign.
const plain = (value: string) => value.replace(/\u00a0/g, ' ');

test('a donation sent to the treasurer sends the request', () => {
  assert.deepEqual(
    planTreasurerRequest({ amount: 100 }, { amount: 100, finalizedAt: stamp, finalizedBy: 'manager' }),
    { send: true, sentBy: 'manager' }
  );
});

test('other saves, and corrections to a donation already sent, send nothing', () => {
  assert.deepEqual(planTreasurerRequest({ amount: 100 }, { amount: 120 }), { send: false });
  assert.deepEqual(planTreasurerRequest(
    { amount: 100, finalizedAt: stamp, finalizedBy: 'manager' },
    { amount: 120, finalizedAt: stamp, finalizedBy: 'manager' }
  ), { send: false });
  // Lifting the lock sends nothing either.
  assert.deepEqual(planTreasurerRequest({ finalizedAt: stamp, finalizedBy: 'manager' }, { amount: 100 }), { send: false });
});

test('no request without a sender, nor for a created or deleted donation', () => {
  assert.deepEqual(planTreasurerRequest({}, { finalizedAt: stamp }), { send: false });
  assert.deepEqual(planTreasurerRequest(undefined, { finalizedAt: stamp, finalizedBy: 'manager' }), { send: false });
  assert.deepEqual(planTreasurerRequest({ finalizedAt: null }, undefined), { send: false });
});

test('a donation sent again after an admin lifted the lock sends a new request', () => {
  assert.equal(planTreasurerRequest({ finalizedAt: null }, { finalizedAt: stamp, finalizedBy: 'manager' }).send, true);
});

const details = {
  portalName: 'Portal Integração ICEFLU',
  portalDescription: 'Portale di integrazione delle chiese del Santo Daime in Europa',
  donationsUrl: 'https://portal.santodaime.it/donations',
  churchName: 'Stella Azzurra',
  sender: { name: 'Maria Rossi', email: 'maria@example.com' }
};

test('the request describes the donation in Italian, with a link to the portal', () => {
  const mail = buildTreasurerRequestMail({
    ...details,
    donation: {
      date: '2026-12-17', amount: 350, reason: 'amazon', referenceYear: 2026,
      recipient: 'ICEFLU Brasil', method: 'bank-transfer', receiptName: 'bonifico.pdf'
    }
  });
  assert.equal(plain(mail.subject), 'Donazione da approvare: Stella Azzurra, 350,00 € — Portal Integração ICEFLU');
  for (const line of [
    'la chiesa Stella Azzurra ha inviato questa donazione a ICEFLU Brasile e chiede la tua approvazione:',
    'Data: 17/dic/2026',
    'Importo: 350,00 €',
    'Motivo: Donazione per i progetti ambientali e sociali in Amazzonia',
    'Anno dei lavori: 2026',
    'Destinatario: ICEFLU Brasil',
    'Modalità: Bonifico bancario',
    'Ricevuta bancaria: bonifico.pdf (consultabile nel portale)',
    'Inviata da: Maria Rossi <maria@example.com>'
  ]) {
    assert.ok(plain(mail.text).split('\n').includes(line), line);
  }
  assert.ok(mail.text.endsWith('https://portal.santodaime.it/donations'));
});

test('a transport refund counts the transfers it settles; what is unknown is left out', () => {
  const mail = buildTreasurerRequestMail({
    ...details,
    sender: { name: '', email: '' },
    donation: { date: '2026-12-10', amount: 42.5, reason: 'transport', transportMovementIds: ['a', 'b'], method: 'in-person' }
  });
  assert.ok(mail.text.includes('Trasferimenti rimborsati: 2'));
  assert.ok(mail.text.includes('Ricevuta firmata dal destinatario: — (consultabile nel portale)'));
  assert.ok(!mail.text.includes('Anno dei lavori'));
  assert.ok(!mail.text.includes('Inviata da'));
});

test('the request goes to ICEFLU Italia\'s administration', () => {
  assert.equal(TREASURER_EMAIL, 'amministrazione.iceflu@santodaime.it');
});
