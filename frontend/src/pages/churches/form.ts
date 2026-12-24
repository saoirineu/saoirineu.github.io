import { churchCategory, type ChurchCategory } from '../../lib/icefluQuota';
import type { ChurchInfo, ChurchInput, Work } from '../../lib/works';
import type { UserProfile } from '../../lib/users';

export type ChurchFormState = {
  name: string;
  city: string;
  state: string;
  country: string;
  /** ICEFLU is the default. A non-ICEFLU church names its line in `lineage`. */
  category: ChurchCategory;
  lineage: string;
  leaderName: string;
  leaderEmail: string;
  churchEmail: string;
  observations: string;
  lat: string;
  lng: string;
};

export type ChurchUsageStats = {
  worksResponsible: number;
  membersCurrentChurch: number;
  membersInitiationChurch: number;
};

export const emptyChurchUsageStats: ChurchUsageStats = {
  worksResponsible: 0,
  membersCurrentChurch: 0,
  membersInitiationChurch: 0
};

export const ICEFLU_LINEAGE = 'ICEFLU';


export const initialChurchForm: ChurchFormState = {
  name: '',
  city: '',
  state: '',
  country: '',
  category: 'iceflu',
  lineage: '',
  leaderName: '',
  leaderEmail: '',
  churchEmail: '',
  observations: '',
  lat: '',
  lng: ''
};

function incrementUsage(map: Map<string, ChurchUsageStats>, id: string, field: keyof ChurchUsageStats) {
  const current = map.get(id) ?? { ...emptyChurchUsageStats };
  current[field] += 1;
  map.set(id, current);
}

/**
 * The coordinates as typed. An emptied one is there but undefined, and updateChurch() removes
 * it; text that is not a number is left out, so that the saved one stays.
 */
function coordinates(form: ChurchFormState): Pick<ChurchInput, 'lat' | 'lng'> {
  const typed: Pick<ChurchInput, 'lat' | 'lng'> = {};
  for (const key of ['lat', 'lng'] as const) {
    const text = form[key].trim();
    if (!text) typed[key] = undefined;
    else if (Number.isFinite(Number(text))) typed[key] = Number(text);
  }
  return typed;
}

export function buildChurchPayload(form: ChurchFormState): ChurchInput {
  return {
    name: form.name.trim(),
    city: form.city.trim() || undefined,
    state: form.state.trim() || undefined,
    country: form.country.trim() || undefined,
    // The category decides the quotas; the line stays for display and older readers.
    lineage: form.category === 'iceflu' ? ICEFLU_LINEAGE : form.category === 'other' ? form.lineage.trim() || undefined : undefined,
    category: form.category,
    leaderName: form.leaderName.trim() || undefined,
    leaderEmail: form.leaderEmail.trim() || undefined,
    churchEmail: form.churchEmail.trim() || undefined,
    observations: form.observations.trim() || undefined,
    ...coordinates(form)
  };
}

export function prefillChurchForm(church: ChurchInfo): ChurchFormState {
  // A church saved before categories opens with the one its line implies.
  const category = churchCategory(church);
  return {
    name: church.name,
    city: church.city ?? '',
    state: church.state ?? '',
    country: church.country ?? '',
    category,
    lineage: category === 'other' ? church.lineage ?? '' : '',
    leaderName: church.leaderName ?? '',
    leaderEmail: church.leaderEmail ?? '',
    churchEmail: church.churchEmail ?? '',
    observations: church.observations ?? '',
    lat: church.lat?.toString() ?? '',
    lng: church.lng?.toString() ?? ''
  };
}

export function sortChurches(churches: ChurchInfo[]) {
  return churches.slice().sort((left, right) => left.name.localeCompare(right.name));
}

export function buildChurchUsageMap(works: Pick<Work, 'churchId'>[], users: UserProfile[]) {
  const map = new Map<string, ChurchUsageStats>();

  works.forEach(work => {
    if (work.churchId) {
      incrementUsage(map, work.churchId, 'worksResponsible');
    }
  });

  users.forEach(user => {
    if (user.currentChurchId) {
      incrementUsage(map, user.currentChurchId, 'membersCurrentChurch');
    }

    if (user.initiationChurchId) {
      incrementUsage(map, user.initiationChurchId, 'membersInitiationChurch');
    }
  });

  return map;
}
