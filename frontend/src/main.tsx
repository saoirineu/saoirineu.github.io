import { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';

import App from './App';
import { AuthProvider } from './providers/AuthProvider';
import { DevModeProvider } from './providers/DevModeProvider';
import { SiteLocaleProvider } from './providers/SiteLocaleProvider';
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false
    }
  }
});

const basePath = import.meta.env.DEV ? '/' : import.meta.env.VITE_BASE_PATH ?? '/';

const root = document.getElementById('root');

if (!root) {
  throw new Error('Elemento root não encontrado');
}

const rootElement = root;

async function clearLegacyServiceWorkers() {
  if (import.meta.env.DEV || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }

  const registrations = await navigator.serviceWorker.getRegistrations();
  const hadRegistrations = registrations.length > 0;

  if (hadRegistrations) {
    await Promise.all(registrations.map(registration => registration.unregister()));
  }

  let hadCaches = false;
  if ('caches' in window) {
    const cacheKeys = await caches.keys();
    hadCaches = cacheKeys.length > 0;
    if (hadCaches) {
      await Promise.all(cacheKeys.map(cacheKey => caches.delete(cacheKey)));
    }
  }

  if (!hadRegistrations && !hadCaches) {
    return false;
  }

  window.location.reload();
  return true;
}

/**
 * Every deploy replaces the page chunks, so a tab opened before it fails to load the
 * next page it visits and the app went blank. Phones keep a tab open for days, so
 * this was common there. Reload once to fetch the current build; a second failure
 * within a minute (offline, say) is left alone rather than reloading in a loop.
 */
function reloadOnStaleChunks() {
  const reloadedAtKey = 'saoirineu-stale-chunk-reload';
  window.addEventListener('vite:preloadError', () => {
    try {
      const reloadedAt = Number(window.sessionStorage.getItem(reloadedAtKey)) || 0;
      if (Date.now() - reloadedAt < 60_000) return;
      window.sessionStorage.setItem(reloadedAtKey, String(Date.now()));
    } catch {
      return;
    }
    window.location.reload();
  });
}

async function bootstrap() {
  reloadOnStaleChunks();
  const reloading = await clearLegacyServiceWorkers();
  if (reloading) {
    return;
  }

  ReactDOM.createRoot(rootElement).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <SiteLocaleProvider>
          <AuthProvider>
            <DevModeProvider>
              <BrowserRouter basename={basePath}>
                <App />
              </BrowserRouter>
            </DevModeProvider>
          </AuthProvider>
        </SiteLocaleProvider>
      </QueryClientProvider>
    </StrictMode>
  );
}

void bootstrap();
