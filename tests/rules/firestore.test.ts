/**
 * Firestore security rules — regression suite.
 *
 * Test names are tagged with the finding ids from docs/security/README.md.
 * Tests tagged [C*]/[H*]/[M*] encode the DESIRED end state, so they FAIL against
 * the unpatched rules on purpose — they are the acceptance criteria for each fix.
 * Tests tagged [guard] already pass and must keep passing.
 */
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  ADMIN,
  ALICE,
  BOB,
  BOOTSTRAP_EMAIL,
  CUSTODIAN,
  EVENTADMIN,
  EVENT_ID,
  FREE_PLACES,
  IMPORTED_MEMBER,
  MANAGER,
  NEWBIE,
  REGISTRATION_ID,
  SUPERADMIN,
  USERADMIN,
  createTestEnvironment,
  donationFixture,
  registrationFixture,
  unverified,
  verified,
  workFixture
} from './helpers';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await createTestEnvironment();
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();

    const profile = (email: string, extra: Record<string, unknown> = {}) => ({
      email,
      fullName: 'Fixture Person',
      fiscalCode: 'RSSMRA85M01H501Q',
      birthDate: '1985-08-01',
      address: 'Via Roma 1',
      postalCode: '00100',
      phone: '+39 000 0000000',
      isInitiated: true,
      initiationChurchName: 'Céu do Mar',
      approvalStatus: 'approved',
      ...extra
    });

    // Alice already carries the fields, so guards written with changedKeys() do catch her.
    await setDoc(doc(db, 'users', ALICE.uid), profile(ALICE.email, { systemRole: 'user', approvalStatus: 'pending' }));
    // A fresh signup carries none of them — this is the state the guards miss.
    await setDoc(doc(db, 'users', NEWBIE.uid), { email: NEWBIE.email });
    await setDoc(doc(db, 'users', BOB.uid), profile(BOB.email));
    await setDoc(doc(db, 'users', USERADMIN.uid), profile(USERADMIN.email, { systemRoles: ['useradmin'] }));
    await setDoc(doc(db, 'users', EVENTADMIN.uid), profile(EVENTADMIN.email, { systemRoles: ['eventadmin'] }));
    await setDoc(doc(db, 'users', ADMIN.uid), profile(ADMIN.email, { systemRoles: ['admin'] }));
    await setDoc(doc(db, 'users', SUPERADMIN.uid), profile(SUPERADMIN.email, { systemRoles: ['superadmin'] }));

    // Imported from the association spreadsheet; nobody has signed up as them.
    await setDoc(doc(db, 'members', IMPORTED_MEMBER.id), {
      email: IMPORTED_MEMBER.email,
      fullName: 'Victim Example',
      fiscalCode: 'VCTMXM80A01H501Z',
      address: 'Via Privata 9'
    });
    await setDoc(doc(db, 'members', 'member-alice'), { email: ALICE.email, fullName: 'Alice Example' });

    await setDoc(doc(db, 'churches', 'church-1'), { name: 'Stella Azzurra' });
    await setDoc(doc(db, 'beverageBatches', 'batch-1'), { name: 'Feitio 2026', litres: 40 });
    await setDoc(doc(db, 'pessoas', 'pessoa-1'), { name: 'Fixture' });

    await setDoc(doc(db, 'events', EVENT_ID), { status: 'published', totalSlots: 100, slug: EVENT_ID });
    await setDoc(doc(db, 'events', EVENT_ID, 'registrations', REGISTRATION_ID), {
      ...registrationFixture(),
      submittedAt: new Date()
    });
    await setDoc(doc(db, 'events', EVENT_ID, 'capacity', 'total'), {
      capacity: 100,
      reserved: 10,
      available: 90,
      updatedAt: new Date()
    });

    await setDoc(doc(db, 'settings', 'notifications'), { extraEmails: [] });

    // Work records: MANAGER acts for church-1, whose stock is stock-1.
    await setDoc(doc(db, 'users', CUSTODIAN.uid), profile(CUSTODIAN.email, { systemRoles: ['custodian'] }));
    await setDoc(doc(db, 'users', MANAGER.uid), profile(MANAGER.email));
    await setDoc(doc(db, 'churchManagers', MANAGER.uid), { churchIds: ['church-1'], churchNames: ['Stella Azzurra'] });
    await setDoc(doc(db, 'sacramentStocks', 'stock-1'), { name: 'Stella Azzurra', churchIds: ['church-1'] });
    await setDoc(doc(db, 'sacramentStocks', 'stock-2'), { name: 'Barcelona', churchIds: ['church-2'] });
    // A shared depot serving both churches.
    await setDoc(doc(db, 'sacramentStocks', 'stock-shared'), { name: 'Italia', churchIds: ['church-2', 'church-1'] });
    await setDoc(doc(db, 'sacramentItems', 'item-shared'), { stockId: 'stock-shared', degree: '2', form: 'liquid' });
    await setDoc(doc(db, 'sacramentItems', 'item-1'), { stockId: 'stock-1', degree: '2', form: 'liquid' });
    await setDoc(doc(db, 'sacramentItems', 'item-gel'), { stockId: 'stock-1', degree: '1', form: 'gel' });
    await setDoc(doc(db, 'sacramentItems', 'item-2'), { stockId: 'stock-2', degree: '3', form: 'liquid' });
    const stamped = { createdBy: MANAGER.uid, createdAt: new Date(), updatedBy: MANAGER.uid, updatedAt: new Date() };
    await setDoc(doc(db, 'trabalhos', 'work-pre'), { ...workFixture(), ...stamped });
    await setDoc(doc(db, 'trabalhos', 'work-reviewed'), {
      ...workFixture({ reviewStatus: 'reviewed', reviewedBy: ADMIN.uid, reviewedAt: new Date() }),
      ...stamped
    });
    await setDoc(doc(db, 'icefluDonations', 'don-pre'), { ...donationFixture('don-pre'), ...stamped });
    await setDoc(doc(db, 'icefluDonations', 'don-reviewed'), {
      ...donationFixture('don-reviewed', { reviewStatus: 'reviewed', reviewedBy: ADMIN.uid, reviewedAt: new Date() }),
      ...stamped
    });
    await setDoc(doc(db, 'icefluDonations', 'don-other-church'), {
      ...donationFixture('don-other-church', {
        churchId: 'church-2',
        receiptPath: 'churches/church-2/donations/don-other-church/receipt-1.pdf'
      }),
      ...stamped,
      createdBy: ADMIN.uid
    });
    await setDoc(doc(db, 'trabalhos', 'work-other-church'), {
      ...workFixture({ churchId: 'church-2', churchName: 'Barcelona', sacrament: { stockId: 'stock-2', itemId: 'item-2', quantity: 1, unit: 'L' } }),
      ...stamped,
      createdBy: ADMIN.uid
    });
  });
});

const anon = () => testEnv.unauthenticatedContext().firestore();
const as = (who: { uid: string; email: string }) =>
  testEnv.authenticatedContext(who.uid, verified(who.email)).firestore();

// ---------------------------------------------------------------------------

describe('C1 — users must not be world-readable', () => {
  it('[C1] an unauthenticated reader cannot get a user profile', async () => {
    await assertFails(getDoc(doc(anon(), 'users', ALICE.uid)));
  });

  it('[C1] an unauthenticated reader cannot list the users collection', async () => {
    await assertFails(getDocs(collection(anon(), 'users')));
  });

  it('[C1] a signed-in member cannot read another member profile', async () => {
    await assertFails(getDoc(doc(as(ALICE), 'users', BOB.uid)));
  });

  it('[C1] a signed-in member cannot list the users collection', async () => {
    await assertFails(getDocs(collection(as(ALICE), 'users')));
  });

  it('[guard] a member can still read their own profile', async () => {
    await assertSucceeds(getDoc(doc(as(ALICE), 'users', ALICE.uid)));
  });

  it('[guard] a useradmin can still list users for the review queue', async () => {
    await assertSucceeds(getDocs(collection(as(USERADMIN), 'users')));
  });

  it('[guard] an admin can still read an arbitrary profile', async () => {
    await assertSucceeds(getDoc(doc(as(ADMIN), 'users', ALICE.uid)));
  });
});

describe('H1 — an unverified address must not unlock anything', () => {
  const unverifiedAs = (uid: string, email: string) =>
    testEnv.authenticatedContext(uid, unverified(email)).firestore();

  it('[H1] an unverified signup on a stranger\'s address cannot read their member record', async () => {
    const attacker = unverifiedAs('attacker', IMPORTED_MEMBER.email);
    await assertFails(getDoc(doc(attacker, 'members', IMPORTED_MEMBER.id)));
  });

  it('[H1] an unverified signup cannot query members by that address', async () => {
    const attacker = unverifiedAs('attacker', IMPORTED_MEMBER.email);
    await assertFails(
      getDocs(query(collection(attacker, 'members'), where('email', '==', IMPORTED_MEMBER.email)))
    );
  });

  it('[guard] a member can empty fields of their own profile', async () => {
    await assertSucceeds(setDoc(doc(as(ALICE), 'users', ALICE.uid), {
      phone: '', address: '', observations: '', fullName: deleteField(), updatedAt: new Date()
    }, { merge: true }));
  });

  it('[H1] an unverified account cannot write its own profile', async () => {
    const attacker = unverifiedAs(ALICE.uid, ALICE.email);
    await assertFails(updateDoc(doc(attacker, 'users', ALICE.uid), { city: 'Roma' }));
  });

  it('[guard] a verified member can still read their own member record', async () => {
    await assertSucceeds(getDoc(doc(as(ALICE), 'members', 'member-alice')));
  });

  it('[guard] a verified member cannot read someone else\'s member record', async () => {
    await assertFails(getDoc(doc(as(ALICE), 'members', IMPORTED_MEMBER.id)));
  });

  it('[guard] members stay unreadable to anonymous callers', async () => {
    await assertFails(getDoc(doc(anon(), 'members', IMPORTED_MEMBER.id)));
  });
});

describe('H3 — no hardcoded email backdoor', () => {
  it('[H3] presenting the bootstrap email without a stored role grants no admin read', async () => {
    const impostor = testEnv.authenticatedContext('impostor', verified(BOOTSTRAP_EMAIL)).firestore();
    await assertFails(getDoc(doc(impostor, 'members', IMPORTED_MEMBER.id)));
  });

  it('[H3] presenting the bootstrap email grants no admin write', async () => {
    const impostor = testEnv.authenticatedContext('impostor', verified(BOOTSTRAP_EMAIL)).firestore();
    await assertFails(setDoc(doc(impostor, 'members', 'planted'), { email: 'x@example.com' }));
  });

  it('[guard] a stored superadmin role still grants admin access', async () => {
    await assertSucceeds(getDoc(doc(as(SUPERADMIN), 'members', IMPORTED_MEMBER.id)));
  });
});

describe('M1 — reference collections must not be writable by any signed-in account', () => {
  it('[M1] a plain member cannot delete a church', async () => {
    await assertFails(deleteDoc(doc(as(ALICE), 'churches', 'church-1')));
  });

  it('[M1] a plain member cannot overwrite a church', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'churches', 'church-1'), { name: 'defaced' }));
  });

  it('[M1] a plain member cannot delete a sacrament beverage batch', async () => {
    await assertFails(deleteDoc(doc(as(ALICE), 'beverageBatches', 'batch-1')));
  });

  it('[M1] a plain member cannot write a sacrament beverage batch', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'beverageBatches', 'batch-2'), { name: 'forged' }));
  });

  it('[M1] pessoas is not world-readable', async () => {
    await assertFails(getDoc(doc(anon(), 'pessoas', 'pessoa-1')));
  });

  it('[M1] a plain member cannot write pessoas', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'pessoas', 'pessoa-2'), { name: 'forged' }));
  });

  it('[guard] a member can still add a church missing from the registry', async () => {
    await assertSucceeds(
      setDoc(doc(as(ALICE), 'churches', 'church-new'), { name: 'Céu do Norte' })
    );
  });

  it('[guard] an admin can still maintain the church registry', async () => {
    await assertSucceeds(setDoc(doc(as(ADMIN), 'churches', 'church-1'), { name: 'Stella Azzurra' }));
  });
});

describe('M2 — event capacity counters are not client-writable', () => {
  // Counters are maintained by the onRegistrationCapacityChange Cloud Function,
  // which recounts them from the registrations; the client only reads them.
  it('[M2] a plain member cannot reserve the whole event (registration DoS)', async () => {
    await assertFails(
      setDoc(doc(as(ALICE), 'events', EVENT_ID, 'capacity', 'total'), {
        capacity: 100,
        reserved: 100,
        available: 0,
        updatedAt: serverTimestamp()
      })
    );
  });

  it('[M2] a plain member cannot zero the reservation count (overbooking)', async () => {
    await assertFails(
      setDoc(doc(as(ALICE), 'events', EVENT_ID, 'capacity', 'total'), {
        capacity: 100,
        reserved: 0,
        available: 100,
        updatedAt: serverTimestamp()
      })
    );
  });

  it('[guard] an eventadmin can still adjust capacity', async () => {
    await assertSucceeds(
      setDoc(doc(as(EVENTADMIN), 'events', EVENT_ID, 'capacity', 'total'), {
        capacity: 100,
        reserved: 11,
        available: 89,
        updatedAt: serverTimestamp()
      })
    );
  });
});

// ---------------------------------------------------------------------------
// Behaviour that is already correct. These are the tests that must not regress
// while the fixes above are being applied.
// ---------------------------------------------------------------------------

describe('C3 — field-addition bypass of the role and approval guards', () => {
  // firestore.rules guards these with diff().changedKeys(), which by definition
  // reports only keys present in BOTH the old and the new document. A key that is
  // merely ADDED lands in addedKeys() instead, so every guard below is bypassed
  // whenever the field is simply absent — the default state of a fresh signup.
  //
  // The fix is affectedKeys(), which hasValidEventRegistrationOwnerUpdate() a few
  // lines up in the same rules file already uses correctly.

  const newbie = () => testEnv.authenticatedContext(NEWBIE.uid, verified(NEWBIE.email)).firestore();

  it('[C3] a fresh signup cannot add systemRole to their own profile', async () => {
    await assertFails(updateDoc(doc(newbie(), 'users', NEWBIE.uid), { systemRole: 'superadmin' }));
  });

  it('[C3] a fresh signup cannot add systemRoles to their own profile', async () => {
    await assertFails(updateDoc(doc(newbie(), 'users', NEWBIE.uid), { systemRoles: ['superadmin'] }));
  });

  it('[C3] a fresh signup cannot self-approve by adding approvalStatus', async () => {
    await assertFails(updateDoc(doc(newbie(), 'users', NEWBIE.uid), { approvalStatus: 'approved' }));
  });

  it('[C3] a fresh signup cannot add the approval audit fields', async () => {
    await assertFails(
      updateDoc(doc(newbie(), 'users', NEWBIE.uid), {
        approvalApprovedAt: serverTimestamp(),
        approvalApprovedBy: USERADMIN.uid
      })
    );
  });

  it('[C3] a useradmin cannot add systemRoles to another account', async () => {
    await assertFails(updateDoc(doc(as(USERADMIN), 'users', NEWBIE.uid), { systemRoles: ['superadmin'] }));
  });

  it('[C3] a useradmin cannot inject an absent field under cover of approval', async () => {
    await assertFails(
      updateDoc(doc(as(USERADMIN), 'users', NEWBIE.uid), {
        approvalStatus: 'approved',
        fiscalCode: 'INJECTED00000000',
        updatedAt: serverTimestamp()
      })
    );
  });

  it('[C3] end-to-end: self-escalation must not unlock the members registry', async () => {
    const db = newbie();
    await assertFails(getDoc(doc(db, 'members', IMPORTED_MEMBER.id)));
    // If this write is permitted, the reader below inherits full superadmin.
    await assertFails(updateDoc(doc(db, 'users', NEWBIE.uid), { systemRoles: ['superadmin'] }));
    const after = testEnv.authenticatedContext(NEWBIE.uid, verified(NEWBIE.email)).firestore();
    await assertFails(getDoc(doc(after, 'members', IMPORTED_MEMBER.id)));
    await assertFails(getDoc(doc(after, 'settings', 'notifications')));
  });

  it('[guard] changing an EXISTING systemRole is already blocked', async () => {
    await assertFails(updateDoc(doc(as(ALICE), 'users', ALICE.uid), { systemRole: 'superadmin' }));
  });

  it('[guard] changing an EXISTING approvalStatus to approved is already blocked', async () => {
    await assertFails(updateDoc(doc(as(ALICE), 'users', ALICE.uid), { approvalStatus: 'approved' }));
  });
});

describe('guard — user document write scope', () => {
  it('[guard] a member can still submit themselves for review', async () => {
    await assertSucceeds(updateDoc(doc(as(ALICE), 'users', ALICE.uid), { approvalStatus: 'pending' }));
  });

  it('[guard] a useradmin can approve, but only the approval fields', async () => {
    await assertSucceeds(
      updateDoc(doc(as(USERADMIN), 'users', ALICE.uid), {
        approvalStatus: 'approved',
        approvalApprovedAt: serverTimestamp(),
        approvalApprovedBy: USERADMIN.uid,
        updatedAt: serverTimestamp()
      })
    );
  });

  it('[guard] a useradmin cannot rewrite personal data that is already present', async () => {
    await assertFails(
      updateDoc(doc(as(USERADMIN), 'users', ALICE.uid), {
        approvalStatus: 'approved',
        fiscalCode: 'TAMPERED0000000X',
        updatedAt: serverTimestamp()
      })
    );
  });

  it('[guard] a member cannot write, change or remove the admin\'s note on their own profile', async () => {
    const own = doc(as(ALICE), 'users', ALICE.uid);
    await assertFails(updateDoc(own, { adminNote: 'Checked by phone' }));
    await testEnv.withSecurityRulesDisabled(async context => {
      await updateDoc(doc(context.firestore(), 'users', ALICE.uid), { adminNote: 'Send a clearer photo', approvalStatus: 'needs-info' });
    });
    await assertFails(updateDoc(own, { adminNote: 'Checked by phone' }));
    await assertFails(updateDoc(own, { adminNote: deleteField() }));
    // With the note in place, the rest of the profile is still theirs to correct and submit.
    await assertSucceeds(updateDoc(own, { phone: '+39 000 1111111', approvalStatus: 'pending' }));

    const signup = { uid: 'signup', email: 'signup@example.com' };
    const created = doc(testEnv.authenticatedContext(signup.uid, verified(signup.email)).firestore(), 'users', signup.uid);
    await assertFails(setDoc(created, { ...signup, adminNote: 'Checked by phone' }));
    await assertSucceeds(setDoc(created, signup));
  });

  it('[guard] a useradmin can write the admin\'s note, but nothing else along with it', async () => {
    const profile = doc(as(USERADMIN), 'users', ALICE.uid);
    await assertSucceeds(updateDoc(profile, { adminNote: 'Send a clearer photo', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(profile, { adminNote: 'Send a clearer photo, please', phone: '+39 000 1111111' }));
  });

  it('[guard] nobody can delete a user document from the client', async () => {
    await assertFails(deleteDoc(doc(as(SUPERADMIN), 'users', BOB.uid)));
  });
});

describe('guard — who can open an event', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      const events = collection(context.firestore(), 'events');
      await Promise.all(['draft', 'closed', 'archived'].map(status => setDoc(doc(events, status), { status, slug: status })));
    });
  });

  it('[guard] members open and list the published events and the closed ones', async () => {
    const events = collection(as(ALICE), 'events');
    await assertSucceeds(getDoc(doc(events, EVENT_ID)));
    await assertSucceeds(getDoc(doc(events, 'closed')));
    await assertSucceeds(getDocs(query(events, where('status', '==', 'published'))));
    await assertSucceeds(getDocs(query(events, where('status', '==', 'closed'))));
  });

  it('[guard] drafts and archived events are for event admins', async () => {
    const events = collection(as(ALICE), 'events');
    await assertFails(getDoc(doc(events, 'draft')));
    await assertFails(getDoc(doc(events, 'archived')));
    await assertFails(getDocs(query(events, where('status', '==', 'draft'))));
    await assertFails(getDocs(events));
    await assertSucceeds(getDocs(collection(as(EVENTADMIN), 'events')));
  });

  it('[guard] without an account, only the published events can be read', async () => {
    const events = collection(anon(), 'events');
    await assertSucceeds(getDoc(doc(events, EVENT_ID)));
    await assertFails(getDoc(doc(events, 'closed')));
    await assertFails(getDocs(query(events, where('status', '==', 'closed'))));
  });

  it('[guard] only event admins change an event', async () => {
    await assertFails(updateDoc(doc(as(ALICE), 'events', 'closed'), { status: 'published' }));
    await assertSucceeds(updateDoc(doc(as(EVENTADMIN), 'events', EVENT_ID), { status: 'closed' }));
  });

  it('[guard] whoever registered still reads their registration once the event is closed, and nobody else does', async () => {
    await testEnv.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), 'events', EVENT_ID), { status: 'closed' }));
    const mine = (who: typeof ALICE) =>
      getDocs(query(collection(as(who), 'events', EVENT_ID, 'registrations'), where('userId', '==', who.uid)));
    expect((await assertSucceeds(mine(ALICE))).size).toBe(1);
    expect((await assertSucceeds(mine(BOB))).size).toBe(0);
    await assertFails(getDoc(doc(as(BOB), 'events', EVENT_ID, 'registrations', REGISTRATION_ID)));
  });
});

describe('guard — event registrations stay owner-scoped', () => {
  it('[guard] the owner can read their registration', async () => {
    await assertSucceeds(
      getDoc(doc(as(ALICE), 'events', EVENT_ID, 'registrations', REGISTRATION_ID))
    );
  });

  it('[guard] another member cannot read it', async () => {
    await assertFails(getDoc(doc(as(BOB), 'events', EVENT_ID, 'registrations', REGISTRATION_ID)));
  });

  it('[guard] an anonymous caller cannot read it', async () => {
    await assertFails(getDoc(doc(anon(), 'events', EVENT_ID, 'registrations', REGISTRATION_ID)));
  });

  it('[guard] an eventadmin can read it', async () => {
    await assertSucceeds(
      getDoc(doc(as(EVENTADMIN), 'events', EVENT_ID, 'registrations', REGISTRATION_ID))
    );
  });

  it('[guard] a member cannot file a registration in someone else\'s name', async () => {
    await assertFails(
      setDoc(doc(as(BOB), 'events', EVENT_ID, 'registrations', 'reg-forged'), {
        ...registrationFixture({ userId: ALICE.uid }),
        submittedAt: serverTimestamp()
      })
    );
  });

  it('[guard] a member cannot self-approve their registration', async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), 'events', EVENT_ID, 'registrations', REGISTRATION_ID), {
        status: 'approved'
      })
    );
  });

  it('[guard] a member cannot forge the reference-church decision', async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), 'events', EVENT_ID, 'registrations', REGISTRATION_ID), {
        leaderApproval: 'approved'
      })
    );
  });

  it('[guard] a member cannot forge the payment decision', async () => {
    await assertFails(
      updateDoc(doc(as(ALICE), 'events', EVENT_ID, 'registrations', REGISTRATION_ID), {
        paymentApproval: 'approved'
      })
    );
  });

  it('[guard] the owner can still correct their own pending registration', async () => {
    await assertSucceeds(
      updateDoc(doc(as(ALICE), 'events', EVENT_ID, 'registrations', REGISTRATION_ID), {
        ...registrationFixture({ church: 'Céu do Mar' })
      })
    );
  });
  // Room types and contributions by membership (requester's note, 2026-12-14).
  it('[guard] a registration may answer the membership question, with one of its three answers only', async () => {
    const file = (overrides: Record<string, unknown>) =>
      setDoc(doc(as(ALICE), 'events', EVENT_ID, 'registrations', 'reg-new'), { ...registrationFixture(overrides), submittedAt: serverTimestamp() });
    await assertFails(file({ membership: 'iceflu-brazil' }));
    await assertFails(file({ membership: true }));
    await assertSucceeds(file({ membership: 'iceflu-foreign' }));
  });

  it('[guard] the contribution may carry meals, as a non-negative amount', async () => {
    const file = (contribution: Record<string, unknown>) =>
      setDoc(doc(as(ALICE), 'events', EVENT_ID, 'registrations', 'reg-new'), { ...registrationFixture({ contribution }), submittedAt: serverTimestamp() });
    const base = { nights: 3, lodging: 75, spiritualWorks: 50, extras: 0, total: 215 };
    await assertFails(file({ ...base, meals: -1 }));
    await assertFails(file({ ...base, meals: 'ninety' }));
    await assertFails(file({ ...base, breakfast: 10 }));
    await assertSucceeds(file({ ...base, meals: 90 }));
  });

  it('[guard] the owner can move to another room type, or answer the membership question, while pending', async () => {
    const ref = doc(as(ALICE), 'events', EVENT_ID, 'registrations', REGISTRATION_ID);
    await assertSucceeds(updateDoc(ref, { capacityBucket: 'Camerata', membership: 'iceflu-italia' }));
    await assertSucceeds(updateDoc(ref, { capacityBucket: deleteField() }));
    await assertFails(updateDoc(ref, { membership: 'member' }));
  });

  // A registration with every optional field filled is the costliest to validate. The owner's
  // update re-checks the whole payload, and failed with "maximum of 1000 expressions" (every
  // edit refused) until the rules bound request.resource.data once, read the user's roles once
  // in isEventAdmin() and checked the owner before the role (2026-12-20).
  const fullRegistration = (overrides: Record<string, unknown> = {}) => registrationFixture({
    checkIn: '2027-02-12',
    checkOut: '2027-02-14',
    selectedWorks: ['w-cura', 'w-off'],
    capacityBucket: 'Dormitorio',
    membership: 'iceflu-foreign',
    identityDocumentName: 'passaporto.pdf',
    identityDocumentPath: `events/${EVENT_ID}/registrations/reg-full/identityDocument-passaporto.pdf`,
    paymentProofName: 'bonifico.pdf',
    paymentProofPath: `events/${EVENT_ID}/registrations/reg-full/paymentProof-bonifico.pdf`,
    consentDocumentName: 'consenso.pdf',
    consentDocumentPath: `events/${EVENT_ID}/registrations/reg-full/consentDocument-consenso.pdf`,
    phone: '+39 333 1234567',
    phoneCountryCode: '+39',
    email: 'alice@example.com',
    contribution: { nights: 2, lodging: 30, meals: 40, spiritualWorks: 100, extras: 10, total: 180 },
    ...overrides
  });

  it('[guard] a fully filled registration stays within the rules budget, filed and corrected by its owner', async () => {
    const ref = doc(as(ALICE), 'events', EVENT_ID, 'registrations', 'reg-full');
    await assertSucceeds(setDoc(ref, { ...fullRegistration(), submittedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, {
      capacityBucket: 'Doppia',
      needsExtraLinen: false,
      membership: 'iceflu-italia',
      contribution: { nights: 2, lodging: 80, meals: 0, spiritualWorks: 80, extras: 0, total: 160 }
    }));
  });

  it('[guard] registrations are sent and corrected only while the event is published', async () => {
    const setEvent = (status: string) =>
      testEnv.withSecurityRulesDisabled(context => updateDoc(doc(context.firestore(), 'events', EVENT_ID), { status }));
    const registrations = (who: typeof ALICE, eventId = EVENT_ID) => collection(as(who), 'events', eventId, 'registrations');
    const send = (eventId = EVENT_ID) =>
      setDoc(doc(registrations(BOB, eventId), 'reg-bob'), { ...registrationFixture({ userId: BOB.uid, eventId }), submittedAt: serverTimestamp() });
    const correct = () => updateDoc(doc(registrations(ALICE), REGISTRATION_ID), { church: 'Céu do Mar' });

    for (const status of ['draft', 'closed', 'archived']) {
      await setEvent(status);
      await assertFails(send());
      await assertFails(correct());
    }
    await assertFails(send('no-such-event'));
    // Approvals and refusals go on after the event is closed.
    await assertSucceeds(updateDoc(doc(registrations(EVENTADMIN), REGISTRATION_ID), { status: 'under-review' }));
    await assertSucceeds(updateDoc(doc(registrations(EVENTADMIN), REGISTRATION_ID), { status: 'pending' }));

    await setEvent('published');
    await assertSucceeds(send());
    await assertSucceeds(correct());
  });

  it('[guard] an eventadmin can still change the status of a fully filled registration', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'events', EVENT_ID, 'registrations', 'reg-full'), { ...fullRegistration(), submittedAt: new Date() });
    });
    await assertSucceeds(updateDoc(doc(as(EVENTADMIN), 'events', EVENT_ID, 'registrations', 'reg-full'), { status: 'under-review' }));
    await assertFails(updateDoc(doc(as(BOB), 'events', EVENT_ID, 'registrations', 'reg-full'), { status: 'under-review' }));
  });
});

describe('guard — consents and settings', () => {
  it('[guard] a member cannot read another member\'s consent ledger', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'users', ALICE.uid, 'consents', 'c1'), {
        status: 'pending',
        documentName: 'consent.pdf',
        documentPath: `users/${ALICE.uid}/consentDocument-1.pdf`,
        uploadedAt: new Date()
      });
    });
    await assertFails(getDoc(doc(as(BOB), 'users', ALICE.uid, 'consents', 'c1')));
  });

  it('[guard] a member cannot self-approve their own consent', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'users', ALICE.uid, 'consents', 'c1'), {
        status: 'pending',
        documentName: 'consent.pdf',
        documentPath: `users/${ALICE.uid}/consentDocument-1.pdf`,
        uploadedAt: new Date()
      });
    });
    await assertFails(
      updateDoc(doc(as(ALICE), 'users', ALICE.uid, 'consents', 'c1'), { status: 'approved' })
    );
  });

  it('[guard] a plain member cannot read notification settings', async () => {
    await assertFails(getDoc(doc(as(ALICE), 'settings', 'notifications')));
  });

  it('[guard] settings stay unreadable to anonymous callers', async () => {
    await assertFails(getDoc(doc(anon(), 'settings', 'notifications')));
  });

  it('[guard] a member cannot forge an approved snapshot', async () => {
    await assertFails(
      setDoc(doc(as(ALICE), 'users', ALICE.uid, 'approvedSnapshots', 'snap-1'), { fullName: 'Alice' })
    );
  });
});

describe('guard — work records are church-scoped', () => {
  const created = (who: { uid: string }) => ({
    createdBy: who.uid,
    createdAt: serverTimestamp(),
    updatedBy: who.uid,
    updatedAt: serverTimestamp()
  });
  const edited = (who: { uid: string }) => ({ updatedBy: who.uid, updatedAt: serverTimestamp() });

  it('[guard] a manager can record a pre-approved work for their church', async () => {
    await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), { ...workFixture(), ...created(MANAGER) }));
  });

  it('[guard] a gel batch is recorded in kg, never litres', async () => {
    const gel = { stockId: 'stock-1', itemId: 'item-gel', quantity: 0.2 };
    await assertFails(
      setDoc(doc(as(MANAGER), 'trabalhos', 'new'), { ...workFixture({ sacrament: { ...gel, unit: 'L' } }), ...created(MANAGER) })
    );
    await assertSucceeds(
      setDoc(doc(as(MANAGER), 'trabalhos', 'new'), { ...workFixture({ sacrament: { ...gel, unit: 'kg' } }), ...created(MANAGER) })
    );
  });

  it('[guard] a plain member cannot record a work', async () => {
    await assertFails(setDoc(doc(as(BOB), 'trabalhos', 'new'), { ...workFixture(), ...created(BOB) }));
  });

  it('[guard] a manager cannot record a work for a church they do not manage', async () => {
    await assertFails(
      setDoc(doc(as(MANAGER), 'trabalhos', 'new'), {
        ...workFixture({ churchId: 'church-2', sacrament: { stockId: 'stock-2', itemId: 'item-2', quantity: 1, unit: 'L' } }),
        ...created(MANAGER)
      })
    );
  });

  it('[guard] a stock linked to several churches serves each of them', async () => {
    await assertSucceeds(
      setDoc(doc(as(MANAGER), 'trabalhos', 'new'), {
        ...workFixture({ sacrament: { stockId: 'stock-shared', itemId: 'item-shared', quantity: 0.5, unit: 'L' } }),
        ...created(MANAGER)
      })
    );
  });

  it('[guard] a manager cannot book Daime from another church\'s stock', async () => {
    await assertFails(
      setDoc(doc(as(MANAGER), 'trabalhos', 'new'), {
        ...workFixture({ sacrament: { stockId: 'stock-2', itemId: 'item-2', quantity: 1, unit: 'L' } }),
        ...created(MANAGER)
      })
    );
  });

  it('[guard] a manager cannot pair a batch with a stock it does not belong to', async () => {
    await assertFails(
      setDoc(doc(as(MANAGER), 'trabalhos', 'new'), {
        ...workFixture({ sacrament: { stockId: 'stock-1', itemId: 'item-2', quantity: 1, unit: 'L' } }),
        ...created(MANAGER)
      })
    );
  });

  it('[guard] a manager cannot file a record as already reviewed', async () => {
    await assertFails(
      setDoc(doc(as(MANAGER), 'trabalhos', 'new'), {
        ...workFixture({ reviewStatus: 'reviewed', reviewedBy: MANAGER.uid, reviewedAt: serverTimestamp() }),
        ...created(MANAGER)
      })
    );
  });

  it('[guard] ICEFLU members cannot exceed the total', async () => {
    await assertFails(
      setDoc(doc(as(MANAGER), 'trabalhos', 'new'), {
        ...workFixture({ attendees: { total: 5, initiated: 6 } }),
        ...created(MANAGER)
      })
    );
  });

  it('[guard] a new record takes the rates in force for its church\'s category and keeps them', async () => {
    const record = (icefluQuota: Record<string, unknown>) => ({ ...workFixture({ icefluQuota }), ...created(MANAGER) });
    const iceflu = { category: 'iceflu', sharePercent: 50, memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25, freePlaces: FREE_PLACES };
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ ...iceflu, sharePercent: 0 })));
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ ...iceflu, memberOtherRate: 0 })));
    // Another category's rates, or the shapes used before categories, are refused for new records.
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ category: 'approaching', sharePercent: 50, fardatoRate: 20, visitorRate: 25, freePlaces: FREE_PLACES })));
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ category: 'other' })));
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ sharePercent: 50, memberRate: 20, visitorRate: 25 })));
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ sharePercent: 50, minimumPerPerson: 25 })));

    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'catalogs', 'icefluQuota'), {
        sharePercent: 40,
        iceflu: { memberOfficialRate: 5, memberOtherRate: 22, visitorRate: 30 },
        approaching: { fardatoRate: 18, visitorRate: 28 },
        transport: { litreRate: 100, gelKgRate: 200 }
      });
    });
    const newer = { category: 'iceflu', sharePercent: 40, memberOfficialRate: 5, memberOtherRate: 22, visitorRate: 30, freePlaces: FREE_PLACES };
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record(iceflu)));
    await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record(newer)));

    // work-pre was recorded under the defaults and keeps them, whoever edits it.
    await assertSucceeds(updateDoc(doc(as(MANAGER), 'trabalhos', 'work-pre'), { hymnalText: 'O Cruzeiro', ...edited(MANAGER) }));
    await assertFails(updateDoc(doc(as(MANAGER), 'trabalhos', 'work-pre'), { icefluQuota: newer, ...edited(MANAGER) }));
    await assertFails(updateDoc(doc(as(ADMIN), 'trabalhos', 'work-pre'), { icefluQuota: newer, ...edited(ADMIN) }));
  });

  it('[guard] the category comes from the church: joining ICEFLU, or another line', async () => {
    const record = (icefluQuota: Record<string, unknown>) => ({ ...workFixture({ icefluQuota }), ...created(MANAGER) });
    const approaching = { category: 'approaching', sharePercent: 50, fardatoRate: 20, visitorRate: 25, freePlaces: FREE_PLACES };
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'churches', 'church-1'), { name: 'Stella Azzurra', lineage: 'ICEFLU', category: 'approaching' });
    });
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record(workFixture().icefluQuota)));
    await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record(approaching)));

    // A church saved before categories, naming another line, owes nothing.
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'churches', 'church-1'), { name: 'Stella Azzurra', lineage: 'Barquinha' });
    });
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new-2'), record(approaching)));
    await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'new-2'), record({ category: 'other' })));
  });

  it('[guard] a catalog saved before categories keeps its percentage; the category rates take the defaults', async () => {
    const record = (icefluQuota: Record<string, unknown>) => ({ ...workFixture({ icefluQuota }), ...created(MANAGER) });
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'catalogs', 'icefluQuota'), { sharePercent: 45, memberRate: 22, visitorRate: 30 });
    });
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record(workFixture().icefluQuota)));
    await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({
      category: 'iceflu', sharePercent: 45, memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25, freePlaces: FREE_PLACES
    })));
  });

  describe('a record saved before church categories', () => {
    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async context => {
        await setDoc(doc(context.firestore(), 'trabalhos', 'work-flat'), {
          ...workFixture({ icefluQuota: { sharePercent: 50, memberRate: 20, visitorRate: 25 } }),
          createdBy: MANAGER.uid, createdAt: new Date(), updatedBy: MANAGER.uid, updatedAt: new Date()
        });
      });
    });

    it('[guard] keeps its rates through edits, and does not take a category', async () => {
      const ref = doc(as(MANAGER), 'trabalhos', 'work-flat');
      await assertSucceeds(updateDoc(ref, { hymnalText: 'O Cruzeiro', ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, { icefluQuota: workFixture().icefluQuota, ...edited(MANAGER) }));
    });
  });

  it('[guard] contributions are the amount collected; the venue cost is gone', async () => {
    const record = (contributions: Record<string, unknown>) => ({ ...workFixture({ contributions }), ...created(MANAGER) });
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ collected: 400, venueCost: 100 })));
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ collected: -1 })));
    await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ collected: 400, icefluBrazilQuota: 120 })));
    await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), record({ collected: 400 })));
  });

  describe('a record saved before December 2026', () => {
    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async context => {
        await setDoc(doc(context.firestore(), 'trabalhos', 'work-old'), {
          ...workFixture({ contributions: { collected: 400, venueCost: 100 }, icefluQuota: { sharePercent: 50, minimumPerPerson: 30 } }),
          createdBy: MANAGER.uid, createdAt: new Date(), updatedBy: MANAGER.uid, updatedAt: new Date()
        });
      });
    });

    it('[guard] can be reviewed as it is', async () => {
      await assertSucceeds(updateDoc(doc(as(ADMIN), 'trabalhos', 'work-old'), {
        reviewStatus: 'reviewed', reviewedBy: ADMIN.uid, reviewedAt: serverTimestamp(), ...edited(ADMIN)
      }));
    });

    it('[guard] is upgraded on its next save: venue cost dropped, the old minimum becomes the visitor rate', async () => {
      const ref = doc(as(MANAGER), 'trabalhos', 'work-old');
      const upgraded = { contributions: { collected: 400 }, icefluQuota: { sharePercent: 50, memberRate: 20, visitorRate: 30 } };
      await assertSucceeds(updateDoc(ref, { ...upgraded, ...edited(MANAGER) }));
    });

    it('[guard] cannot take other rates on the way, nor change its old venue cost', async () => {
      const ref = doc(as(MANAGER), 'trabalhos', 'work-old');
      await assertFails(updateDoc(ref, { icefluQuota: { sharePercent: 50, memberRate: 20, visitorRate: 25 }, ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, { icefluQuota: { sharePercent: 40, memberRate: 20, visitorRate: 30 }, ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, { contributions: { collected: 400, venueCost: 50 }, ...edited(MANAGER) }));
    });
  });

  it('[guard] a manager can list their church\'s records, and only those', async () => {
    const db = as(MANAGER);
    await assertSucceeds(getDocs(query(collection(db, 'trabalhos'), where('churchId', '==', 'church-1'))));
    await assertFails(getDocs(query(collection(db, 'trabalhos'), where('churchId', '==', 'church-2'))));
    await assertFails(getDocs(collection(db, 'trabalhos')));
    await assertFails(getDoc(doc(db, 'trabalhos', 'work-other-church')));
  });

  it('[guard] work records are not readable by other members or anonymously', async () => {
    await assertFails(getDoc(doc(as(BOB), 'trabalhos', 'work-pre')));
    await assertFails(getDoc(doc(anon(), 'trabalhos', 'work-pre')));
  });

  it('[guard] an admin can list every record and mark one reviewed', async () => {
    await assertSucceeds(getDocs(collection(as(ADMIN), 'trabalhos')));
    await assertSucceeds(
      updateDoc(doc(as(ADMIN), 'trabalhos', 'work-pre'), {
        reviewStatus: 'reviewed',
        reviewedBy: ADMIN.uid,
        reviewedAt: serverTimestamp(),
        ...edited(ADMIN)
      })
    );
  });

  it('[guard] a manager cannot mark their own record reviewed', async () => {
    await assertFails(
      updateDoc(doc(as(MANAGER), 'trabalhos', 'work-pre'), {
        reviewStatus: 'reviewed',
        reviewedBy: MANAGER.uid,
        reviewedAt: serverTimestamp(),
        ...edited(MANAGER)
      })
    );
  });

  it('[guard] a manager\'s edit sends a reviewed record back to pre-approved', async () => {
    const ref = doc(as(MANAGER), 'trabalhos', 'work-reviewed');
    await assertFails(updateDoc(ref, { hymnalText: 'O Cruzeiro', ...edited(MANAGER) }));
    await assertSucceeds(
      updateDoc(ref, {
        hymnalText: 'O Cruzeiro',
        reviewStatus: 'pre-approved',
        reviewedAt: deleteField(),
        reviewedBy: deleteField(),
        ...edited(MANAGER)
      })
    );
  });

  it('[guard] a manager can correct the Daime of their record within the church\'s stock', async () => {
    const ref = doc(as(MANAGER), 'trabalhos', 'work-pre');
    await assertSucceeds(
      updateDoc(ref, { sacrament: { stockId: 'stock-1', itemId: 'item-1', quantity: 0.8, unit: 'L' }, ...edited(MANAGER) })
    );
    await assertFails(
      updateDoc(ref, { sacrament: { stockId: 'stock-2', itemId: 'item-2', quantity: 0.8, unit: 'L' }, ...edited(MANAGER) })
    );
  });

  it('[guard] unlinking a stock does not lock the records that already used it', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await updateDoc(doc(context.firestore(), 'sacramentStocks', 'stock-1'), { churchIds: deleteField() });
    });
    const ref = doc(as(MANAGER), 'trabalhos', 'work-pre');
    await assertSucceeds(updateDoc(ref, { hymnalText: 'Nova Jerusalém', ...edited(MANAGER) }));
    await assertFails(
      updateDoc(ref, { sacrament: { stockId: 'stock-1', itemId: 'item-1', quantity: 2, unit: 'L' }, ...edited(MANAGER) })
    );
  });

  describe('several types of Sacrament in one work', () => {
    const one = { stockId: 'stock-1', itemId: 'item-1', quantity: 0.5, unit: 'L' };
    const gel = { stockId: 'stock-1', itemId: 'item-gel', quantity: 0.2, unit: 'kg' };
    const shared = { stockId: 'stock-shared', itemId: 'item-shared', quantity: 0.3, unit: 'L' };
    const third = { stockId: 'stock-3', itemId: 'item-3', quantity: 0.4, unit: 'L' };
    // workFixture carries the single `sacrament` of older records: these use the list instead.
    const listRecord = (rows: unknown, extra: Record<string, unknown> = {}, who: { uid: string } = MANAGER) => {
      const fixture: Record<string, unknown> = workFixture();
      delete fixture.sacrament;
      return { ...fixture, sacraments: rows, ...extra, ...created(who) };
    };

    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await setDoc(doc(db, 'sacramentStocks', 'stock-3'), { name: 'Roma', churchIds: ['church-1'] });
        await setDoc(doc(db, 'sacramentItems', 'item-3'), { stockId: 'stock-3', degree: '5', form: 'liquid' });
      });
    });

    it('[guard] a manager can book two batches, each from a stock of the church', async () => {
      await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'one'), listRecord([one])));
      await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'liquid-and-gel'), listRecord([one, gel])));
      await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'two-stocks'), listRecord([shared, third])));
    });

    // A new record with two batches from two stocks is the costliest work save; admins pay
    // the most for it. These fail with "maximum of 1000 expressions" if the rules outgrow it.
    it('[guard] two batches from two stocks stay within the rules budget for every role', async () => {
      await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'by-manager'), listRecord([one, shared])));
      await assertSucceeds(setDoc(doc(as(ADMIN), 'trabalhos', 'by-admin'), listRecord([one, shared], {}, ADMIN)));
      await assertSucceeds(setDoc(doc(as(SUPERADMIN), 'trabalhos', 'by-superadmin'), listRecord([one, shared], {}, SUPERADMIN)));
    });

    it('[guard] no third batch, no empty list, no batch named twice', async () => {
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([one, gel, shared])));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([])));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([one, { ...one, quantity: 0.1 }])));
    });

    it('[guard] every batch is checked, not only the first', async () => {
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([one, { stockId: 'stock-2', itemId: 'item-2', quantity: 1, unit: 'L' }])));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([one, { ...gel, unit: 'L' }])));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([one, { ...third, quantity: 0 }])));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([one, { ...shared, stockId: 'stock-1' }])));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([one, { ...third, note: 'x' }])));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([one, { ...third, itemLabel: 'x'.repeat(301) }])));
    });

    it('[guard] a record holds the list or the single batch, never both', async () => {
      await assertFails(
        setDoc(doc(as(MANAGER), 'trabalhos', 'new'), listRecord([gel], { sacrament: one }))
      );
    });

    it('[guard] an older record moves its batch into the list, even from a stock since unlinked', async () => {
      const legacy = workFixture().sacrament;
      await testEnv.withSecurityRulesDisabled(async context => {
        await updateDoc(doc(context.firestore(), 'sacramentStocks', 'stock-1'), { churchIds: deleteField() });
      });
      const ref = doc(as(MANAGER), 'trabalhos', 'work-pre');
      await assertFails(
        updateDoc(ref, { sacraments: [{ ...legacy, quantity: 2 }], sacrament: deleteField(), ...edited(MANAGER) })
      );
      await assertSucceeds(updateDoc(ref, { sacraments: [legacy], sacrament: deleteField(), ...edited(MANAGER) }));
      // Saved as a list, it can be saved again unchanged.
      await assertSucceeds(updateDoc(ref, { sacraments: [legacy], hymnalText: 'O Cruzeiro', ...edited(MANAGER) }));
    });

    it('[guard] a manager can add a batch to a record and change it later', async () => {
      const ref = doc(as(MANAGER), 'trabalhos', 'work-pre');
      await assertSucceeds(updateDoc(ref, { sacraments: [one, gel], sacrament: deleteField(), ...edited(MANAGER) }));
      await assertSucceeds(updateDoc(ref, { sacraments: [gel], ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, { sacraments: [gel, { stockId: 'stock-2', itemId: 'item-2', quantity: 1, unit: 'L' }], ...edited(MANAGER) }));
    });
  });

  it('[guard] a manager cannot move a record to another church or reassign its author', async () => {
    await assertFails(updateDoc(doc(as(MANAGER), 'trabalhos', 'work-pre'), { churchId: 'church-2', ...edited(MANAGER) }));
    await assertFails(updateDoc(doc(as(MANAGER), 'trabalhos', 'work-pre'), { createdBy: BOB.uid, ...edited(MANAGER) }));
  });

  it('[guard] a manager can delete a pre-approved record but not a reviewed one', async () => {
    await assertFails(deleteDoc(doc(as(MANAGER), 'trabalhos', 'work-reviewed')));
    await assertSucceeds(deleteDoc(doc(as(MANAGER), 'trabalhos', 'work-pre')));
    await assertSucceeds(deleteDoc(doc(as(ADMIN), 'trabalhos', 'work-reviewed')));
  });

  it('[guard] a manager cannot write the Daime ledger directly', async () => {
    await assertFails(
      setDoc(doc(as(MANAGER), 'sacramentTransactions', 'work-new'), {
        itemId: 'item-1',
        stockId: 'stock-1',
        type: 'entry',
        date: '2026-09-15',
        quantity: 50,
        createdBy: MANAGER.uid
      })
    );
  });

  it('[guard] nobody but an admin can grant church management', async () => {
    const grant = (who: { uid: string }) => ({
      churchIds: ['church-2'],
      churchNames: ['Barcelona'],
      updatedBy: who.uid,
      updatedAt: serverTimestamp()
    });
    await assertFails(setDoc(doc(as(MANAGER), 'churchManagers', MANAGER.uid), grant(MANAGER)));
    await assertFails(setDoc(doc(as(BOB), 'churchManagers', BOB.uid), grant(BOB)));
    await assertFails(setDoc(doc(as(USERADMIN), 'churchManagers', BOB.uid), grant(USERADMIN)));
    await assertSucceeds(setDoc(doc(as(ADMIN), 'churchManagers', BOB.uid), grant(ADMIN)));
  });

  it('[guard] a grant names exactly one church', async () => {
    const grant = (churchIds: string[]) => ({
      churchIds,
      churchNames: churchIds.map(id => `Chiesa ${id}`),
      updatedBy: ADMIN.uid,
      updatedAt: serverTimestamp()
    });
    await assertSucceeds(setDoc(doc(as(ADMIN), 'churchManagers', BOB.uid), grant(['church-2'])));
    await assertFails(setDoc(doc(as(ADMIN), 'churchManagers', BOB.uid), grant(['church-2', 'church-1'])));
    await assertFails(setDoc(doc(as(ADMIN), 'churchManagers', BOB.uid), grant([])));
  });

  it('[guard] a grant saved with several churches still covers each of them', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'churchManagers', MANAGER.uid), { churchIds: ['church-1', 'church-2'], churchNames: ['Stella Azzurra', 'Barcelona'] });
    });
    await assertSucceeds(getDocs(query(collection(as(MANAGER), 'trabalhos'), where('churchId', '==', 'church-2'))));
  });

  it('[guard] a manager can read their own grant, not someone else\'s', async () => {
    await assertSucceeds(getDoc(doc(as(MANAGER), 'churchManagers', MANAGER.uid)));
    await assertSucceeds(getDoc(doc(as(BOB), 'churchManagers', BOB.uid)));
    await assertFails(getDoc(doc(as(BOB), 'churchManagers', MANAGER.uid)));
  });

  it('[guard] a custodian links a stock to churches; an admin without the role cannot', async () => {
    await assertSucceeds(updateDoc(doc(as(CUSTODIAN), 'sacramentStocks', 'stock-2'), { churchIds: ['church-2', 'church-1'] }));
    await assertFails(updateDoc(doc(as(ADMIN), 'sacramentStocks', 'stock-2'), { churchIds: ['church-2'] }));
    await assertFails(updateDoc(doc(as(MANAGER), 'sacramentStocks', 'stock-2'), { churchIds: ['church-2', 'church-1'] }));
  });

  it('[guard] the work-type catalog is readable by members and written by admins only', async () => {
    const items = { items: [{ id: 'concentracao', label: 'Concentração', category: 'official', active: true }] };
    await assertSucceeds(getDoc(doc(as(BOB), 'catalogs', 'workTypes')));
    await assertFails(getDoc(doc(anon(), 'catalogs', 'workTypes')));
    await assertFails(setDoc(doc(as(MANAGER), 'catalogs', 'workTypes'), items));
    await assertSucceeds(setDoc(doc(as(ADMIN), 'catalogs', 'workTypes'), items));
  });

  it('[guard] only admins set the ICEFLU rates and transport refund, within range, and members can read them', async () => {
    const rates = (who: { uid: string }, overrides: Record<string, unknown> = {}) => ({
      sharePercent: 50,
      iceflu: { memberOfficialRate: 0, memberOtherRate: 20, visitorRate: 25 },
      approaching: { fardatoRate: 20, visitorRate: 25 },
      transport: { litreRate: 100, gelKgRate: 200 },
      updatedBy: who.uid,
      updatedAt: serverTimestamp(),
      ...overrides
    });
    await assertFails(setDoc(doc(as(MANAGER), 'catalogs', 'icefluQuota'), rates(MANAGER)));
    await assertFails(setDoc(doc(as(USERADMIN), 'catalogs', 'icefluQuota'), rates(USERADMIN)));
    await assertFails(setDoc(doc(as(ADMIN), 'catalogs', 'icefluQuota'), rates(ADMIN, { sharePercent: 120 })));
    await assertFails(setDoc(doc(as(ADMIN), 'catalogs', 'icefluQuota'), { items: [] }));
    await assertFails(setDoc(doc(as(ADMIN), 'catalogs', 'icefluQuota'), rates(ADMIN, { approaching: { fardatoRate: -5, visitorRate: 25 } })));
    await assertFails(setDoc(doc(as(ADMIN), 'catalogs', 'icefluQuota'), rates(ADMIN, { iceflu: { memberOfficialRate: 0, visitorRate: 25 } })));
    await assertFails(setDoc(doc(as(ADMIN), 'catalogs', 'icefluQuota'), rates(ADMIN, { transport: { litreRate: 100 } })));
    await assertFails(setDoc(doc(as(ADMIN), 'catalogs', 'icefluQuota'), rates(ADMIN, { memberRate: 20 })));
    await assertSucceeds(setDoc(doc(as(ADMIN), 'catalogs', 'icefluQuota'), rates(ADMIN, { sharePercent: 40 })));
    await assertSucceeds(setDoc(doc(as(SUPERADMIN), 'catalogs', 'icefluQuota'), rates(SUPERADMIN)));
    await assertSucceeds(getDoc(doc(as(BOB), 'catalogs', 'icefluQuota')));
    await assertFails(getDoc(doc(anon(), 'catalogs', 'icefluQuota')));
  });

  it('[guard] an optional field of a church or an event can be removed', async () => {
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'churches', 'church-1'), {
      name: 'Stella Azzurra', category: 'approaching', lineage: deleteField(), city: deleteField(), state: deleteField(), country: deleteField(),
      leaderName: deleteField(), leaderEmail: deleteField(), churchEmail: deleteField(), observations: deleteField(), lat: deleteField(), lng: deleteField()
    }));
    await assertSucceeds(updateDoc(doc(as(EVENTADMIN), 'events', EVENT_ID), {
      status: 'published', resources: deleteField(), checkInSuggested: deleteField(), checkOutSuggested: deleteField()
    }));
  });

  it('[guard] a church\'s category is one of the three', async () => {
    await assertSucceeds(setDoc(doc(as(ALICE), 'churches', 'church-new'), { name: 'Céu do Norte', category: 'approaching' }));
    await assertFails(setDoc(doc(as(ALICE), 'churches', 'church-bad'), { name: 'Céu do Sul', category: 'partner' }));
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'churches', 'church-1'), { category: 'other', lineage: 'Barquinha' }));
    await assertFails(updateDoc(doc(as(ADMIN), 'churches', 'church-1'), { category: 'ICEFLU' }));
    await assertFails(updateDoc(doc(as(ALICE), 'churches', 'church-1'), { category: 'approaching' }));
  });

  // "Sacramento di altra provenienza" (requester's note, 2026-12-17).
  describe('a work served with Daime from outside the ICEFLU stocks', () => {
    const external = (extra: Record<string, unknown> = {}, who: { uid: string } = MANAGER) => {
      const fixture: Record<string, unknown> = workFixture();
      delete fixture.sacrament;
      delete fixture.contributions;
      return { ...fixture, externalSacrament: true, ...extra, ...created(who) };
    };

    it('[guard] is recorded with no batch and no contributions', async () => {
      await assertSucceeds(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), external()));
      await assertSucceeds(setDoc(doc(as(ADMIN), 'trabalhos', 'new-admin'), external({}, ADMIN)));
    });

    it('[guard] books no Daime and declares no contributions', async () => {
      const one = { stockId: 'stock-1', itemId: 'item-1', quantity: 0.5, unit: 'L' };
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), external({ sacrament: one })));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), external({ sacraments: [one] })));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), external({ contributions: { collected: 400 } })));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), external({ externalSacrament: 'yes' })));
    });

    it('[guard] the flag is there only when true: an ordinary work still needs its batch and contributions', async () => {
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), { ...workFixture({ externalSacrament: false }), ...created(MANAGER) }));
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), external({ externalSacrament: false })));
    });

    it('[guard] an ordinary record can switch to it, and back', async () => {
      const ref = doc(as(MANAGER), 'trabalhos', 'work-pre');
      await assertSucceeds(updateDoc(ref, {
        externalSacrament: true, sacrament: deleteField(), contributions: deleteField(), ...edited(MANAGER)
      }));
      await assertSucceeds(updateDoc(ref, {
        externalSacrament: deleteField(), sacraments: [workFixture().sacrament], contributions: { collected: 300 }, ...edited(MANAGER)
      }));
    });
  });

  // "Approva definitivamente" (requester's note, 2026-12-17).
  describe('the manager\'s definitive approval', () => {
    const finalize = (who: { uid: string }) => ({ finalizedAt: serverTimestamp(), finalizedBy: who.uid, ...edited(who) });
    const finalized = async (id: string, extra: Record<string, unknown> = {}) => {
      await testEnv.withSecurityRulesDisabled(async context => {
        await setDoc(doc(context.firestore(), 'trabalhos', id), {
          ...workFixture(extra), createdBy: MANAGER.uid, createdAt: new Date(), updatedBy: MANAGER.uid, updatedAt: new Date(),
          finalizedAt: new Date(), finalizedBy: MANAGER.uid
        });
      });
    };

    it('[guard] a manager gives it in their own name, at the time of the write', async () => {
      const ref = doc(as(MANAGER), 'trabalhos', 'work-pre');
      await assertFails(updateDoc(ref, { finalizedAt: serverTimestamp(), finalizedBy: ADMIN.uid, ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, { finalizedAt: new Date('2026-12-01'), finalizedBy: MANAGER.uid, ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, { finalizedAt: serverTimestamp(), ...edited(MANAGER) }));
      await assertSucceeds(updateDoc(ref, finalize(MANAGER)));
    });

    it('[guard] a new record is never filed already approved', async () => {
      await assertFails(setDoc(doc(as(MANAGER), 'trabalhos', 'new'), { ...workFixture(), ...created(MANAGER), finalizedAt: serverTimestamp(), finalizedBy: MANAGER.uid }));
      await assertFails(setDoc(doc(as(ADMIN), 'trabalhos', 'new'), { ...workFixture(), ...created(ADMIN), finalizedAt: serverTimestamp(), finalizedBy: ADMIN.uid }));
    });

    it('[guard] a manager can give it to a record an admin reviewed, which keeps the review', async () => {
      const ref = doc(as(MANAGER), 'trabalhos', 'work-reviewed');
      await assertFails(updateDoc(ref, { ...finalize(MANAGER), hymnalText: 'O Cruzeiro' }));
      await assertSucceeds(updateDoc(ref, finalize(MANAGER)));
    });

    it('[guard] locks the record for managers: no edit, no delete, no lifting it', async () => {
      await finalized('work-final');
      const ref = doc(as(MANAGER), 'trabalhos', 'work-final');
      await assertFails(updateDoc(ref, { hymnalText: 'O Cruzeiro', ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, { finalizedAt: deleteField(), finalizedBy: deleteField(), ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, finalize(MANAGER)));
      await assertFails(deleteDoc(ref));
    });

    it('[guard] an admin can still correct the record, lift the approval, or delete it', async () => {
      await finalized('work-final');
      const ref = doc(as(ADMIN), 'trabalhos', 'work-final');
      await assertSucceeds(updateDoc(ref, { hymnalText: 'O Cruzeiro', ...edited(ADMIN) }));
      await assertSucceeds(updateDoc(ref, {
        reviewStatus: 'reviewed', reviewedBy: ADMIN.uid, reviewedAt: serverTimestamp(), ...edited(ADMIN)
      }));
      await assertFails(updateDoc(ref, { finalizedBy: ADMIN.uid, ...edited(ADMIN) }));
      await assertSucceeds(updateDoc(ref, { finalizedAt: deleteField(), finalizedBy: deleteField(), ...edited(ADMIN) }));
      // Lifted, the manager can work on it again.
      await assertSucceeds(updateDoc(doc(as(MANAGER), 'trabalhos', 'work-final'), {
        hymnalText: 'Nova Jerusalém', reviewStatus: 'pre-approved', reviewedAt: deleteField(), reviewedBy: deleteField(), ...edited(MANAGER)
      }));
      await finalized('work-final-2');
      await assertSucceeds(deleteDoc(doc(as(ADMIN), 'trabalhos', 'work-final-2')));
    });

    it('[guard] two batches from two stocks stay within the rules budget when approving or correcting', async () => {
      const rows = [
        { stockId: 'stock-1', itemId: 'item-1', quantity: 0.5, unit: 'L' },
        { stockId: 'stock-shared', itemId: 'item-shared', quantity: 0.3, unit: 'L' }
      ];
      await testEnv.withSecurityRulesDisabled(async context => {
        const fixture: Record<string, unknown> = {
          ...workFixture({ sacraments: rows }), createdBy: MANAGER.uid, createdAt: new Date(), updatedBy: MANAGER.uid, updatedAt: new Date()
        };
        delete fixture.sacrament;
        await setDoc(doc(context.firestore(), 'trabalhos', 'work-two'), fixture);
      });
      await assertSucceeds(updateDoc(doc(as(MANAGER), 'trabalhos', 'work-two'), { hymnalText: 'O Cruzeiro', ...finalize(MANAGER) }));
      await assertSucceeds(updateDoc(doc(as(ADMIN), 'trabalhos', 'work-two'), { hymnalText: 'Nova Jerusalém', ...edited(ADMIN) }));
      await assertSucceeds(updateDoc(doc(as(SUPERADMIN), 'trabalhos', 'work-two'), {
        sacraments: [rows[0], { ...rows[1], quantity: 0.4 }], ...edited(SUPERADMIN)
      }));
    });
  });
});

// Another custodian, standing in for the second of ICEFLU Italia's two.
const CUSTODIAN_2 = { uid: 'custodian2', email: 'custodian2@example.com' };

describe('guard — the Sacramento area is written by custodians only', () => {
  const movement = (who: { uid: string }, extra: Record<string, unknown> = {}) => ({
    itemId: 'item-1', stockId: 'stock-1', type: 'entry', date: '2026-11-30', quantity: 5, createdBy: who.uid, ...extra
  });

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await setDoc(doc(db, 'users', CUSTODIAN_2.uid), { email: CUSTODIAN_2.email, approvalStatus: 'approved', systemRoles: ['custodian'] });
      await setDoc(doc(db, 'sacramentTransactions', 'tx-other'), movement(CUSTODIAN_2));
      await setDoc(doc(db, 'sacramentTransactions', 'work-work-pre'), movement(MANAGER, { type: 'exit', workId: 'work-pre' }));
    });
  });

  it('[guard] a custodian creates, edits and deletes stocks and batches', async () => {
    await assertSucceeds(setDoc(doc(as(CUSTODIAN), 'sacramentStocks', 'stock-new'), { name: 'Torino', churchIds: ['church-1'] }));
    await assertSucceeds(updateDoc(doc(as(CUSTODIAN), 'sacramentStocks', 'stock-2'), { name: 'Barcellona' }));
    await assertSucceeds(setDoc(doc(as(CUSTODIAN), 'sacramentItems', 'item-new'), { stockId: 'stock-new', degree: '4', form: 'liquid' }));
    await assertSucceeds(updateDoc(doc(as(CUSTODIAN), 'sacramentItems', 'item-2'), { degree: '5' }));
    await assertSucceeds(deleteDoc(doc(as(CUSTODIAN), 'sacramentItems', 'item-new')));
    await assertSucceeds(deleteDoc(doc(as(CUSTODIAN), 'sacramentStocks', 'stock-new')));
  });

  it('[guard] a custodian corrects and deletes a movement another custodian logged', async () => {
    const ref = doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-other');
    await assertSucceeds(updateDoc(ref, { quantity: 4.5, date: '2026-11-29', notes: 'corretto' }));
    await assertSucceeds(deleteDoc(ref));
  });

  it('[guard] a field the form emptied can be removed', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await updateDoc(doc(db, 'sacramentStocks', 'stock-1'), { location: 'Assisi', scope: 'local' });
      await updateDoc(doc(db, 'sacramentTransactions', 'tx-other'), { missionaryName: 'Missionary', notes: 'nota' });
    });
    await assertSucceeds(updateDoc(doc(as(CUSTODIAN), 'sacramentStocks', 'stock-1'), {
      name: 'Stella Azzurra', location: deleteField(), scope: 'local', churchIds: deleteField(), churchNames: deleteField()
    }));
    await assertSucceeds(updateDoc(doc(as(CUSTODIAN), 'sacramentItems', 'item-1'), {
      degree: '2', form: 'liquid', concentration: deleteField(), originChurchId: deleteField(), originChurchName: deleteField(),
      responsiblePerson: deleteField(), feitioDate: deleteField(), feitioDateEnd: deleteField()
    }));
    await assertSucceeds(updateDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-other'), {
      quantity: 4, missionaryName: deleteField(), notes: deleteField()
    }));
  });

  it('[guard] nobody rewrites who logged a movement', async () => {
    await assertFails(setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-forged'), movement(CUSTODIAN_2)));
    await assertSucceeds(setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-own'), movement(CUSTODIAN)));
    await assertFails(updateDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-other'), { createdBy: CUSTODIAN.uid }));
  });

  it('[guard] a work record\'s movement stays with the Cloud Function', async () => {
    const ref = doc(as(CUSTODIAN), 'sacramentTransactions', 'work-work-pre');
    await assertFails(updateDoc(ref, { quantity: 1 }));
    await assertFails(deleteDoc(ref));
    await assertFails(setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'work-forged'), movement(CUSTODIAN)));
    await assertFails(setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-tagged'), movement(CUSTODIAN, { workId: 'work-pre' })));
    await assertFails(updateDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-other'), { workId: 'work-pre' }));
  });

  it('[guard] a custodian books a transfer to a new stock in one write; an admin cannot', async () => {
    const transfer = (who: { uid: string }) => {
      const db = as(who);
      const batch = writeBatch(db);
      batch.set(doc(db, 'sacramentStocks', 'stock-to'), { name: 'Bologna' });
      batch.set(doc(db, 'sacramentItems', 'item-to'), {
        stockId: 'stock-to', degree: '2', form: 'liquid', sourceStockId: 'stock-1', sourceStockName: 'Stella Azzurra', sourceItemId: 'item-1'
      });
      batch.set(doc(db, 'sacramentTransactions', 'tx-out'), movement(who, {
        type: 'exit', destinationStockId: 'stock-to', destinationStockName: 'Bologna', transferItemId: 'item-to', transferEntryId: 'tx-in'
      }));
      batch.set(doc(db, 'sacramentTransactions', 'tx-in'), movement(who, {
        itemId: 'item-to', stockId: 'stock-to', sourceStockId: 'stock-1', sourceStockName: 'Stella Azzurra', transferExitId: 'tx-out'
      }));
      return batch.commit();
    };
    await assertFails(transfer(ADMIN));
    await assertSucceeds(transfer(CUSTODIAN));
  });

  describe('a transfer from a European stock to a local one', () => {
    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await setDoc(doc(db, 'sacramentStocks', 'stock-europe'), { name: 'Europa', scope: 'european' });
        await setDoc(doc(db, 'sacramentStocks', 'stock-local'), { name: 'Roma', scope: 'local', churchIds: ['church-1'] });
        await setDoc(doc(db, 'sacramentItems', 'item-europe'), { stockId: 'stock-europe', degree: '2', form: 'liquid' });
      });
    });

    const exit = (refund: Record<string, unknown> | undefined, extra: Record<string, unknown> = {}) => movement(CUSTODIAN, {
      itemId: 'item-europe', stockId: 'stock-europe', type: 'exit', quantity: 2,
      destinationStockId: 'stock-local', destinationStockName: 'Roma', transferItemId: 'item-x', transferEntryId: 'tx-in',
      ...(refund ? { reimbursement: refund } : {}),
      ...extra
    });
    const refund = (overrides: Record<string, unknown> = {}) => ({
      churchId: 'church-1', churchName: 'Stella Azzurra', quantity: 2, unit: 'L', rate: 100, amount: 200, ...overrides
    });

    it('[guard] charges a church the destination serves, at the rate in force', async () => {
      await assertSucceeds(setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-out'), exit(refund())));
    });

    it('[guard] refuses another rate, a wrong amount, or a church the destination does not serve', async () => {
      const attempt = (value: Record<string, unknown>) => setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-out'), exit(value));
      await assertFails(attempt(refund({ rate: 90, amount: 180 })));
      await assertFails(attempt(refund({ amount: 150 })));
      await assertFails(attempt(refund({ quantity: 1, amount: 100 })));
      await assertFails(attempt(refund({ churchId: 'church-2' })));
      await assertFails(attempt(refund({ unit: 'kg', rate: 200, amount: 400 })));
      await assertFails(attempt(refund({ note: 'extra' })));
    });

    it('[guard] reads a destination saved without a scope as local', async () => {
      // stock-1 serves church-1 and predates scopes.
      await assertSucceeds(setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-out'), exit(refund(), { destinationStockId: 'stock-1' })));
    });

    it('[guard] charges nothing between stocks that are not European to local', async () => {
      await assertFails(setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-out'), exit(refund(), { stockId: 'stock-1' })));
      await assertFails(setDoc(doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-out'), exit(refund(), { destinationStockId: 'stock-europe' })));
    });

    it('[guard] keeps the church and rate once booked; a corrected quantity carries its amount', async () => {
      await testEnv.withSecurityRulesDisabled(async context => {
        await setDoc(doc(context.firestore(), 'sacramentTransactions', 'tx-out'), exit(refund()));
      });
      const ref = doc(as(CUSTODIAN), 'sacramentTransactions', 'tx-out');
      await assertSucceeds(updateDoc(ref, { quantity: 1.5, reimbursement: refund({ quantity: 1.5, amount: 150 }) }));
      await assertFails(updateDoc(ref, { quantity: 1, reimbursement: refund({ quantity: 1, amount: 150 }) }));
      await assertFails(updateDoc(ref, { reimbursement: refund({ quantity: 1.5, amount: 150, churchId: 'church-2' }) }));
    });

    it('[guard] only custodians book stock scopes', async () => {
      await assertSucceeds(updateDoc(doc(as(CUSTODIAN), 'sacramentStocks', 'stock-1'), { scope: 'local' }));
      await assertFails(updateDoc(doc(as(CUSTODIAN), 'sacramentStocks', 'stock-1'), { scope: 'regional' }));
      await assertFails(updateDoc(doc(as(ADMIN), 'sacramentStocks', 'stock-1'), { scope: 'european' }));
    });
  });

  it('[guard] admins and superadmins without the custodian role only read', async () => {
    for (const who of [ADMIN, SUPERADMIN]) {
      await assertSucceeds(getDoc(doc(as(who), 'sacramentStocks', 'stock-1')));
      await assertFails(setDoc(doc(as(who), 'sacramentStocks', `stock-${who.uid}`), { name: 'x' }));
      await assertFails(updateDoc(doc(as(who), 'sacramentStocks', 'stock-1'), { name: 'x' }));
      await assertFails(deleteDoc(doc(as(who), 'sacramentStocks', 'stock-2')));
      await assertFails(updateDoc(doc(as(who), 'sacramentItems', 'item-1'), { degree: '9' }));
      await assertFails(deleteDoc(doc(as(who), 'sacramentItems', 'item-2')));
      await assertFails(setDoc(doc(as(who), 'sacramentTransactions', `tx-${who.uid}`), movement(who)));
      await assertFails(updateDoc(doc(as(who), 'sacramentTransactions', 'tx-other'), { quantity: 1 }));
      await assertFails(deleteDoc(doc(as(who), 'sacramentTransactions', 'tx-other')));
    }
  });

  it('[guard] an admin who also holds the custodian role can write', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await updateDoc(doc(context.firestore(), 'users', ADMIN.uid), { systemRoles: ['admin', 'custodian'] });
    });
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'sacramentTransactions', 'tx-other'), { quantity: 1 }));
  });

  it('[guard] members and church managers cannot write any of it', async () => {
    for (const who of [ALICE, MANAGER]) {
      await assertFails(updateDoc(doc(as(who), 'sacramentItems', 'item-1'), { degree: '9' }));
      await assertFails(setDoc(doc(as(who), 'sacramentTransactions', `tx-${who.uid}`), movement(who)));
      await assertFails(updateDoc(doc(as(who), 'sacramentTransactions', 'tx-other'), { quantity: 1 }));
    }
  });
});

describe('guard — ICEFLU donations are church-scoped', () => {
  const created = (who: { uid: string }) => ({
    createdBy: who.uid,
    createdAt: serverTimestamp(),
    updatedBy: who.uid,
    updatedAt: serverTimestamp()
  });
  const edited = (who: { uid: string }) => ({ updatedBy: who.uid, updatedAt: serverTimestamp() });

  it('[guard] a manager can record a pre-approved donation for their church', async () => {
    await assertSucceeds(setDoc(doc(as(MANAGER), 'icefluDonations', 'don-new'), { ...donationFixture('don-new'), ...created(MANAGER) }));
  });

  it('[guard] a plain member cannot record a donation', async () => {
    await assertFails(setDoc(doc(as(BOB), 'icefluDonations', 'don-new'), { ...donationFixture('don-new'), ...created(BOB) }));
  });

  it('[guard] a manager cannot record a donation for another church', async () => {
    await assertFails(
      setDoc(doc(as(MANAGER), 'icefluDonations', 'don-new'), {
        ...donationFixture('don-new', { churchId: 'church-2', receiptPath: 'churches/church-2/donations/don-new/receipt-1.pdf' }),
        ...created(MANAGER)
      })
    );
  });

  it('[guard] the receipt must sit in this donation\'s own folder under its church', async () => {
    const attempt = (receiptPath: string) =>
      setDoc(doc(as(MANAGER), 'icefluDonations', 'don-new'), { ...donationFixture('don-new', { receiptPath }), ...created(MANAGER) });
    await assertFails(attempt('churches/church-2/donations/don-new/receipt-1.pdf'));
    await assertFails(attempt('churches/church-1/donations/don-pre/receipt-1-bonifico.pdf'));
    await assertFails(attempt('users/manager/identityDocument-1.pdf'));
    await assertFails(attempt('churches/church-1/donations/don-new/notes.pdf'));
  });

  it('[guard] reason, method and amount are constrained', async () => {
    const attempt = (overrides: Record<string, unknown>) =>
      setDoc(doc(as(MANAGER), 'icefluDonations', 'don-new'), { ...donationFixture('don-new', overrides), ...created(MANAGER) });
    await assertFails(attempt({ reason: 'other' }));
    await assertFails(attempt({ method: 'crypto' }));
    await assertFails(attempt({ amount: 0 }));
    await assertFails(attempt({ recipient: '' }));
    await assertSucceeds(attempt({ method: 'in-person', amount: 12.5 }));
  });

  // donationFixture with some fields left out (given as undefined).
  const donationWithout = (id: string, overrides: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(donationFixture(id, overrides)).filter(([, value]) => value !== undefined));

  it('[guard] a new donation refunds transport or goes to the Amazon projects, not the reasons used before', async () => {
    const attempt = (overrides: Record<string, unknown>) =>
      setDoc(doc(as(MANAGER), 'icefluDonations', 'don-new'), { ...donationWithout('don-new', overrides), ...created(MANAGER) });
    for (const reason of ['feitio', 'membership', 'jurua']) {
      await assertFails(attempt({ reason, referenceYear: undefined }));
    }
    // A transport refund names the transfers it settles, and no year.
    await assertFails(attempt({ reason: 'transport', referenceYear: undefined }));
    await assertFails(attempt({ reason: 'transport', transportMovementIds: [], referenceYear: undefined }));
    await assertFails(attempt({ reason: 'transport', transportMovementIds: ['tx-1'] }));
    await assertSucceeds(attempt({ reason: 'transport', transportMovementIds: ['tx-1', 'tx-2'], referenceYear: undefined }));
    // An Amazon donation names the year of works it pays, and no transfers.
    await assertFails(attempt({ referenceYear: undefined }));
    await assertFails(attempt({ referenceYear: '2026' }));
    await assertFails(attempt({ transportMovementIds: ['tx-1'] }));
  });

  it('[guard] a donation saved with an earlier reason keeps it through edits', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'icefluDonations', 'don-legacy'), {
        ...donationWithout('don-legacy', { reason: 'jurua', referenceYear: undefined }), createdBy: MANAGER.uid, createdAt: new Date(), updatedBy: MANAGER.uid, updatedAt: new Date()
      });
    });
    const ref = doc(as(MANAGER), 'icefluDonations', 'don-legacy');
    await assertSucceeds(updateDoc(ref, { amount: 300, ...edited(MANAGER) }));
    await assertFails(updateDoc(ref, { reason: 'feitio', ...edited(MANAGER) }));
    await assertSucceeds(updateDoc(ref, { reason: 'amazon', referenceYear: 2026, ...edited(MANAGER) }));
  });

  it('[guard] a manager cannot file a donation as already reviewed', async () => {
    await assertFails(
      setDoc(doc(as(MANAGER), 'icefluDonations', 'don-new'), {
        ...donationFixture('don-new', { reviewStatus: 'reviewed', reviewedBy: MANAGER.uid, reviewedAt: serverTimestamp() }),
        ...created(MANAGER)
      })
    );
  });

  it('[guard] a manager lists only their church\'s donations; others read none', async () => {
    const db = as(MANAGER);
    await assertSucceeds(getDocs(query(collection(db, 'icefluDonations'), where('churchId', '==', 'church-1'))));
    await assertFails(getDocs(query(collection(db, 'icefluDonations'), where('churchId', '==', 'church-2'))));
    await assertFails(getDocs(collection(db, 'icefluDonations')));
    await assertFails(getDoc(doc(as(BOB), 'icefluDonations', 'don-pre')));
    await assertFails(getDoc(doc(anon(), 'icefluDonations', 'don-pre')));
    await assertSucceeds(getDocs(collection(as(ADMIN), 'icefluDonations')));
  });

  it('[guard] only an admin marks a donation reviewed', async () => {
    const review = (who: { uid: string }) => ({
      reviewStatus: 'reviewed',
      reviewedBy: who.uid,
      reviewedAt: serverTimestamp(),
      ...edited(who)
    });
    await assertFails(updateDoc(doc(as(MANAGER), 'icefluDonations', 'don-pre'), review(MANAGER)));
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'icefluDonations', 'don-pre'), review(ADMIN)));
  });

  it('[guard] a manager\'s edit sends a reviewed donation back to pre-approved', async () => {
    const ref = doc(as(MANAGER), 'icefluDonations', 'don-reviewed');
    await assertFails(updateDoc(ref, { amount: 400, ...edited(MANAGER) }));
    await assertSucceeds(
      updateDoc(ref, {
        amount: 400,
        reviewStatus: 'pre-approved',
        reviewedAt: deleteField(),
        reviewedBy: deleteField(),
        ...edited(MANAGER)
      })
    );
  });

  it('[guard] a manager can delete a pre-approved donation but not a reviewed one', async () => {
    await assertFails(deleteDoc(doc(as(MANAGER), 'icefluDonations', 'don-reviewed')));
    await assertFails(deleteDoc(doc(as(MANAGER), 'icefluDonations', 'don-other-church')));
    await assertSucceeds(deleteDoc(doc(as(MANAGER), 'icefluDonations', 'don-pre')));
    await assertSucceeds(deleteDoc(doc(as(ADMIN), 'icefluDonations', 'don-reviewed')));
  });
  // "Invia al tesoriere per approvazione" (requester's note, 2026-12-17).
  describe('sending a donation to the treasurer', () => {
    const send = (who: { uid: string }) => ({ finalizedAt: serverTimestamp(), finalizedBy: who.uid, ...edited(who) });

    it('[guard] is done in the sender\'s own name, never on a new record', async () => {
      const ref = doc(as(MANAGER), 'icefluDonations', 'don-pre');
      await assertFails(updateDoc(ref, { finalizedAt: serverTimestamp(), finalizedBy: ADMIN.uid, ...edited(MANAGER) }));
      await assertFails(setDoc(doc(as(MANAGER), 'icefluDonations', 'don-new'), {
        ...donationFixture('don-new'), ...created(MANAGER), finalizedAt: serverTimestamp(), finalizedBy: MANAGER.uid
      }));
      await assertSucceeds(updateDoc(ref, send(MANAGER)));
    });

    it('[guard] works on a reviewed donation too, and then locks it for managers', async () => {
      const ref = doc(as(MANAGER), 'icefluDonations', 'don-reviewed');
      await assertFails(updateDoc(ref, { ...send(MANAGER), amount: 999 }));
      await assertSucceeds(updateDoc(ref, send(MANAGER)));
      await assertFails(updateDoc(ref, { amount: 400, reviewStatus: 'pre-approved', reviewedAt: deleteField(), reviewedBy: deleteField(), ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, { finalizedAt: deleteField(), finalizedBy: deleteField(), ...edited(MANAGER) }));
      await assertFails(updateDoc(ref, send(MANAGER)));
    });

    it('[guard] a sent donation cannot be deleted by a manager, even before review', async () => {
      await assertSucceeds(updateDoc(doc(as(MANAGER), 'icefluDonations', 'don-pre'), send(MANAGER)));
      await assertFails(deleteDoc(doc(as(MANAGER), 'icefluDonations', 'don-pre')));
      await assertSucceeds(deleteDoc(doc(as(ADMIN), 'icefluDonations', 'don-pre')));
    });

    it('[guard] an admin can still correct it and lift the lock', async () => {
      await assertSucceeds(updateDoc(doc(as(MANAGER), 'icefluDonations', 'don-pre'), send(MANAGER)));
      const ref = doc(as(ADMIN), 'icefluDonations', 'don-pre');
      await assertSucceeds(updateDoc(ref, { amount: 420, ...edited(ADMIN) }));
      await assertSucceeds(updateDoc(ref, { finalizedAt: deleteField(), finalizedBy: deleteField(), ...edited(ADMIN) }));
      await assertSucceeds(updateDoc(doc(as(MANAGER), 'icefluDonations', 'don-pre'), { amount: 410, ...edited(MANAGER) }));
    });
  });
});

describe('guard — outbound mail queue', () => {
  it('[guard] no client reads queued mail, not even a superadmin', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'mailQueue', 'verification-alice'), { kind: 'verification', text: 'link' });
    });
    await assertFails(getDoc(doc(as(SUPERADMIN), 'mailQueue', 'verification-alice')));
    await assertFails(getDoc(doc(as(ALICE), 'mailQueue', 'verification-alice')));
    await assertFails(getDocs(collection(as(ADMIN), 'mailQueue')));
  });

  it('[guard] no client can queue or alter mail', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'mailQueue', 'forged'), { kind: 'user-approved', to: ['x@example.com'] }));
    await assertFails(setDoc(doc(as(SUPERADMIN), 'mailQueue', 'forged'), { kind: 'user-approved', to: ['x@example.com'] }));
  });
});

describe('guard — default deny', () => {
  it('[guard] an unmatched collection is denied to anonymous callers', async () => {
    await assertFails(getDoc(doc(anon(), 'somethingNew', 'x')));
  });

  it('[guard] an unmatched collection is denied to signed-in members', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'somethingNew', 'x'), { a: 1 }));
  });

  it('[guard] an unmatched collection is denied even to a superadmin', async () => {
    await assertFails(setDoc(doc(as(SUPERADMIN), 'somethingNew', 'x'), { a: 1 }));
  });
});
