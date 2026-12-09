import { registerLocaleData } from '@angular/common';
import localeEsDo from '@angular/common/locales/es-DO';
import { ApplicationConfig, LOCALE_ID, provideAppInitializer, provideBrowserGlobalErrorListeners, isDevMode } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { provideServiceWorker } from '@angular/service-worker';

registerLocaleData(localeEsDo);

// Dentro de la app de Android (WebView) no se usa service worker: la app siempre necesita conexión y un caché propio dejaba
// versiones viejas de la web (p. ej. sin el botón GIRAR). La app ya se actualiza sola al desplegar la web.
const enAppAndroid = typeof navigator !== 'undefined' && /RuletaCSD/.test(navigator.userAgent);

// Si la app ya tenía un service worker registrado de antes, se elimina junto con su caché (una sola vez).
async function limpiarServiceWorker(): Promise<void> {
  if (!enAppAndroid) return;
  try {
    const regs = await navigator.serviceWorker?.getRegistrations();
    for (const r of regs ?? []) await r.unregister();
    for (const k of (await caches?.keys()) ?? []) await caches.delete(k);
  } catch {
    // sin soporte: nada que limpiar
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useValue: 'es-DO' },
    provideRouter(routes),
    provideAppInitializer(() => void limpiarServiceWorker()),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !enAppAndroid,
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
