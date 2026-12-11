import type { SiteLocale } from './siteLocale';

/** The portal's own name, the same in every language (agreed after the 2026-11-25 meeting). */
export const portalName = 'Portal Integração ICEFLU';

/**
 * What the portal is, shown under its name. The Italian form is the group's own wording; it is
 * also written out in index.html and in the email header in functions/src/index.ts.
 */
export const portalDescriptorByLocale: Record<SiteLocale, string> = {
  pt: 'Portal de integração das igrejas do Santo Daime na Europa',
  en: 'Integration portal for the Santo Daime churches in Europe',
  es: 'Portal de integración de las iglesias del Santo Daime en Europa',
  it: 'Portale di integrazione delle chiese a capo del Santo Daime in Europa'
};

/** Name and description on one line, as in the browser tab. */
export function portalFullName(locale: SiteLocale) {
  return `${portalName} — ${portalDescriptorByLocale[locale]}`;
}
