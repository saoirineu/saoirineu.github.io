// What the reference church's leader (leaderView) and the administration (paymentView) see of
// an event registration beyond its total: the room type and the answer to the membership
// question (events with room types and contributions by membership, requester's note of
// 2026-12-14), the chosen works by name rather than by id, and the event's title. Pure, so
// it is testable without Firestore.

import { roomId } from './eventCapacity';

type Data = Record<string, unknown> | undefined;

export type RegistrationMembership = 'iceflu-italia' | 'iceflu-foreign' | 'none';

const MEMBERSHIPS: readonly RegistrationMembership[] = ['iceflu-italia', 'iceflu-foreign', 'none'];
const LOCALES = ['pt', 'en', 'es', 'it'] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function registrationMembership(value: unknown): RegistrationMembership | null {
  return MEMBERSHIPS.includes(value as RegistrationMembership) ? (value as RegistrationMembership) : null;
}

/**
 * The room type a registration holds a place in, by the name it has now; one the event no longer
 * lists shows its id, which is the name it first had. An event that counts its places in one total
 * has none: its registrations carry the name of that counter, 'total'.
 */
export function registrationRoom(event: Data, registration: Data): string | null {
  const { capacityMode, rooms } = asRecord(event);
  if (capacityMode !== 'rooms') return null;
  const id = text(asRecord(registration).capacityBucket);
  const room = (Array.isArray(rooms) ? rooms : []).map(asRecord).find(entry => roomId(entry) === id);
  return text(room?.name) || id || null;
}

/**
 * The names of the chosen works, in the registration's language, else in the first language
 * the event names them in; a work the event no longer lists keeps its id.
 */
export function selectedWorkLabels(event: Data, registration: Data): string[] {
  const data = asRecord(registration);
  const selected = Array.isArray(data.selectedWorks) ? data.selectedWorks.filter((id): id is string => typeof id === 'string') : [];
  const works = Array.isArray(asRecord(event).works) ? (asRecord(event).works as unknown[]).map(asRecord) : [];
  const locale = text(data.locale);
  const order = [locale, ...LOCALES.filter(other => other !== locale)];
  return selected.map(id => {
    const label = asRecord(works.find(work => work.id === id)?.label);
    return order.map(key => text(label[key])).find(Boolean) ?? id;
  });
}

/** The event's title in each language, for the leader's page to name the event it reviews. */
export function eventTitles(event: Data): Record<(typeof LOCALES)[number], string> {
  const title = asRecord(asRecord(event).title);
  return { pt: text(title.pt), en: text(title.en), es: text(title.es), it: text(title.it) };
}

/** The event's name in this language, else in the first language it has one in; '' without any. */
export function eventName(event: Data, locale: string): string {
  const titles = eventTitles(event);
  return titles[locale as (typeof LOCALES)[number]] || LOCALES.map(key => titles[key]).find(Boolean) || '';
}

/** An email subject naming the event, as "Iscrizione approvata — Lavori in Slovenia". */
export function subjectWithEvent(subject: string, name: string): string {
  return name ? `${subject} — ${name}` : subject;
}

/** The event named after the word "event" in a sentence: ' «Lavori in Slovenia»', or nothing. */
export function namedEvent(name: string): string {
  return name ? ` «${name}»` : '';
}
