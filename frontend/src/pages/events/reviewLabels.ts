import type { EventMembership } from '../../lib/events';
import type { SiteLocale } from '../../lib/siteLocale';

/**
 * What the leader's and the payment review pages call the room type and the answer to the
 * membership question (events with room types and contributions by membership, 2026-12-14),
 * in the third person the reviewer reads.
 */
export type RegistrationReviewLabels = {
  room: string;
  membership: string;
  memberships: Record<EventMembership, string>;
  lodging: string;
  meals: string;
};

export const registrationReviewLabelsByLocale: Record<SiteLocale, RegistrationReviewLabels> = {
  pt: {
    room: 'Tipo de quarto',
    membership: 'Vínculo com a ICEFLU',
    memberships: { 'iceflu-italia': 'Membro da ICEFLU Itália', 'iceflu-foreign': 'Membro ICEFLU de uma igreja no exterior', none: 'Não é membro ICEFLU' },
    lodging: 'Hospedagem',
    meals: 'Alimentação'
  },
  en: {
    room: 'Room type',
    membership: 'ICEFLU membership',
    memberships: { 'iceflu-italia': 'Member of ICEFLU Italia', 'iceflu-foreign': 'ICEFLU member of a church abroad', none: 'Not an ICEFLU member' },
    lodging: 'Lodging',
    meals: 'Meals'
  },
  es: {
    room: 'Tipo de habitación',
    membership: 'Vínculo con ICEFLU',
    memberships: { 'iceflu-italia': 'Miembro de ICEFLU Italia', 'iceflu-foreign': 'Miembro ICEFLU de una iglesia en el extranjero', none: 'No es miembro ICEFLU' },
    lodging: 'Alojamiento',
    meals: 'Comidas'
  },
  it: {
    room: 'Tipologia di camera',
    membership: 'Appartenenza a ICEFLU',
    memberships: { 'iceflu-italia': 'Membro ICEFLU Italia', 'iceflu-foreign': 'Membro ICEFLU di una chiesa estera', none: 'Non membro ICEFLU' },
    lodging: 'Alloggio',
    meals: 'Alimentazione'
  }
};
