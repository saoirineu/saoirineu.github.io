import type { User } from 'firebase/auth';

import { isValidFiscalCode } from '../../lib/fiscalCode';
import type { MemberRecord } from '../../lib/members';
import { MAX_DOCTRINE_ROLES, resolveCitizenshipCodes } from '../../lib/profileCatalog';
import type { PreferredCommunicationEmail, UserProfile } from '../../lib/users';
import type { ChurchInfo } from '../../lib/works';

export type ProfileFormState = {
  displayName: string;
  email: string;
  email2: string;
  preferredCommunicationEmail: PreferredCommunicationEmail;
  phone: string;
  mobile: string;
  avatarUrl: string;
  isItalian: boolean;
  privacyConsent: string;
  declarationConsent: string;
  memberId: string;
  surname: string;
  firstName: string;
  fullName: string;
  fiscalCode: string;
  idType: string;
  idTypeOther: string;
  sex: string;
  birthDate: string;
  birthPlace: string;
  birthPlaceCode: string;
  birthProvince: string;
  birthProvinceCode: string;
  birthCountry: string;
  birthCountryCode: string;
  citizenship: string;
  citizenshipCountryCodes: string[];
  nationality: string;
  address: string;
  postalCode: string;
  city: string;
  state: string;
  province: string;
  region: string;
  country: string;
  countryCode: string;
  profession: string;
  memberCode: string;
  memberStatus: string;
  group: string;
  category: string;
  cardNumber: string;
  cardExpiry: string;
  referenceSeat: string;
  originSociety: string;
  registrationRequestDate: string;
  registrationDate: string;
  renewalDate: string;
  cancellationDate: string;
  hasParticipatedInSantoDaimeWork: boolean;
  firstWorkDate: string;
  firstWorkChurchId: string;
  firstWorkChurchName: string;
  identityDocumentPrimaryName: string;
  identityDocumentPrimaryPath: string;
  identityDocumentSecondaryName: string;
  identityDocumentSecondaryPath: string;
  membershipFeeAmount: string;
  currentChurchId: string;
  currentChurchName: string;
  originChurchName: string;
  isInitiated: boolean;
  initiationDate: string;
  initiationVenue: string;
  initiationChurchId: string;
  initiationChurchName: string;
  initiatorName: string;
  initiatedWith: string;
  isSponsor: boolean;
  sponsorChurchIds: string[];
  sponsorChurchesText: string;
  doctrineRoles: string[];
  doctrineRoleDraft: string;
  doctrineRolesText: string;
  observations: string;
};

export type ProfileFormFieldSetter = <K extends keyof ProfileFormState>(
  field: K,
  value: ProfileFormState[K]
) => void;

export const initialProfileForm: ProfileFormState = {
  displayName: '',
  email: '',
  email2: '',
  preferredCommunicationEmail: 'login',
  phone: '',
  mobile: '',
  avatarUrl: '',
  isItalian: true,
  privacyConsent: '',
  declarationConsent: '',
  memberId: '',
  surname: '',
  firstName: '',
  fullName: '',
  fiscalCode: '',
  idType: '',
  idTypeOther: '',
  sex: '',
  birthDate: '',
  birthPlace: '',
  birthPlaceCode: '',
  birthProvince: '',
  birthProvinceCode: '',
  birthCountry: '',
  birthCountryCode: '',
  citizenship: '',
  citizenshipCountryCodes: [],
  nationality: '',
  address: '',
  postalCode: '',
  city: '',
  state: '',
  province: '',
  region: '',
  country: '',
  countryCode: '',
  profession: '',
  memberCode: '',
  memberStatus: '',
  group: '',
  category: '',
  cardNumber: '',
  cardExpiry: '',
  referenceSeat: '',
  originSociety: '',
  registrationRequestDate: '',
  registrationDate: '',
  renewalDate: '',
  cancellationDate: '',
  hasParticipatedInSantoDaimeWork: false,
  firstWorkDate: '',
  firstWorkChurchId: '',
  firstWorkChurchName: '',
  identityDocumentPrimaryName: '',
  identityDocumentPrimaryPath: '',
  identityDocumentSecondaryName: '',
  identityDocumentSecondaryPath: '',
  membershipFeeAmount: '',
  currentChurchId: '',
  currentChurchName: '',
  originChurchName: '',
  isInitiated: false,
  initiationDate: '',
  initiationVenue: '',
  initiationChurchId: '',
  initiationChurchName: '',
  initiatorName: '',
  initiatedWith: '',
  isSponsor: false,
  sponsorChurchIds: [],
  sponsorChurchesText: '',
  doctrineRoles: [],
  doctrineRoleDraft: '',
  doctrineRolesText: '',
  observations: ''
};

function splitCommaValues(value: string) {
  return value
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

function hasText(value: string | null | undefined) {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizeBirthSex(value: string | null | undefined) {
  const normalized = (value ?? '').trim().toLowerCase();
  if (normalized === 'm' || normalized === 'male' || normalized === 'maschio' || normalized === 'masculino') return 'M';
  if (normalized === 'f' || normalized === 'female' || normalized === 'femmina' || normalized === 'feminino') return 'F';
  return '';
}

export const PROFILE_BIRTH_DATE_PICKER_START = '2000-01-01';

export function isValidOptionalEmail(value: string) {
  const email = value.trim();
  return email.length === 0 || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function avatarFallback(name?: string, email?: string) {
  const base = name || email || '?';
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(base)}&background=1e293b&color=fff`;
}

/** Text fields the ICEFLU form requires, depending on the Italian / non-Italian variant. */
const REQUIRED_TEXT_FIELDS_COMMON: Array<keyof ProfileFormState> = [
  'firstName', 'surname', 'birthDate', 'birthCountry', 'birthProvince', 'citizenship', 'fiscalCode',
  'address', 'postalCode', 'city', 'province', 'country', 'email', 'profession'
];

/**
 * The required fields for the current variant. Everything on the ICEFLU form is
 * mandatory except the optional second identity-document image (the back), which
 * is never in this list.
 */
export function requiredProfileTextFields(isItalian: boolean): Array<keyof ProfileFormState> {
  return [
    ...REQUIRED_TEXT_FIELDS_COMMON,
    'mobile',
    // Italians give a codice fiscale; everyone else gives an ID document, which
    // needs its type alongside the number.
    ...(isItalian ? (['sex', 'birthPlace'] as Array<keyof ProfileFormState>) : (['idType'] as Array<keyof ProfileFormState>))
  ];
}

export const ID_TYPES = ['passport', 'idCard', 'other'] as const;

/** Required fields still missing a value (text fields + the primary identity document). */
export function missingRequiredProfileFields(form: ProfileFormState, hasSelectedIdentityDocument = false): string[] {
  const missing: string[] = requiredProfileTextFields(form.isItalian).filter(field => !hasText(form[field] as string));
  if (form.isItalian && !normalizeBirthSex(form.sex) && !missing.includes('sex')) {
    missing.push('sex');
  }
  if (!isValidOptionalEmail(form.email2)) {
    missing.push('email2');
  }
  // Only the Italian codice fiscale has a fixed shape. Non-Italians type an ID
  // document number, which follows no format this form can know. An empty value
  // is already reported by the required-field pass above.
  if (form.isItalian && hasText(form.fiscalCode) && !isValidFiscalCode(form.fiscalCode)) {
    missing.push('fiscalCode');
  }
  // "Other" is only meaningful once the user says what the document is.
  if (!form.isItalian && form.idType === 'other' && !hasText(form.idTypeOther)) {
    missing.push('idTypeOther');
  }
  if (!hasText(form.identityDocumentPrimaryPath) && !hasSelectedIdentityDocument) {
    missing.push('identityDocumentPrimary');
  }
  // Privacy and Declaration must be explicitly agreed to (not just answered).
  // Non-Italians are not shown the Declaration, so it is not asked of them.
  if (form.privacyConsent !== 'agree') missing.push('privacyConsent');
  if (form.isItalian && form.declarationConsent !== 'agree') missing.push('declarationConsent');
  return missing;
}

export function isProfileFormReadyForApproval(form: ProfileFormState, hasSelectedIdentityDocument = false) {
  return missingRequiredProfileFields(form, hasSelectedIdentityDocument).length === 0;
}

/** All the auth account contributes to the form: the rest comes from the profile. */
type ProfileFormAuthUser = Pick<User, 'displayName' | 'email'>;

export function buildProfileForm(user: ProfileFormAuthUser, profile?: UserProfile | null): ProfileFormState {
  const preferredCommunicationEmail = profile?.preferredCommunicationEmail === 'secondary' && profile.email2 && isValidOptionalEmail(profile.email2)
    ? 'secondary'
    : 'login';
  const hasParticipatedInSantoDaimeWork = profile?.hasParticipatedInSantoDaimeWork
    ?? Boolean(profile?.firstWorkDate || profile?.firstWorkChurchId || profile?.firstWorkChurchName);

  return {
    displayName: profile?.displayName || user.displayName || '',
    email: user.email || profile?.email || '',
    email2: profile?.email2 || '',
    preferredCommunicationEmail,
    phone: profile?.phone || '',
    mobile: profile?.mobile || '',
    avatarUrl: profile?.avatarUrl || '',
    isItalian: profile?.isItalian ?? true,
    privacyConsent: profile?.privacyConsent || '',
    declarationConsent: profile?.declarationConsent || '',
    memberId: profile?.memberId || '',
    surname: profile?.surname || '',
    firstName: profile?.firstName || '',
    fullName: profile?.fullName || '',
    fiscalCode: profile?.fiscalCode || '',
    idType: profile?.idType || '',
    idTypeOther: profile?.idTypeOther || '',
    sex: normalizeBirthSex(profile?.sex),
    birthDate: profile?.birthDate || '',
    birthPlace: profile?.birthPlace || '',
    birthPlaceCode: profile?.birthPlaceCode || '',
    birthProvince: profile?.birthProvince || '',
    birthProvinceCode: profile?.birthProvinceCode || '',
    birthCountry: profile?.birthCountry || '',
    birthCountryCode: profile?.birthCountryCode || '',
    citizenship: profile?.citizenship || '',
    // Profiles imported from the member registry hold citizenship as free text
    // with no codes; resolve it so the selector shows a real chip rather than a
    // stray "current citizenship" line the user cannot act on.
    citizenshipCountryCodes: profile?.citizenshipCountryCodes?.length
      ? profile.citizenshipCountryCodes
      : resolveCitizenshipCodes(profile?.citizenship ?? ''),
    nationality: profile?.nationality || '',
    address: profile?.address || '',
    postalCode: profile?.postalCode || '',
    city: profile?.city || '',
    state: profile?.state || '',
    province: profile?.province || '',
    region: profile?.region || '',
    country: profile?.country || '',
    countryCode: profile?.countryCode || '',
    profession: profile?.profession || '',
    memberCode: profile?.memberCode || '',
    memberStatus: profile?.memberStatus || '',
    group: profile?.group || '',
    category: profile?.category || '',
    cardNumber: profile?.cardNumber || '',
    cardExpiry: profile?.cardExpiry || '',
    referenceSeat: profile?.referenceSeat || '',
    originSociety: profile?.originSociety || '',
    registrationRequestDate: profile?.registrationRequestDate || '',
    registrationDate: profile?.registrationDate || '',
    renewalDate: profile?.renewalDate || '',
    cancellationDate: profile?.cancellationDate || '',
    hasParticipatedInSantoDaimeWork,
    firstWorkDate: hasParticipatedInSantoDaimeWork ? profile?.firstWorkDate || '' : '',
    firstWorkChurchId: hasParticipatedInSantoDaimeWork ? profile?.firstWorkChurchId || '' : '',
    firstWorkChurchName: hasParticipatedInSantoDaimeWork ? profile?.firstWorkChurchName || '' : '',
    identityDocumentPrimaryName: profile?.identityDocumentPrimaryName || '',
    identityDocumentPrimaryPath: profile?.identityDocumentPrimaryPath || '',
    identityDocumentSecondaryName: profile?.identityDocumentSecondaryName || '',
    identityDocumentSecondaryPath: profile?.identityDocumentSecondaryPath || '',
    membershipFeeAmount: profile?.membershipFeeAmount || '',
    currentChurchId: profile?.currentChurchId || '',
    currentChurchName: profile?.currentChurchName || '',
    originChurchName: profile?.originChurchName || '',
    isInitiated: profile?.isInitiated || false,
    initiationDate: profile?.initiationDate || '',
    initiationVenue: profile?.initiationVenue || '',
    initiationChurchId: profile?.initiationChurchId || '',
    initiationChurchName: profile?.initiationChurchName || '',
    initiatorName: profile?.initiatorName || '',
    initiatedWith: profile?.initiatedWith || '',
    isSponsor: profile?.isSponsor || false,
    sponsorChurchIds: profile?.sponsorChurchIds || [],
    sponsorChurchesText: profile?.sponsorChurchNames?.join(', ') || '',
    doctrineRoles: profile?.doctrineRoles || [],
    doctrineRoleDraft: '',
    doctrineRolesText: profile?.doctrineRoles?.join(', ') || '',
    observations: profile?.observations || ''
  };
}

/**
 * The saved profile of somebody else, rebuilt as a form: what an administrator
 * reads when reviewing an application. Nobody is signed in as this person, so
 * the stored document is the whole truth — no auth account to fall back on.
 */
export function buildProfileFormFromProfile(profile: UserProfile): ProfileFormState {
  return buildProfileForm({ displayName: profile.displayName ?? null, email: profile.email ?? null }, profile);
}

/** Member registry fields copied into the form when the matching form field is empty. */
const MEMBER_PREFILL_FIELDS = [
  'surname', 'firstName', 'fullName', 'fiscalCode', 'sex', 'birthDate',
  'birthPlace', 'birthProvince', 'birthCountry', 'citizenship', 'nationality',
  'address', 'postalCode', 'city', 'province', 'region', 'country',
  'profession', 'memberCode', 'memberStatus', 'group', 'category',
  'cardNumber', 'cardExpiry', 'referenceSeat', 'originSociety',
  'registrationRequestDate', 'registrationDate', 'renewalDate',
  'cancellationDate', 'firstWorkDate', 'email2', 'phone', 'mobile'
] as const;

/**
 * Prefill empty form fields from the member ("socio") record tied to the
 * user's email and remember the link via memberId. Values already in the form
 * (saved profile or user edits) always win — the member record only fills gaps,
 * so the user remains free to change everything. A field the person emptied is
 * not a gap: the saved profile holds it as '' (see emptiedFields).
 */
export function applyMemberPrefill(form: ProfileFormState, member: MemberRecord, saved?: UserProfile | null): ProfileFormState {
  const wasAlreadyLinked = Boolean(form.memberId);
  const next: ProfileFormState = { ...form, memberId: member.id };
  for (const field of MEMBER_PREFILL_FIELDS) {
    if (field === 'firstWorkDate' && wasAlreadyLinked && !next.hasParticipatedInSantoDaimeWork) continue;
    if (saved?.[field] === '') continue;
    if (!next[field]) next[field] = field === 'sex' ? normalizeBirthSex(member[field]) : member[field] ?? '';
  }
  // The registry stores citizenship as free text ("Italiana"); resolve it to
  // codes so it lands in the selector instead of beside it.
  if (next.citizenship && !next.citizenshipCountryCodes.length) {
    next.citizenshipCountryCodes = resolveCitizenshipCodes(next.citizenship);
  }
  if (!next.email) next.email = member.email ?? '';
  if (!next.displayName) {
    next.displayName = member.fullName || [member.surname, member.firstName].filter(Boolean).join(' ');
  }
  if (!wasAlreadyLinked && (next.firstWorkDate || next.firstWorkChurchId || next.firstWorkChurchName)) {
    next.hasParticipatedInSantoDaimeWork = true;
  }
  return next;
}

/**
 * Last-resort enrichment from the auth provider (e.g. Google gives the full
 * name and sometimes a phone number). Applied after the member prefill, so
 * registry data wins over provider data and saved data, emptied fields included,
 * wins over both.
 */
export function applyAuthFallback(form: ProfileFormState, user: User, saved?: UserProfile | null): ProfileFormState {
  const next = { ...form };
  if (!next.displayName && user.displayName) next.displayName = user.displayName;
  if (!next.email && user.email) next.email = user.email;
  if (!next.fullName && user.displayName) next.fullName = user.displayName;
  if (!next.mobile && user.phoneNumber && saved?.mobile !== '') next.mobile = user.phoneNumber;
  return next;
}

/** Text the page lets the person empty, apart from what upsertUser() already removes. */
const EMPTIABLE_FIELDS = [
  'displayName', 'fullName', 'firstName', 'surname', 'email2', 'phone', 'mobile', 'avatarUrl',
  'fiscalCode', 'idType', 'idTypeOther', 'sex', 'birthDate', 'birthPlace', 'birthProvince', 'birthCountry',
  'citizenship', 'address', 'postalCode', 'city', 'province', 'country', 'profession', 'observations',
  'initiationDate', 'initiationChurchId', 'initiationChurchName', 'initiatorName'
] as const satisfies readonly (keyof ProfileFormState & keyof UserProfile)[];

/**
 * The fields the person emptied since the form opened, as ''. They are saved that way rather
 * than deleted, because the member registry fills whatever a profile lacks, here and at every
 * login. A field that was already empty is left out: the profile may not have loaded, or may
 * hold something the form cannot show.
 */
function emptiedFields(opened: ProfileFormState, form: ProfileFormState): Partial<UserProfile> {
  return Object.fromEntries(
    EMPTIABLE_FIELDS.filter(field => hasText(opened[field]) && !hasText(form[field])).map(field => [field, ''])
  );
}

/** What a save writes. `opened` is the form before the person's edits, to tell what they emptied. */
export function buildUserPayload(user: User, form: ProfileFormState, opened: ProfileFormState = form): Partial<UserProfile> {
  const isInitiated = form.isInitiated;
  const uniqueDoctrineRoles = Array.from(new Set([
    ...form.doctrineRoles,
    ...splitCommaValues(form.doctrineRolesText)
  ].map(role => role.trim()).filter(Boolean))).slice(0, MAX_DOCTRINE_ROLES);
  const secondaryEmail = form.email2.trim();
  const acceptedSecondaryEmail = secondaryEmail && isValidOptionalEmail(secondaryEmail) ? secondaryEmail : '';
  const preferredCommunicationEmail = form.preferredCommunicationEmail === 'secondary' && acceptedSecondaryEmail
    ? 'secondary'
    : 'login';
  const sex = normalizeBirthSex(form.sex);
  const hasParticipatedInSantoDaimeWork = form.hasParticipatedInSantoDaimeWork;

  return {
    uid: user.uid,
    displayName: form.displayName || undefined,
    email: user.email || form.email || undefined,
    email2: acceptedSecondaryEmail || undefined,
    preferredCommunicationEmail,
    phone: form.phone || undefined,
    mobile: form.mobile || undefined,
    avatarUrl: form.avatarUrl || undefined,
    isItalian: form.isItalian,
    privacyConsent: form.privacyConsent || undefined,
    // Only the Italian variant shows the Declaration.
    declarationConsent: form.isItalian ? form.declarationConsent || undefined : undefined,
    memberId: form.memberId || undefined,
    surname: form.surname || undefined,
    firstName: form.firstName || undefined,
    fullName: form.fullName || undefined,
    fiscalCode: form.fiscalCode || undefined,
    // The ID document type only applies to the non-Italian variant, where the
    // fiscal-code field holds a passport / ID card number instead.
    idType: form.isItalian ? undefined : form.idType || undefined,
    idTypeOther: !form.isItalian && form.idType === 'other' ? form.idTypeOther || undefined : undefined,
    sex: sex || undefined,
    gender: undefined,
    genderSelfDescription: undefined,
    birthDate: form.birthDate || undefined,
    birthPlace: form.birthPlace || undefined,
    birthPlaceCode: form.birthPlaceCode || undefined,
    birthProvince: form.birthProvince || undefined,
    birthProvinceCode: form.birthProvinceCode || undefined,
    birthCountry: form.birthCountry || undefined,
    birthCountryCode: form.birthCountryCode || undefined,
    citizenship: form.citizenship || undefined,
    citizenshipCountryCodes: form.citizenshipCountryCodes.length ? form.citizenshipCountryCodes : undefined,
    nationality: form.nationality || undefined,
    address: form.address || undefined,
    postalCode: form.postalCode || undefined,
    city: form.city || undefined,
    state: form.state || undefined,
    province: form.province || undefined,
    region: form.region || undefined,
    country: form.country || undefined,
    countryCode: form.countryCode || undefined,
    profession: form.profession || undefined,
    memberCode: form.memberCode || undefined,
    memberStatus: form.memberStatus || undefined,
    group: form.group || undefined,
    category: form.category || undefined,
    cardNumber: form.cardNumber || undefined,
    cardExpiry: form.cardExpiry || undefined,
    referenceSeat: form.referenceSeat || undefined,
    originSociety: form.originSociety || undefined,
    registrationRequestDate: form.registrationRequestDate || undefined,
    registrationDate: form.registrationDate || undefined,
    renewalDate: form.renewalDate || undefined,
    cancellationDate: form.cancellationDate || undefined,
    hasParticipatedInSantoDaimeWork,
    firstWorkDate: hasParticipatedInSantoDaimeWork ? form.firstWorkDate || undefined : undefined,
    firstWorkChurchId: hasParticipatedInSantoDaimeWork ? form.firstWorkChurchId || undefined : undefined,
    firstWorkChurchName: hasParticipatedInSantoDaimeWork ? form.firstWorkChurchName || undefined : undefined,
    identityDocumentPrimaryName: form.identityDocumentPrimaryName || undefined,
    identityDocumentPrimaryPath: form.identityDocumentPrimaryPath || undefined,
    identityDocumentSecondaryName: form.identityDocumentSecondaryName || undefined,
    identityDocumentSecondaryPath: form.identityDocumentSecondaryPath || undefined,
    membershipFeeAmount: form.membershipFeeAmount || undefined,
    currentChurchId: form.currentChurchId || undefined,
    currentChurchName: form.currentChurchName || undefined,
    originChurchName: form.originChurchName || undefined,
    isInitiated,
    initiationDate: isInitiated ? form.initiationDate || undefined : undefined,
    initiationVenue: isInitiated ? form.initiationVenue || undefined : undefined,
    initiationChurchId: isInitiated ? form.initiationChurchId || undefined : undefined,
    initiationChurchName: isInitiated ? form.initiationChurchName || undefined : undefined,
    initiatorName: isInitiated ? form.initiatorName || undefined : undefined,
    initiatedWith: isInitiated ? form.initiatedWith || undefined : undefined,
    isSponsor: false,
    sponsorChurchIds: undefined,
    sponsorChurchNames: undefined,
    doctrineRoles: uniqueDoctrineRoles.length ? uniqueDoctrineRoles : undefined,
    observations: form.observations || undefined,
    ...emptiedFields(opened, form)
  };
}

/**
 * Names to suggest for "who initiated me": the leaders in the churches list, which everyone may
 * read, with the leader of the church chosen for the Fardamento first.
 */
export function initiatorSuggestions(
  churches: readonly Pick<ChurchInfo, 'id' | 'leaderName'>[] | undefined,
  initiationChurchId: string
): string[] {
  const leaders = (churches ?? [])
    .map(({ id, leaderName }) => ({ name: leaderName?.trim() ?? '', isOfChurch: id === initiationChurchId }))
    .filter(leader => leader.name)
    .sort((a, b) => Number(b.isOfChurch) - Number(a.isOfChurch) || a.name.localeCompare(b.name));
  return Array.from(new Set(leaders.map(leader => leader.name)));
}
