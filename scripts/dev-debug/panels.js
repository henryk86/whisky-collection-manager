/** Native DOM panels for the local debug toolbar. Labels and metric formatting live here. */
const messages = {
  de: {
    route: 'Route', api: 'API', errors: 'JS', cache: 'Cache', runtime: 'Umgebung',
    page: 'Aktive Seite', routeLabel: 'Route (IDs ausgeblendet)', initial: 'Erster App-Render seit Navigation', routeTime: 'Route bis Render', render: 'Letzter synchroner Render', renders: 'Render-Vorgänge',
    documentLoad: 'Dokument geladen', documentResponse: 'HTML-Antwort vollständig',
    routeNote: 'Rendering misst den synchronen Seitenaufbau; nachgeladene Bilder und GPU-Arbeit sind nicht enthalten.',
    total: 'Fetch-Aufrufe', pending: 'Offen', failed: 'Fehlgeschlagen', slow: 'Langsam (≥ 500 ms)', cancelled: 'Abgebrochen',
    headerSum: 'Summe bis Antwortheader', serverSum: 'Summe Server bis Header', transfers: 'Vollständige API-Transfers', transferSum: 'Summe Transferdauer',
    method: 'Methode', endpoint: 'API-Route', status: 'Status', duration: 'Header', server: 'Server', transfer: 'Transfer', network: 'Netzwerkfehler', aborted: 'Abbruch', waiting: 'Offen',
    apiNote: 'Fetch-Zeiten bis Header, Transferdauer aus Resource Timing soweit zuordenbar. Serverzeit enthält Authentifizierung, Warteschlangen und Verarbeitung bis Header. Parallele Zeiten werden summiert. Nur die letzten 100 Aufrufe.',
    errorsTotal: 'Fehler', warningsTotal: 'Warnungen', event: 'Ereignis', kind: 'Fehlerklasse', line: 'Zeile', time: 'Seit Navigation',
    errorNote: 'Nur Ereignistyp, bekannte Fehlerklasse und Zeilennummer. Meldungen, Stacktraces, URLs und Konsolenargumente werden aus Datenschutzgründen nicht erfasst. Browser-Konsole für Details nutzen.',
    reused: '304: validiertes JSON wiederverwendet', shared: 'Gemeinsam genutzte laufende GETs', invalidated: 'Cache-Invalidierungen', entries: 'Validierte JSON-Einträge', delta: 'Angewandte Cache-Deltas',
    resourceCount: 'Beobachtete sonstige Ressourcen', zeroTransfer: 'Davon ohne Transferbytes', cacheNote: 'Null Transferbytes bei dekodierten Same-Origin-Ressourcen sind ein Browser-Cache-Indiz. Im Dev-Modus sind Frontend-Assets no-store; der JSON-Cache arbeitet weiterhin mit Validatoren. Kein Build-Snapshot.',
    version: 'WCM-Version', node: 'Node.js', mode: 'Umgebung', storage: 'Persistenz', database: 'Datenbankabfragen', memory: 'Server-Speicher (RSS)', heap: 'Server-JS-Heap', external: 'Externer Server-Speicher', browserMemory: 'Browser-JS-Heap (falls verfügbar)',
    language: 'Sprache', theme: 'Theme', manifest: 'Web-App-Manifest', standalone: 'PWA-Anzeigemodus', worker: 'Service Worker', registrations: 'SW-Registrierungen',
    json: 'JSON-Dateien', notApplicable: 'Nicht zutreffend (keine SQL-Datenbank)', development: 'development / localhost',
    yes: 'Ja', no: 'Nein', controlled: 'Aktiv / kontrolliert', registered: 'Registriert / nicht kontrolliert', none: 'Nicht registriert', unavailable: 'Nicht verfügbar', unknown: 'Noch nicht ermittelt',
    runtimeNote: 'Speicherwerte sind Momentaufnahmen; RSS ist der gesamte Node-Prozess. PWA-Modus bezeichnet den aktuellen Anzeigemodus, nicht den Installationsstatus.',
    empty: 'Noch keine Ereignisse.', minimize: 'Toolbar minimieren', expand: 'Toolbar einblenden', close: 'Detailbereich schließen', title: 'WCM Debug Toolbar',
  },
  en: {
    route: 'Route', api: 'API', errors: 'JS', cache: 'Cache', runtime: 'Runtime',
    page: 'Active page', routeLabel: 'Route (IDs redacted)', initial: 'First app render since navigation', routeTime: 'Route until render', render: 'Last synchronous render', renders: 'Render calls',
    documentLoad: 'Document loaded', documentResponse: 'HTML response complete',
    routeNote: 'Rendering measures synchronous page construction; deferred images and GPU work are excluded.',
    total: 'Fetch calls', pending: 'Pending', failed: 'Failed', slow: 'Slow (≥ 500 ms)', cancelled: 'Cancelled',
    headerSum: 'Total time to response headers', serverSum: 'Total server time to headers', transfers: 'Completed API transfers', transferSum: 'Total transfer duration',
    method: 'Method', endpoint: 'API route', status: 'Status', duration: 'Headers', server: 'Server', transfer: 'Transfer', network: 'Network error', aborted: 'Cancelled', waiting: 'Pending',
    apiNote: 'Fetch time to headers; transfer time from Resource Timing when attributable. Server time includes authentication, queueing and processing until headers. Parallel durations are summed. Last 100 calls only.',
    errorsTotal: 'Errors', warningsTotal: 'Warnings', event: 'Event', kind: 'Error class', line: 'Line', time: 'Since navigation',
    errorNote: 'Only event type, known error class and line number. Messages, stacks, URLs and console arguments are intentionally not collected. Use the browser console for details.',
    reused: '304: validated JSON reused', shared: 'Shared in-flight GETs', invalidated: 'Cache invalidations', entries: 'Validated JSON entries', delta: 'Applied cache deltas',
    resourceCount: 'Other observed resources', zeroTransfer: 'Of those, zero transfer bytes', cacheNote: 'Zero transfer bytes for decoded same-origin resources indicate possible browser-cache reuse. Development frontend assets are no-store; JSON validators remain active. No build snapshot.',
    version: 'WCM version', node: 'Node.js', mode: 'Environment', storage: 'Persistence', database: 'Database queries', memory: 'Server memory (RSS)', heap: 'Server JS heap', external: 'External server memory', browserMemory: 'Browser JS heap (when available)',
    language: 'Language', theme: 'Theme', manifest: 'Web app manifest', standalone: 'PWA display mode', worker: 'Service worker', registrations: 'SW registrations',
    json: 'JSON files', notApplicable: 'Not applicable (no SQL database)', development: 'development / localhost',
    yes: 'Yes', no: 'No', controlled: 'Active / controlled', registered: 'Registered / not controlled', none: 'Not registered', unavailable: 'Unavailable', unknown: 'Not yet measured',
    runtimeNote: 'Memory values are samples; RSS includes the entire Node process. PWA mode describes the current display mode, not installation status.',
    empty: 'No events yet.', minimize: 'Minimize toolbar', expand: 'Expand toolbar', close: 'Close detail panel', title: 'WCM Debug Toolbar',
  },
};

/**
 * Selects translated developer labels without loading additional catalogs.
 * @param {string} language Active document language.
 * @return {!Object} German labels or English fallback for other languages.
 */
export function labels(language) {return language === 'de' ? messages.de : messages.en;}

/**
 * Formats milliseconds without suggesting precision beyond the available timer.
 * @param {number|null|undefined} value Elapsed milliseconds or missing sample.
 * @return {string} Display duration, with a dash for unknown values.
 */
export function ms(value) {return Number.isFinite(value) ? `${Math.round(value)} ms` : '—';}

/**
 * Converts a memory sample into binary megabytes.
 * @param {number|null|undefined} value Bytes or unavailable sample.
 * @return {string} Memory value, with a dash for unknown values.
 */
function memory(value) {return Number.isFinite(value) ? `${(value / 1048576).toFixed(1)} MiB` : '—';}

/**
 * Creates a native element using textContent; no telemetry is interpolated into HTML.
 * @param {string} tag Element type chosen by the panel implementation.
 * @param {string=} text Display text.
 * @param {string=} className Fixed style class.
 * @return {!HTMLElement} New disconnected DOM node.
 */
export function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

/**
 * Displays labeled measurements using a compact definition grid.
 * @param {Array<[string, string|number]>} items Labels and formatted values.
 * @return {!HTMLElement} Definition list.
 */
function definitions(items) {
  const list = node('dl', undefined, 'wcm-debug-definitions');
  for (const [label, value] of items) {
    const group = node('div');
    group.append(node('dt', label), node('dd', String(value)));
    list.append(group);
  }
  return list;
}

/**
 * Renders a bounded, horizontally scrollable table of diagnostics.
 * @param {string[]} headings Column labels.
 * @param {Array<{cells: Array<string|number>, state?: string}>} rows Safe cell values and optional fixed status class.
 * @param {string} empty Empty-state label.
 * @return {!HTMLElement} Table scroll container or empty notice.
 */
function table(headings, rows, empty) {
  if (!rows.length) return node('p', empty, 'wcm-debug-note');
  const wrapper = node('div', undefined, 'wcm-debug-table-wrap');
  const element = node('table');
  const thead = node('thead');
  const heading = node('tr');
  for (const label of headings) {
    const th = node('th', label);
    th.setAttribute('scope', 'col');
    heading.append(th);
  }
  thead.append(heading);
  const body = node('tbody');
  for (const row of rows) {
    const tr = node('tr');
    if (row.state) tr.dataset.state = row.state;
    for (const cell of row.cells) tr.append(node('td', String(cell)));
    body.append(tr);
  }
  element.append(thead, body);
  wrapper.append(element);
  return wrapper;
}

/**
 * Renders navigation and synchronous DOM timing diagnostics.
 * @param {!Object} data Redacted metric snapshot.
 * @param {!Object} l Translated panel labels.
 * @return {HTMLElement[]} Panel content nodes.
 */
function routePanel(data, l) {
  return [definitions([[l.page, data.page], [l.routeLabel, data.route], [l.initial, ms(data.initialMs)],
    [l.routeTime, ms(data.routeMs)], [l.render, ms(data.renderMs)], [l.renders, data.renders],
    [l.documentResponse, ms(data.documentResponse)], [l.documentLoad, ms(data.documentLoad)]]), node('p', l.routeNote, 'wcm-debug-note')];
}

/**
 * Renders network counts, separate server/client timings and bounded call history.
 * @param {!Object} data Redacted metric snapshot.
 * @param {!Object} l Translated panel labels.
 * @return {HTMLElement[]} Panel content nodes.
 */
function apiPanel(data, l) {
  const a = data.api;
  return [definitions([[l.total, a.total], [l.pending, a.pending], [l.failed, a.failed], [l.slow, a.slow],
    [l.cancelled, a.cancelled], [l.headerSum, ms(a.headerMs)], [l.serverSum, a.serverCount ? ms(a.serverMs) : '—'],
    [l.transfers, a.transfers], [l.transferSum, ms(a.transferMs)]]),
  table([l.method, l.endpoint, l.status, l.duration, l.server, l.transfer], [...data.requests].reverse().map(request => ({
    state: request.failed ? 'failed' : request.slow ? 'slow' : undefined,
    cells: [request.method, request.endpoint, request.pending ? l.waiting : request.cancelled ? l.aborted : request.status ?? l.network,
      ms(request.duration), ms(request.serverMs), ms(request.transferMs)],
  })), l.empty), node('p', l.apiNote, 'wcm-debug-note')];
}

/**
 * Renders safe browser exception and console event summaries.
 * @param {!Object} data Redacted metric snapshot.
 * @param {!Object} l Translated panel labels.
 * @return {HTMLElement[]} Panel content nodes.
 */
function errorPanel(data, l) {
  return [definitions([[l.errorsTotal, data.errorCount], [l.warningsTotal, data.warningCount]]),
    table([l.event, l.kind, l.line, l.time], [...data.errors].reverse().map(event => ({
      state: event.event === 'console.warn' ? 'slow' : 'failed', cells: [event.event, event.name || '—', event.line ?? '—', ms(event.at)],
    })), l.empty), node('p', l.errorNote, 'wcm-debug-note')];
}

/**
 * Renders actual validator cache events and browser resource observations.
 * @param {!Object} data Redacted metric snapshot.
 * @param {!Object} l Translated panel labels.
 * @return {HTMLElement[]} Panel content nodes.
 */
function cachePanel(data, l) {
  return [definitions(Object.entries(data.cache).map(([key, value]) => [l[key], Number(value)])), node('p', l.cacheNote, 'wcm-debug-note')];
}

/**
 * Renders runtime version, memory, storage, locale and PWA status.
 * @param {!Object} data Redacted metric snapshot with numeric environment samples.
 * @param {!Object} l Translated panel labels.
 * @return {HTMLElement[]} Panel content nodes.
 */
function runtimePanel(data, l) {
  const r = data.runtime || {};
  return [definitions([[l.version, r.version || '—'], [l.node, r.node || '—'], [l.mode, l.development],
    [l.storage, l.json], [l.database, l.notApplicable], [l.memory, memory(r.memory?.rss)],
    [l.heap, `${memory(r.memory?.heapUsed)} / ${memory(r.memory?.heapTotal)}`], [l.external, memory(r.memory?.external)],
    [l.browserMemory, memory(data.browserMemory)], [l.language, data.language], [l.theme, data.theme],
    [l.manifest, data.manifest ? l.yes : l.no], [l.standalone, data.standalone ? 'standalone' : 'browser'],
    [l.worker, l[data.workerStatus] || l.unknown], [l.registrations, data.registrations ?? '—']]), node('p', l.runtimeNote, 'wcm-debug-note')];
}

/**
 * Panel registry: new panels need only a label, summary and native renderer.
 * @type {Array<{id: string, summary: (data: !Object) => string, render: (data: !Object, labels: !Object) => HTMLElement[]}>}
 */
export const panels = [
  {id: 'route',
    /** @type {(data: !Object) => string} */
    summary: data => ms(data.routeMs), render: routePanel},
  {id: 'api',
    /** @type {(data: !Object) => string} */
    summary: data => String(data.api.total), render: apiPanel},
  {id: 'errors',
    /** @type {(data: !Object) => string} */
    summary: data => `${data.errorCount} / ${data.warningCount}`, render: errorPanel},
  {id: 'cache',
    /** @type {(data: !Object) => string} */
    summary: data => String(data.cache.reused + data.cache.shared), render: cachePanel},
  {id: 'runtime',
    /** @type {(data: !Object) => string} */
    summary: data => data.runtime?.version ? `v${data.runtime.version}` : '—', render: runtimePanel},
];
