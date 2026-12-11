import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DELIVERY_FOOTER, withDeliveryFooter } from './mailFooter';
import { PartialDeliveryError, remainingRecipients, routeGroups } from './mailRouting';

test('santodaime.it mailboxes go to the relay first, everyone else to Mailjet first', () => {
  assert.deepEqual(routeGroups(['info@santodaime.it', 'someone@gmail.com', 'stellazzurra@santodaime.it', 'x@junto.space']), [
    { recipients: ['someone@gmail.com', 'x@junto.space'], order: ['mailjet', 'relay'] },
    { recipients: ['info@santodaime.it', 'stellazzurra@santodaime.it'], order: ['relay', 'mailjet'] },
  ]);
});

test('a single group when every recipient is on the same side', () => {
  assert.deepEqual(routeGroups(['a@gmail.com']), [{ recipients: ['a@gmail.com'], order: ['mailjet', 'relay'] }]);
  assert.deepEqual(routeGroups(['Info@SantoDaime.IT']), [{ recipients: ['Info@SantoDaime.IT'], order: ['relay', 'mailjet'] }]);
});

test('only the exact domain counts as local, not look-alikes or subdomains', () => {
  const groups = routeGroups(['a@notsantodaime.it', 'b@mail.santodaime.it', 'c@santodaime.it.evil.com']);
  assert.deepEqual(groups, [{ recipients: ['a@notsantodaime.it', 'b@mail.santodaime.it', 'c@santodaime.it.evil.com'], order: ['mailjet', 'relay'] }]);
});

test('trims, drops blanks and sends each address once', () => {
  assert.deepEqual(routeGroups([' a@gmail.com ', 'A@gmail.com', '', '  ', 'info@santodaime.it', 'INFO@santodaime.it']), [
    { recipients: ['a@gmail.com'], order: ['mailjet', 'relay'] },
    { recipients: ['info@santodaime.it'], order: ['relay', 'mailjet'] },
  ]);
  assert.deepEqual(routeGroups([]), []);
});

test('the recipients left after a partial delivery keep their order', () => {
  const to = ['info@santodaime.it', 'a@gmail.com', 'Stellazzurra@santodaime.it'];
  assert.deepEqual(remainingRecipients(to, [{ to: 'a@gmail.com', via: 'mailjet' }]), ['info@santodaime.it', 'Stellazzurra@santodaime.it']);
  assert.deepEqual(remainingRecipients(to, [{ to: 'stellazzurra@santodaime.it ', via: 'relay' }]), ['info@santodaime.it', 'a@gmail.com']);
});

test('a partial delivery says how many got it, not who', () => {
  const error = new PartialDeliveryError([{ to: 'a@gmail.com', via: 'mailjet' }], 'relay: HTTP 403; mailjet: timeout');
  assert.equal(error.message, 'delivered to 1 recipient(s); the others failed: relay: HTTP 403; mailjet: timeout');
  assert.ok(!error.message.includes('a@gmail.com'));
});

test('the footer follows the body once, after a blank line', () => {
  const withFooter = withDeliveryFooter('Ciao\nlink\n\n');
  assert.equal(withFooter, `Ciao\nlink\n\n${DELIVERY_FOOTER}\n`);
  assert.equal(withDeliveryFooter(withFooter), withFooter);
  for (const phrase of ['«Non è spam»', '«Não é spam»', '«No es spam»', '"Not spam"']) {
    assert.ok(DELIVERY_FOOTER.includes(phrase), phrase);
  }
});
