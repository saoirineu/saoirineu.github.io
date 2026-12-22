import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { portalFullName } from '../lib/portalName';
import {
  resolveInitialSiteLocale,
  siteLocaleStorageKey,
  type SiteLocale
} from '../lib/siteLocale';
import { SiteLocaleContext, type SiteLocaleContextValue } from './site-locale-context';

export function SiteLocaleProvider({ children }: { children: ReactNode }) {
  const [localeState, setLocaleState] = useState<SiteLocale>(() =>
    resolveInitialSiteLocale(typeof window === 'undefined' ? undefined : window.localStorage.getItem(siteLocaleStorageKey) ?? navigator.language)
  );

  const setLocale = useCallback((nextLocale: SiteLocale) => {
    setLocaleState(nextLocale);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(siteLocaleStorageKey, nextLocale);
    }
  }, []);

  useEffect(() => {
    document.title = portalFullName(localeState);
    // The page's language follows the site's: index.html says pt-BR, so phones read
    // Italian text with a Portuguese voice and Safari offered to translate it.
    document.documentElement.lang = localeState === 'pt' ? 'pt-BR' : localeState;
  }, [localeState]);

  const value = useMemo<SiteLocaleContextValue>(
    () => ({
      locale: localeState,
      setLocale
    }),
    [localeState, setLocale]
  );

  return <SiteLocaleContext.Provider value={value}>{children}</SiteLocaleContext.Provider>;
}