import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildTransferConfirmationMail, formatMailDate, planTransferConfirmation, transferRecipient } from './transferMail';

const entry = { type: 'entry', itemId: 'batch-new', stockId: 'stock-ch', sourceStockId: 'stock-madrid', transferExitId: 'tx-out', quantity: 10, date: '2026-12-10' };
const exit = { type: 'exit', reimbursement: { churchId: 'church-zurich', amount: 1000 } };
const madrid = { name: 'Madrid', scope: 'european' };
const swiss = { name: 'Svizzera', scope: 'local', churchIds: ['church-zurich', 'church-bern'] };

test('a transfer from a European stock to a local one tells the church charged for the transport', () => {
  assert.deepEqual(planTransferConfirmation({ entry, exit, sourceStock: madrid, destinationStock: swiss }), { send: true, churchId: 'church-zurich' });
});

test('a stock saved without a scope is local, as the portal reads it', () => {
  const { scope: _scope, ...unscoped } = swiss;
  assert.deepEqual(planTransferConfirmation({ entry, exit, sourceStock: madrid, destinationStock: unscoped }), { send: true, churchId: 'church-zurich' });
});

test('without a refund on record, the destination stock\'s only church is told', () => {
  const plan = (churchIds: string[]) => planTransferConfirmation({ entry, exit: { type: 'exit' }, sourceStock: madrid, destinationStock: { ...swiss, churchIds } });
  assert.deepEqual(plan(['church-bern']), { send: true, churchId: 'church-bern' });
  assert.deepEqual(plan(['church-zurich', 'church-bern']), { send: false, reason: 'no-church' });
  assert.deepEqual(plan([]), { send: false, reason: 'no-church' });
});

test('other movements and other transfers send nothing', () => {
  const plan = (overrides: Partial<Parameters<typeof planTransferConfirmation>[0]>) =>
    planTransferConfirmation({ entry, exit, sourceStock: madrid, destinationStock: swiss, ...overrides }).send;
  assert.equal(plan({ entry: { ...entry, transferExitId: undefined } }), false);
  assert.equal(plan({ entry: { ...entry, type: 'exit' } }), false);
  assert.equal(plan({ entry: undefined }), false);
  assert.equal(plan({ sourceStock: { ...madrid, scope: 'local' } }), false);
  assert.equal(plan({ sourceStock: { name: 'Madrid' } }), false);
  assert.equal(plan({ destinationStock: { ...swiss, scope: 'european' } }), false);
  assert.equal(plan({ destinationStock: undefined }), false);
});

test('dates read as in the portal', () => {
  assert.equal(formatMailDate('2026-12-10', 'it'), '10/dic/2026');
  assert.equal(formatMailDate('2026-12-10', 'en'), 'Dec/10/2026');
  assert.equal(formatMailDate('', 'it'), '');
});

test('the email names the date, both stocks, the type, the quantity and the new batch, in four languages', () => {
  const mail = buildTransferConfirmationMail({
    portalName: 'Portal Integração ICEFLU',
    portalDescription: 'Portale di integrazione delle chiese del Santo Daime in Europa',
    sacramentUrl: 'https://portal.santodaime.it/sacrament',
    leaderName: 'Lukas',
    churchName: 'Céu de Zürich',
    date: '2026-12-10',
    sourceStockName: 'Madrid',
    destinationStockName: 'Svizzera',
    batchId: 'batch-new',
    batch: { degree: '5', concentration: '3x1', form: 'liquid', originChurchName: 'Céu do Mapiá', feitioDate: '2025-09-15' },
    quantity: 10,
    unit: 'L',
    refund: { amount: 1000, churchName: 'Céu de Zürich' }
  });
  assert.equal(mail.subject, 'Sacrament transfer: Madrid → Svizzera — Portal Integração ICEFLU');
  for (const line of [
    'Ciao Lukas,',
    'Data: 10/dic/2026',
    'Scorta di partenza: Madrid',
    'Scorta di destinazione: Svizzera',
    'Tipo di Sacramento: 5° grau · 3x1 · liquido (Casa de Feitio Céu do Mapiá, feitio 15/set/2025)',
    'Quantità: 10,00 L',
    'Riferimento del nuovo lotto: batch-new',
    'Olá Lukas,',
    'Quantidade: 10,00 L',
    'Hola Lukas,',
    'Hello Lukas,',
    'Date: Dec/10/2026',
    'Type of Sacrament: 5° grau · 3x1 · liquid (Casa de Feitio Céu do Mapiá, feitio Sep/15/2025)',
    'Quantity: 10.00 L',
    'New batch reference: batch-new',
    'https://portal.santodaime.it/sacrament'
  ]) {
    assert.ok(mail.text.split('\n').includes(line), line);
  }
  assert.match(mail.text, /Rimborso delle spese di trasporto a carico di Céu de Zürich: 1\.?000,00\s€/);
  assert.ok(mail.text.indexOf('Ciao') < mail.text.indexOf('Olá'));
});

test('a gel batch shows its form, and no greeting name or refund when there is none', () => {
  const mail = buildTransferConfirmationMail({
    portalName: 'P', portalDescription: 'D', sacramentUrl: 'u', leaderName: '', churchName: 'C', date: '2026-12-10',
    sourceStockName: 'Madrid', destinationStockName: 'Svizzera', batchId: 'b', batch: { degree: '1', concentration: '2x1', form: 'gel' },
    quantity: 0.5, unit: 'kg'
  });
  assert.ok(mail.text.split('\n').includes('Ciao,'));
  assert.ok(mail.text.split('\n').includes('Tipo di Sacramento: 1° grau · gel'));
  assert.ok(mail.text.split('\n').includes('Quantità: 0,50 kg'));
  assert.doesNotMatch(mail.text, /Rimborso/);
});

test('the confirmation goes to the leader, or else to the church\'s own address', () => {
  assert.deepEqual(transferRecipient({ leaderEmail: ' lider@example.org ', churchEmail: 'igreja@example.org' }), { email: 'lider@example.org', to: 'leader' });
  assert.deepEqual(transferRecipient({ leaderEmail: '  ', churchEmail: 'igreja@example.org' }), { email: 'igreja@example.org', to: 'church' });
  assert.equal(transferRecipient({ name: 'Assisi' }), null);
  assert.equal(transferRecipient(undefined), null);
});
