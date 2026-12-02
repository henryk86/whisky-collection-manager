/** Installed before the real application module, only by the local debug server. */
import {createMetrics} from './metrics.js';
import {installNetworkDiagnostics} from './network.js';
import {mountToolbar} from './toolbar.js';

const metrics = createMetrics();
Reflect.set(globalThis, '__wcmDevelopmentDiagnostics', metrics);
installNetworkDiagnostics(metrics);
const base = new URL(document.baseURI);
let runtime = null;
let registrations = null;
let workerStatus = 'unknown';
let sampling = false;

/** Refreshes local runtime samples without persisting or displaying any credentials. */
async function sampleRuntime() {
  if (sampling) return;
  sampling = true;
  try {
    const response = await fetch(new URL('/__wcm_debug/info', base), {cache: 'no-store'});
    if (response.ok) runtime = await response.json();
  } catch {runtime = null;}
  try {
    if (!navigator.serviceWorker) workerStatus = 'unavailable';
    else {
      registrations = (await navigator.serviceWorker.getRegistrations()).length;
      workerStatus = navigator.serviceWorker.controller ? 'controlled' : registrations ? 'registered' : 'none';
    }
  } catch {workerStatus = 'unavailable'; registrations = null;}
  finally {sampling = false;}
}

/**
 * Combines the tab-local metrics with optional browser-provided measurements.
 * @return {!Object} Sanitized snapshot consumed by the toolbar's panels.
 */
function snapshot() {
  const navigation = /** @type {PerformanceNavigationTiming|undefined} */ (performance.getEntriesByType('navigation')[0]);
  const data = metrics.snapshot();
  const page = document.querySelector('#app > .auth-page') ? 'auth' :
    document.querySelector('#app > .app-status-page') ? 'connection-failed' : data.page;
  const language = document.documentElement.lang;
  const theme = document.documentElement.dataset.theme;
  const heap = Reflect.get(performance, 'memory')?.usedJSHeapSize;
  return {...data, page, runtime, registrations, workerStatus,
    documentResponse: navigation?.responseEnd || null, documentLoad: navigation?.loadEventEnd || null,
    language: /^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(language) && language.length <= 20 ? language : 'en',
    theme: theme === 'dark' ? 'dark' : 'light', browserMemory: Number.isFinite(heap) ? heap : null,
    manifest: Boolean(document.querySelector('link[rel="manifest"]')),
    standalone: matchMedia('(display-mode: standalone)').matches || Reflect.get(navigator, 'standalone') === true,
  };
}

export const toolbar = mountToolbar(snapshot, {
  /** Requests a fresh process-memory sample when opening the environment panel.
   * @param {string} id Opened panel identifier.
   */
  onOpen: id => {if (id === 'runtime') void sampleRuntime();},
});
void sampleRuntime();
// No timer for server-side memory sampling: it is fetched at startup and when
// opening the runtime panel. The toolbar's own requests are not API metrics.
try {
  await import(new URL('/app.js', base).href);
} catch (error) {
  metrics.error('startup', error?.name);
  toolbar.refresh();
  throw error;
}
toolbar.refresh();
