import type { User } from 'firebase/auth';
import { describe, expect, it } from 'vitest';

import type { MemberRecord } from '../../lib/members';
import {
  applyAuthFallback,
  applyMemberPrefill,
  avatarFallback,
  buildProfileForm,
  buildProfileFormFromProfile,
  buildUserPayload,
  initialProfileForm,
  initiatorSuggestions,
  isProfileFormReadyForApproval,
  isValidOptionalEmail
} from './form';

const user = {
  uid: 'user-1',
  displayName: 'Nome Auth',
  email: 'auth@example.com'
} as User;

function makeMember(overrides: Partial<MemberRecord> = {}): MemberRecord {
  return {
    id: 'CF1',
    sources: [{ file: 'complete', code: '1', line: 2 }],
    conflicts: {},
    superseeded: {},
    reviewReasons: [],
    possibleDuplicateIds: [],
    needsReview: false,
    ...overrides
  };
}

describe('profile form helpers', () => {
  it('builds form state preferring stored profile values', () => {
    const form = buildProfileForm(user, {
      uid: 'user-1',
      displayName: 'Nome Perfil',
      email: 'perfil@example.com',
      email2: 'secondary@example.com',
      preferredCommunicationEmail: 'secondary',
      firstName: 'Maria',
      surname: 'Rossi',
      fiscalCode: 'RSSMRA85M01H501Q',
      identityDocumentPrimaryName: 'id.pdf',
      identityDocumentPrimaryPath: 'users/user-1/id.pdf',
      birthDate: '1980-01-02',
      birthCountry: 'Italy',
      birthCountryCode: 'IT',
      birthProvince: 'Roma',
      birthProvinceCode: 'RM',
      address: 'Via Roma 1',
      currentChurchId: 'igreja-1',
      currentChurchName: 'Igreja Atual',
      firstWorkDate: '2023-06-24',
      firstWorkChurchId: 'igreja-primeiro-trabalho',
      firstWorkChurchName: 'Céu da Neve',
      sponsorChurchIds: ['i1'],
      sponsorChurchNames: ['Igreja Madrinha'],
      doctrineRoles: ['fiscal', 'apoio']
    });

    expect(form.displayName).toBe('Nome Perfil');
    expect(form.email).toBe('auth@example.com');
    expect(form.email2).toBe('secondary@example.com');
    expect(form.preferredCommunicationEmail).toBe('secondary');
    expect(form.firstName).toBe('Maria');
    expect(form.fiscalCode).toBe('RSSMRA85M01H501Q');
    expect(form.identityDocumentPrimaryPath).toBe('users/user-1/id.pdf');
    expect(form.address).toBe('Via Roma 1');
    expect(form.currentChurchName).toBe('Igreja Atual');
    expect(form.hasParticipatedInSantoDaimeWork).toBe(true);
    expect(form.firstWorkDate).toBe('2023-06-24');
    expect(form.firstWorkChurchName).toBe('Céu da Neve');
    expect(form.sponsorChurchesText).toBe('Igreja Madrinha');
    expect(form.doctrineRolesText).toBe('fiscal, apoio');
  });

  it('builds payload respecting initiation and sponsor rules', () => {
    const payload = buildUserPayload(user, {
      ...initialProfileForm,
      displayName: 'Nome Form',
      email: 'typed@example.com',
      email2: 'secondary@example.com',
      preferredCommunicationEmail: 'secondary',
      firstName: 'Maria',
      surname: 'Rossi',
      fiscalCode: 'RSSMRA85M01H501Q',
      identityDocumentPrimaryName: 'id.pdf',
      identityDocumentPrimaryPath: 'users/user-1/id.pdf',
      birthDate: '1980-01-02',
      birthCountry: 'Italy',
      birthCountryCode: 'IT',
      birthProvince: 'Roma',
      birthProvinceCode: 'RM',
      address: 'Via Roma 1',
      postalCode: '00100',
      city: 'Roma',
      province: 'RM',
      profession: 'Insegnante',
      isInitiated: true,
      hasParticipatedInSantoDaimeWork: true,
      firstWorkDate: '2023-06-24',
      firstWorkChurchId: 'igreja-primeiro-trabalho',
      firstWorkChurchName: 'Céu da Neve',
      initiationDate: '2020-01-01',
      initiationChurchId: 'igreja-farda',
      isSponsor: true,
      sponsorChurchIds: ['i1', ''],
      sponsorChurchesText: 'Igreja 1, Igreja 2',
      doctrineRolesText: 'fiscal, apoio',
      observations: 'Observacao'
    });

    expect(payload.uid).toBe('user-1');
    expect(payload.email).toBe('auth@example.com');
    expect(payload.email2).toBe('secondary@example.com');
    expect(payload.preferredCommunicationEmail).toBe('secondary');
    expect(payload.firstName).toBe('Maria');
    expect(payload.fiscalCode).toBe('RSSMRA85M01H501Q');
    expect(payload.gender).toBeUndefined();
    expect(payload.genderSelfDescription).toBeUndefined();
    expect(payload.birthCountryCode).toBe('IT');
    expect(payload.birthProvinceCode).toBe('RM');
    expect(payload.identityDocumentPrimaryPath).toBe('users/user-1/id.pdf');
    expect(payload.address).toBe('Via Roma 1');
    expect(payload.province).toBe('RM');
    expect(payload.hasParticipatedInSantoDaimeWork).toBe(true);
    expect(payload.firstWorkDate).toBe('2023-06-24');
    expect(payload.firstWorkChurchId).toBe('igreja-primeiro-trabalho');
    expect(payload.firstWorkChurchName).toBe('Céu da Neve');
    expect(payload.isInitiated).toBe(true);
    expect(payload.isSponsor).toBe(false);
    expect(payload.sponsorChurchIds).toBeUndefined();
    expect(payload.sponsorChurchNames).toBeUndefined();
    expect(payload.doctrineRoles).toEqual(['fiscal', 'apoio']);
  });

  it('drops dependent fields when user is not initiated', () => {
    const payload = buildUserPayload(user, {
      ...initialProfileForm,
      isSponsor: true,
      sponsorChurchIds: ['i1'],
      sponsorChurchesText: 'Igreja 1'
    });

    expect(payload.isInitiated).toBe(false);
    expect(payload.isSponsor).toBe(false);
    expect(payload.sponsorChurchIds).toBeUndefined();
    expect(payload.sponsorChurchNames).toBeUndefined();
  });

  it('falls back to login email as preferred when secondary email is empty', () => {
    const payload = buildUserPayload(user, {
      ...initialProfileForm,
      preferredCommunicationEmail: 'secondary'
    });

    expect(payload.email2).toBeUndefined();
    expect(payload.preferredCommunicationEmail).toBe('login');

    const form = buildProfileForm(user, {
      uid: 'user-1',
      email2: 'not-an-email',
      preferredCommunicationEmail: 'secondary'
    });

    expect(form.preferredCommunicationEmail).toBe('login');
  });

  it('clears legacy gender fields from the profile payload', () => {
    const payload = buildUserPayload(user, {
      ...initialProfileForm
    });

    expect(payload.gender).toBeUndefined();
    expect(payload.genderSelfDescription).toBeUndefined();
  });

  it('clears first work details when the user has never attended a Santo Daime work', () => {
    const payload = buildUserPayload(user, {
      ...initialProfileForm,
      hasParticipatedInSantoDaimeWork: false,
      firstWorkDate: '2023-06-24',
      firstWorkChurchId: 'igreja-primeiro-trabalho',
      firstWorkChurchName: 'Céu da Neve'
    });

    expect(payload.hasParticipatedInSantoDaimeWork).toBe(false);
    expect(payload.firstWorkDate).toBeUndefined();
    expect(payload.firstWorkChurchId).toBeUndefined();
    expect(payload.firstWorkChurchName).toBeUndefined();
  });

  it('accepts empty or valid secondary email only', () => {
    expect(isValidOptionalEmail('')).toBe(true);
    expect(isValidOptionalEmail(' secondary@example.com ')).toBe(true);
    expect(isValidOptionalEmail('not-an-email')).toBe(false);
    expect(isValidOptionalEmail('person@example')).toBe(false);

    const payload = buildUserPayload(user, {
      ...initialProfileForm,
      email2: 'not-an-email',
      preferredCommunicationEmail: 'secondary'
    });

    expect(payload.email2).toBeUndefined();
    expect(payload.preferredCommunicationEmail).toBe('login');
  });

  it('resolves free-text citizenship from the registry into country codes', () => {
    // Registry profiles carry a demonym and no codes; the selector needs codes.
    expect(buildProfileForm(user, { uid: 'user-1', citizenship: 'Italiana' }).citizenshipCountryCodes).toEqual(['IT']);
    expect(buildProfileForm(user, { uid: 'user-1', citizenship: 'italiana, Slovena' }).citizenshipCountryCodes).toEqual(['IT', 'SI']);
    // Stored codes always win over the text.
    expect(
      buildProfileForm(user, { uid: 'user-1', citizenship: 'Italiana', citizenshipCountryCodes: ['BR'] }).citizenshipCountryCodes
    ).toEqual(['BR']);
    // Unparseable text resolves to nothing and stays visible as text.
    expect(buildProfileForm(user, { uid: 'user-1', citizenship: 'no messenger' }).citizenshipCountryCodes).toEqual([]);

    const prefilled = applyMemberPrefill(initialProfileForm, makeMember({ citizenship: 'Brasiliana' }));
    expect(prefilled.citizenshipCountryCodes).toEqual(['BR']);
  });

  it('rebuilds a stored profile as a form without an auth user, for admin review', () => {
    const form = buildProfileFormFromProfile({
      uid: 'other-user',
      displayName: 'Nome Perfil',
      email: 'perfil@example.com',
      isItalian: false,
      idType: 'passport',
      fiscalCode: 'YA1234567',
      citizenship: 'Brasiliana',
      privacyConsent: 'agree',
      declarationConsent: 'agree',
      firstWorkDate: '2023-06-24'
    });

    expect(form.displayName).toBe('Nome Perfil');
    expect(form.email).toBe('perfil@example.com');
    expect(form.isItalian).toBe(false);
    expect(form.idType).toBe('passport');
    expect(form.citizenshipCountryCodes).toEqual(['BR']);
    expect(form.privacyConsent).toBe('agree');
    // Derived answers survive the round trip, so the review shows the same
    // radios the applicant left behind.
    expect(form.hasParticipatedInSantoDaimeWork).toBe(true);
  });

  it('creates avatar fallback url from name or email', () => {
    expect(avatarFallback('Maria Silva')).toContain('Maria%20Silva');
    expect(avatarFallback(undefined, 'mail@example.com')).toContain('mail%40example.com');
  });

  it('requires every ICEFLU field (per nationality), the document, and both consents', () => {
    const italianReady = {
      ...initialProfileForm,
      isItalian: true,
      firstName: 'Maria',
      surname: 'Rossi',
      birthDate: '1980-01-02',
      sex: 'F',
      birthPlace: 'Roma',
      birthProvince: 'Roma',
      birthCountry: 'Italia',
      citizenship: 'Italiana',
      fiscalCode: 'RSSMRA85M01H501Q',
      address: 'Via Roma 1',
      postalCode: '00100',
      city: 'Roma',
      province: 'RM',
      country: 'Italia',
      email: 'maria@example.com',
      mobile: '+39 333 1234567',
      profession: 'Insegnante',
      identityDocumentPrimaryPath: 'users/user-1/id.pdf',
      privacyConsent: 'agree',
      declarationConsent: 'agree'
    };

    expect(isProfileFormReadyForApproval(italianReady)).toBe(true);
    expect(isProfileFormReadyForApproval({ ...italianReady, birthDate: '2001-01-01' })).toBe(true);
    expect(isProfileFormReadyForApproval({ ...italianReady, profession: '' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...italianReady, province: '' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...italianReady, birthProvince: '' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...italianReady, birthCountry: '' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...italianReady, mobile: '' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...italianReady, sex: 'prefer-not-to-say' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...italianReady, email2: 'secondary@example.com' })).toBe(true);
    expect(isProfileFormReadyForApproval({ ...italianReady, email2: 'not-an-email' })).toBe(false);
    // A codice fiscale of the wrong shape blocks approval just like a missing one,
    // but only the shape is checked — the check character is not recomputed.
    expect(isProfileFormReadyForApproval({ ...italianReady, fiscalCode: 'CF123' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...italianReady, fiscalCode: 'RSSMRA85M01H501A' })).toBe(true);
    expect(isProfileFormReadyForApproval({ ...italianReady, fiscalCode: 'rssmra85m01h501q' })).toBe(true);
    // a freshly selected document file stands in for a stored path
    expect(isProfileFormReadyForApproval({ ...italianReady, identityDocumentPrimaryPath: '' }, true)).toBe(true);
    expect(isProfileFormReadyForApproval({ ...italianReady, identityDocumentPrimaryPath: '' })).toBe(false);
    // both consents must be an explicit "agree"
    expect(isProfileFormReadyForApproval({ ...italianReady, privacyConsent: '' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...italianReady, declarationConsent: 'disagree' })).toBe(false);

    // Non-Italian variant: birthCountry + mobile required; sex/birthPlace/province are not.
    // The fiscal-code field holds an ID document number, so it needs a type but
    // no particular format.
    const nonItalianReady = {
      ...italianReady,
      isItalian: false,
      sex: '',
      birthPlace: '',
      province: 'SP',
      birthProvince: 'São Paulo',
      phone: '',
      birthCountry: 'Brasil',
      mobile: '+5511999999999',
      fiscalCode: 'FH123456',
      idType: 'passport'
    };

    expect(isProfileFormReadyForApproval(nonItalianReady)).toBe(true);
    expect(isProfileFormReadyForApproval({ ...nonItalianReady, birthCountry: '' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...nonItalianReady, mobile: '' })).toBe(false);
    // Any document-number format is accepted for non-Italians.
    expect(isProfileFormReadyForApproval({ ...nonItalianReady, fiscalCode: 'AB-99/0011' })).toBe(true);
    expect(isProfileFormReadyForApproval({ ...nonItalianReady, fiscalCode: '' })).toBe(false);
    // The document type is required, and "other" must say which document.
    expect(isProfileFormReadyForApproval({ ...nonItalianReady, idType: '' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...nonItalianReady, idType: 'other' })).toBe(false);
    expect(isProfileFormReadyForApproval({ ...nonItalianReady, idType: 'other', idTypeOther: 'Carteira de motorista' })).toBe(true);
    // Italians are not asked for a document type.
    expect(isProfileFormReadyForApproval({ ...italianReady, idType: '' })).toBe(true);
    // The Declaration is only shown to, and required of, Italians.
    expect(isProfileFormReadyForApproval({ ...nonItalianReady, declarationConsent: '' })).toBe(true);
    expect(isProfileFormReadyForApproval({ ...italianReady, declarationConsent: '' })).toBe(false);
  });

  it('prefills only empty fields from the linked member and records the link', () => {
    const member = makeMember({
      id: 'SRRMRA74E68L219U',
      surname: 'SERRE',
      firstName: 'MARA',
      birthDate: '1974-05-28',
      city: 'VEZZANO SUL CROSTOLO',
      profession: 'CASALINGA',
      email: 'skywalter@eirene.re.it',
      firstWorkDate: '1996-10-01'
    });
    const form = applyMemberPrefill(
      { ...initialProfileForm, city: 'Bologna', email: 'auth@example.com' },
      member
    );

    expect(form.memberId).toBe('SRRMRA74E68L219U');
    expect(form.surname).toBe('SERRE');
    expect(form.firstName).toBe('MARA');
    expect(form.birthDate).toBe('1974-05-28');
    expect(form.hasParticipatedInSantoDaimeWork).toBe(true);
    expect(form.firstWorkDate).toBe('1996-10-01');
    expect(form.city).toBe('Bologna'); // saved/typed values always win
    expect(form.email).toBe('auth@example.com');
    expect(form.displayName).toBe('SERRE MARA');
  });

  it('does not re-enable first work fields from member prefill after a linked user answered never', () => {
    const member = makeMember({
      id: 'SRRMRA74E68L219U',
      surname: 'SERRE',
      firstName: 'MARA',
      firstWorkDate: '1996-10-01'
    });

    const form = applyMemberPrefill(
      {
        ...initialProfileForm,
        memberId: member.id,
        hasParticipatedInSantoDaimeWork: false
      },
      member
    );

    expect(form.hasParticipatedInSantoDaimeWork).toBe(false);
    expect(form.firstWorkDate).toBe('');
  });

  it('falls back to auth provider data only for fields still empty', () => {
    const googleUser = {
      uid: 'user-1',
      displayName: 'Renato Fabbri',
      email: 'renato@example.com',
      phoneNumber: '+39 333 0000000'
    } as User;

    const empty = applyAuthFallback({ ...initialProfileForm }, googleUser);
    expect(empty.fullName).toBe('Renato Fabbri');
    expect(empty.displayName).toBe('Renato Fabbri');
    expect(empty.email).toBe('renato@example.com');
    expect(empty.mobile).toBe('+39 333 0000000');

    // member data applied first wins over the auth provider
    const member = makeMember({ surname: 'FABBRI', firstName: 'RENATO', fullName: 'FABBRI RENATO', mobile: '333111' });
    const prefilled = applyAuthFallback(applyMemberPrefill({ ...initialProfileForm }, member), googleUser);
    expect(prefilled.fullName).toBe('FABBRI RENATO');
    expect(prefilled.mobile).toBe('333111');
  });
});

describe('names suggested for who initiated me', () => {
  const churches = [
    { id: 'a', leaderName: 'Walter' },
    { id: 'b', leaderName: ' Bruna ' },
    { id: 'c' },
    { id: 'd', leaderName: ' ' },
    { id: 'e', leaderName: 'Walter' },
    { id: 'f', leaderName: 'Élcio' }
  ];

  it('are the leaders in the churches list, once each and in order', () => {
    expect(initiatorSuggestions(churches, '')).toEqual(['Bruna', 'Élcio', 'Walter']);
  });

  it('start with the leader of the chosen church, when it names one', () => {
    expect(initiatorSuggestions(churches, 'e')).toEqual(['Walter', 'Bruna', 'Élcio']);
    expect(initiatorSuggestions(churches, 'c')).toEqual(['Bruna', 'Élcio', 'Walter']);
  });

  it('are none until the churches have loaded', () => {
    expect(initiatorSuggestions(undefined, 'a')).toEqual([]);
  });
});
