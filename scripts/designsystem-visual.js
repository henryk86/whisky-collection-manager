/**
 * Deterministic Chromium/CDP image and geometry regression for the design
 * system.
 * Zero runtime dependencies beyond the Chromium already installed by CI.
 * --update is an EXPLICIT, local, reviewed baseline operation. Never runs on
 * CI.
 * This is a separate visual layer; functional Playwright tests remain
 * tests/browser/.
 */
import {spawn} from 'node:child_process';
import {
  appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync,
  mkdirSync, rmSync
} from 'node:fs';
import {arch, cpus, platform, tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {startTestServer, requestJson} from '../tests/helpers/server.js';
import {assertModalBackdrop, comparePNG} from './visual-png.js';
import {assessCapture, browserWarning, pixelMode} from './visual-policy.js';
import {supportsAuthRoleChange, loadCheckoutScenarios} from './visual-capture-pair.js';
import {scenariosForCheckout, captureMatrix, expectsGuardedDismissal} from './visual-scenarios.js';
import {captureOrigin, supportsCapture, seedExtendedFixtures, seedDeclaredVisualFixtures, visualFeatureFixtures, visualResponses} from './visual-extended-fixtures.js';
import {createVisualInterceptionScope, visualUpstreamURL} from './visual-interception.js';
import {recordSVGAsset, svgEvidenceExpression, fingerprintSVGRegions} from './visual-svg.js';

// The shared capture harness runs with the target application's checkout as cwd.
const ROOT = process.cwd();
const BASELINES = path.join(ROOT, 'tests/visual/baselines');
const debugOnly = process.argv.includes('--debug-toolbar-only');
const tableOnly = process.argv.includes('--collection-table-only');
const extendedOnly = process.argv.includes('--extended-only');
const selectedNames = process.argv.filter(arg => arg.startsWith('--scenario=')).map(arg => arg.slice('--scenario='.length));
const focused = debugOnly || tableOnly || extendedOnly || selectedNames.length > 0;
const tableScenarios = ['collection-table', 'collection-bottles-table', 'menu-table-columns'];
const ARTIFACTS = path.join(ROOT, selectedNames.length ? `test-artifacts/designsystem-visual-focused-${selectedNames[0].replace(/[^a-z0-9-]/g, '')}` : debugOnly ? 'test-artifacts/designsystem-visual-debug' : tableOnly ? 'test-artifacts/designsystem-visual-table' : focused ? 'test-artifacts/designsystem-visual-extended' : 'test-artifacts/designsystem-visual');
const update = process.argv.includes('--update');
const capture = process.argv.includes('--capture');
const comparisonBase = process.argv.includes('--comparison-base');
if (comparisonBase && !capture) throw new Error('Base comparison requires capture mode.');
if ([debugOnly, tableOnly, extendedOnly, selectedNames.length > 0].filter(Boolean).length > 1) throw new Error('Select only one focused capture plan.');
if (focused && (!capture || comparisonBase || process.env.CI)) throw new Error('Focused capture is local-only and cannot replace CI or baseline comparison.');
const CAPTURES = path.join(ARTIFACTS, 'captures');
if (capture && update) throw new Error('Capture cannot update baselines.');
const pixels = pixelMode(process.argv.slice(2), process.env);
if (update && process.env.CI) throw new Error('CI must never update visual baselines. Review them locally.');
if ((update || capture) && pixels === 'strict') {
  throw new Error('Capture/update cannot use strict verification.');
}
const widths = [320, 390, 768, 1024, 1440];
const themes = ['light', 'dark'];
const date = '2026-11-20';
const snapshotClock = '2026-11-23T12:00:00.000Z';
const HEIGHT = 1100;
// Fresh PR comparisons need the same 2D raster path even on different runner CPUs.
// Keep ANGLE/SwiftShader available for actual WebGL scenes. Historical local
// baselines retain their original rendering profile.
const captureRasterFlags = [
  '--disable-gpu-rasterization',
  '--disable-skia-runtime-opts',
  '--force-color-profile=srgb',
];
// Test-only, non-geographic tile: the real map renders its controls, markers,
// sidebar and attribution without depending on external network access.
const mapTile = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e6e9e2"/><path d="M0 64H256M0 192H256M64 0V256M192 0V256" stroke="#d5d9d2"/></svg>').toString('base64');
let sessionCookie = '';
let connectionFailure = false;
const backupToken = 'a'.repeat(64);

/** @type {import('node:child_process').ChildProcess|undefined} */
let browser;
/** @type {WebSocket|undefined} */
let socket;
/** @type {ReturnType<typeof createVisualInterceptionScope>|undefined} */
let interceptionScope;
const interceptionStats = {cancelled: 0, expired: 0};
/** @type {Map<string,string|null>} */
const svgAssets = new Map();
/** @type {{base: string, dir: string, initialPassword: string, stop: () => Promise<void>}|undefined} */
let server;
let browserVersion;
let debuggingOrigin;
let captureTargetId;
let seq = 0;
const pending = new Map();
const problems = [];
const warnings = [];
const results = [];
const interactionChecks = [];
// Capture the target revision's own declared states with the common runner.
const targetScenarios = scenariosForCheckout(comparisonBase ? await loadCheckoutScenarios(ROOT) : undefined);

/**
 * Selects the full capture plan, or an explicitly local focused subset.
 * @return {!Array<!Object>} Scenarios required in this run.
 */
function plannedScenarios() {
  return targetScenarios.filter(scenario => (!debugOnly || scenario.debug) && (!tableOnly || tableScenarios.includes(scenario.name)) && (!extendedOnly || scenario.extended) && (!selectedNames.length || selectedNames.includes(scenario.name)));
}

/**
 * Derives required screenshot IDs without relaxing the paired CI plan.
 * @return {string[]} Expected image identifiers for this run.
 */
function plannedIds() {
  return plannedScenarios().flatMap(scenario => captureMatrix(scenario).map(([width, theme]) => `${scenario.name}__${width}__${theme}`));
}

// Synthetic metric values belong to the capture harness, never the served
// debug assets. They keep screenshots independent of clock, load and memory.
const debugFixture = {
  page: 'home', route: '/', initialMs: 182, routeMs: 96, renderMs: 13, renders: 3,
  documentResponse: 12, documentLoad: 160, language: 'de', theme: 'dark',
  api: {total: 4, pending: 0, failed: 1, slow: 1, cancelled: 0, headerMs: 785, serverMs: 720, serverCount: 4, transfers: 4, transferMs: 805},
  requests: [
    {method: 'GET', endpoint: '/api/version', status: 200, duration: 12, serverMs: 7, transferMs: 14},
    {method: 'GET', endpoint: '/api/collection', status: 200, duration: 680, serverMs: 640, transferMs: 690, slow: true},
    {method: 'GET', endpoint: '/api/bottlings/:id', status: 404, duration: 63, serverMs: 51, transferMs: 65, failed: true},
    {method: 'GET', endpoint: '/api/collection', status: 304, duration: 30, serverMs: 22, transferMs: 36},
  ],
  errors: [{event: 'console.warn', name: null, line: null, at: 240}, {event: 'exception', name: 'TypeError', line: 42, at: 540}],
  errorCount: 1, warningCount: 1,
  cache: {reused: 1, shared: 2, invalidated: 0, entries: 3, delta: 0, resourceCount: 18, zeroTransfer: 0},
  runtime: {version: '1.0.0', node: 'v26.0.0', mode: 'development', storage: 'json', memory: {rss: 100663296, heapUsed: 12582912, heapTotal: 25165824, external: 4194304}},
  browserMemory: null, registrations: 0, workerStatus: 'none', manifest: true, standalone: false,
};

/**
 * Starts a fresh opt-in local server for the final developer-only scenarios.
 * Only a missing implementation AND the absent endpoint permit a base skip.
 * @return {Promise<void>} Debug server readiness and verified feature availability.
 */
async function startDebugVisualServer() {
  sessionCookie = '';
  connectionFailure = false;
  await closeCaptureTarget();
  await server.stop();
  server = await startTestServer({liveAssets: true, debugToolbar: true});
  const response = await fetch(`${server.base}/__wcm_debug/info`);
  if (!response.ok || (await response.json()).mode !== 'development') throw new Error('Debug toolbar capability probe failed');
}

/**
 * Sends a Chrome DevTools Protocol request and rejects it if no response arrives within 25 seconds.
 * @param {string} method DevTools method name.
 * @param {Object=} params Protocol method arguments.
 * @param {WebSocket=} connection Owning target connection, retained by request interceptors.
 * @return {Promise<*>} Protocol response result, or rejection on timeout or protocol failure.
 */
function command(method, params = {}, connection = socket) {
  if (connection?.readyState !== WebSocket.OPEN) return Promise.reject(Object.assign(new Error(`${method}: capture target disconnected`), {code: 'WCM_CAPTURE_TARGET_DISCONNECTED'}));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => {pending.delete(id); reject(new Error(`${method} timed out`));},
      25000
    );
    pending.set(
      id,
      {
        connection,
        /**
         * Settles a pending browser protocol command and cancels its response timeout.
         *
         * @param {*} v Value to evaluate.
         */
        resolve: v => {clearTimeout(timer); resolve(v);},
        /**
         * Cancels the command deadline before rejecting its outstanding request.
         * @param {*} e Protocol or transport error to forward.
         */
        reject: e => {clearTimeout(timer); reject(e);},
      }
    );
    try {connection.send(JSON.stringify({id, method, params}));}
    catch (error) {pending.delete(id); clearTimeout(timer); reject(error);}
  });
}

/**
 * Evaluates an expression in Chromium and reports page-side exceptions.
 * @param {string} expression JavaScript expression to evaluate in the inspected page.
 * @return {Promise<*>} By-value result of the browser evaluation.
 */
async function evaluate(expression) {
  const out = await command('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
  if (out.exceptionDetails) throw new Error(`Browser evaluation failed: ${out.exceptionDetails.exception?.description || out.exceptionDetails.text}`);
  return out.result?.value;
}

/**
 * Polls a browser-side readiness condition at 100 ms intervals.
 * @param {string} expression JavaScript readiness expression.
 * @param {string} label Description used if readiness is not reached.
 * @param {number=} tries Maximum number of polling attempts.
 * @return {Promise<void>} Resolves on readiness or rejects when attempts are exhausted.
 */
async function until(expression, label, tries = 80) {
  for (let i = 0; i < tries; i++) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await pause(100);
  }
  throw new Error(`Page did not render: ${label}`);
}

/**
 * Prepares an intercepted response for its owning capture page. The lifecycle
 * scope controls cancellation and the single terminal CDP command.
 * @param {import('./visual-interception.js').PausedRequest} options Paused request.
 * @param {string} cookie Fixture session for this page.
 * @param {boolean} failConnection Whether the scenario simulates an unavailable API.
 * @param {ReturnType<typeof visualResponses>|null} visual Target-local controlled test responses.
 * @param {AbortSignal} signal Upstream cancellation for this request.
 * @param {import('./visual-interception.js').SettleRequest} settle Target-local terminal command.
 * @return {Promise<void>} Completion of preparing and resolving the intercepted browser request.
 */
async function intercept({request}, cookie, failConnection, visual, signal, settle) {
  const url = new URL(request.url);
  if (url.origin === 'https://tile.openstreetmap.org' && !url.username && !url.password) {
    await settle('Fetch.fulfillRequest', {responseCode: 200,
      responseHeaders: [{name: 'Content-Type', value: 'image/svg+xml'}], body: mapTile});
    return;
  }
  const upstream = visualUpstreamURL(server.base, captureOrigin, url);
  if (failConnection && url.pathname === '/api/auth/session') {
    await settle('Fetch.failRequest', {errorReason: 'ConnectionRefused'});
    return;
  }
  if (request.method === 'OPTIONS') {
    await settle('Fetch.fulfillRequest', {responseCode: 204, responseHeaders: [
      {name: 'Access-Control-Allow-Origin', value: '*'},
      {name: 'Access-Control-Allow-Methods', value: 'GET, POST, PUT, PATCH, DELETE, OPTIONS'},
      {name: 'Access-Control-Allow-Headers', value: 'Content-Type, If-Match, X-Backup-Admin-Token, X-Backup-Zip-Password, X-WCM-Backup-Request-Id, X-WCM-State-Delta, X-WCM-Capture'},
    ]});
    return;
  }
  const simulated = visual?.respond(url.pathname, request.method);
  if (simulated && 'hold' in simulated) return; // Disposed with this isolated target.
  if (simulated && 'status' in simulated) {
    await settle('Fetch.fulfillRequest', {responseCode: simulated.status,
      responseHeaders: [{name: 'Content-Type', value: 'application/json'}, {name: 'Access-Control-Allow-Origin', value: '*'}],
      body: Buffer.from(JSON.stringify(simulated.body)).toString('base64')});
    return;
  }
  const forwarded = Object.fromEntries(Object.entries(request.headers).filter(([name]) =>
    ['content-type', 'if-match', 'x-backup-admin-token', 'x-backup-zip-password', 'x-wcm-backup-request-id', 'x-wcm-state-delta', 'x-wcm-capture'].includes(name.toLowerCase())));
  if (cookie) forwarded.Cookie = cookie;
  const response = await fetch(upstream, {
    redirect: 'error',
    method: request.method,
    headers: forwarded,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.postData,
    signal,
  });
  const contents = Buffer.from(await response.arrayBuffer());
  if (capture && response.ok && request.method === 'GET') {
    recordSVGAsset(svgAssets, request.url, response.headers.get('content-type') || '', contents);
  }
  const headers = [
    {name: 'Content-Type', value: response.headers.get('content-type') || 'text/plain'},
    {name: 'Access-Control-Allow-Origin', value: '*'},
    {name: 'Access-Control-Expose-Headers', value: 'ETag, X-WCM-Store-ETag'},
    ...(response.headers.get('etag') ? [{name: 'ETag', value: response.headers.get('etag')}] : []),
    ...(response.headers.get('x-wcm-store-etag') ? [{name: 'X-WCM-Store-ETag', value: response.headers.get('x-wcm-store-etag')}] : []),
  ];
  await settle('Fetch.fulfillRequest', {
    responseCode: response.status,
    responseHeaders: headers,
    body: contents.toString('base64'),
  });
}

/**
 * Resolves and verifies the configured Chromium executable path.
 * @return {string} Existing browser executable path.
 */
function absoluteChromium() {
  const value = process.env.WCM_VISUAL_BROWSER_PATH || process.env.PLAYWRIGHT_EXECUTABLE_PATH || '/usr/bin/chromium';
  if (!existsSync(value)) throw new Error(`Chromium executable not found: ${value}. CI must install Playwright Chromium first.`);
  return value;
}
const scratch = mkdtempSync(path.join(tmpdir(), 'wcm-visual-'));
/**
 * Parses boot data from JSON input.
 * @return {!Promise<*>} Completion of launching and preparing the visual-test browser session.
 */
async function boot() {
  // Do not inherit a developer's real backup directory or credentials.
  process.env.BACKUP_CONTROL_DIR = path.join(scratch, 'backup-control');
  process.env.BACKUP_TARGET_ROOT = path.join(scratch, 'backup-targets');
  process.env.BACKUP_ADMIN_TOKEN = backupToken;
  server = await startTestServer();
  browser = spawn(absoluteChromium(), [
    '--headless=new',
    '--no-sandbox',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    ...(capture ? captureRasterFlags : []),
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--disable-extensions',
    '--disable-background-networking',
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    `--user-data-dir=${scratch}`,
    '--remote-debugging-port=0',
    'about:blank',
  ], {stdio: ['ignore', 'ignore', 'pipe']});
  browser.stderr.resume();
  let port;
  for (let i = 0; i < 100; i++) {
    const file = path.join(scratch, 'DevToolsActivePort');
    if (existsSync(file)) {
      port = Number(readFileSync(file, 'utf8').split('\n')[0]); break;
    }
    if (browser.exitCode != null) throw new Error(`Chromium exited unexpectedly: ${browser.exitCode}`);
    await pause(100);
  }
  if (!port) throw new Error('Chromium did not expose its debugging port');
  debuggingOrigin = `http://127.0.0.1:${port}`;
  browserVersion = (await (await fetch(`${debuggingOrigin}/json/version`)).json()).Browser;
}

/**
 * Disposes of a fixture tab without navigating its potentially dirty document.
 * Chromium's initial blank tab stays open. This is test teardown, not a way
 * to pass an interaction check: failures have already been recorded.
 * @return {Promise<void>} Completion of target disposal.
 */
async function closeCaptureTarget() {
  const id = captureTargetId;
  if (!id) return;
  const connection = socket;
  captureTargetId = undefined;
  socket = undefined;
  const draining = interceptionScope?.dispose();
  interceptionScope = undefined;
  connection?.close();
  try {
    const response = await fetch(`${debuggingOrigin}/json/close/${id}`, {signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error(`Could not dispose of capture target: HTTP ${response.status}`);
  } finally {
    await draining;
  }
}

/**
 * Starts a fresh tab for each scenario, with its own protocol and interception
 * state. An editor or failed interaction cannot block subsequent captures
 * via the previous document's native beforeunload handler.
 * @param {string} url Initial blank document URL with the scenario route.
 * @param {string} name Scenario identifier for protocol diagnostics.
 * @param {ReturnType<typeof visualResponses>|null=} visual Controlled responses for this target.
 * @return {Promise<void>} Fresh capture tab readiness.
 */
async function openCaptureTarget(url, name, visual = null) {
  await closeCaptureTarget();
  const response = await fetch(`${debuggingOrigin}/json/new?${encodeURIComponent(url)}`, {
    method: 'PUT', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Could not create capture target: HTTP ${response.status}`);
  const target = await response.json();
  captureTargetId = target.id;
  const connection = new WebSocket(target.webSocketDebuggerUrl);
  socket = connection;
  const cookie = sessionCookie;
  const failConnection = connectionFailure;
  const scope = createVisualInterceptionScope(
    (method, params) => command(method, params, connection),
    message => {
      problems.push(`${name}: ${message}`);
      console.error(`FAIL ${name}: ${message}`);
    }, interceptionStats
  );
  interceptionScope = scope;
  connection.onclose = () => {
    void scope.dispose();
    for (const [id, waiter] of pending) {
      if (waiter.connection !== connection) continue;
      pending.delete(id);
      waiter.reject(Object.assign(new Error(`${name}: capture target disconnected`), {code: 'WCM_CAPTURE_TARGET_DISCONNECTED'}));
    }
  };
  await new Promise((resolve, reject) => {
    connection.onopen = resolve; connection.onerror = reject;
  });
  connection.onmessage = event => {
    if (connection !== socket) return;
    const item = JSON.parse(event.data);
    if (item.method === 'Fetch.requestPaused') {
      void scope.handle(item.params, (signal, settle) => intercept(item.params, cookie, failConnection, visual, signal, settle)).catch(error => {
        problems.push(`${name}: interception lifecycle: ${error.message}`);
        console.error(`FAIL ${name}: interception lifecycle: ${error.message}`);
      });
      return;
    }
    if (item.method === 'Network.loadingFailed') {
      scope.networkFailed(item.params); return;
    }
    if (item.method === 'Page.javascriptDialogOpening') {
      // A native dialog during the actual scenario is a blocking failure.
      // Dismiss it only to let the runner report the failure and move on.
      problems.push(`${name}: unexpected native ${item.params.type} dialog`);
      void command('Page.handleJavaScriptDialog', {accept: false}, connection).catch(console.error);
      return;
    }
    const waiter = pending.get(item.id);
    if (waiter?.connection === connection) {
      pending.delete(item.id);
      item.error ? waiter.reject(Object.assign(new Error(item.error.message), {code: item.error.code})) : waiter.resolve(item.result);
    }
  };
  await command('Page.enable');
  await command('Runtime.enable');
  await command('Emulation.setTimezoneOverride', {timezoneId: 'Europe/Berlin'});
  await command('Emulation.setLocaleOverride', {locale: 'de-DE'});
  await command('Network.enable');
  await command('Fetch.enable', {patterns: [{urlPattern: `${server.base}/*`}, {urlPattern: `${captureOrigin}/*`}, {urlPattern: 'https://tile.openstreetmap.org/*'}]});
  await until(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`, 'fresh capture document');
}

/**
 * Builds a readiness expression for an actually displayed element.
 * @param {string} selector CSS selector.
 * @return {string} Browser expression returning the first visible match.
 */
function visibleElement(selector) {
  return `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[hidden]'))`;
}

/**
 * Resolves route placeholders against the isolated collection fixture.
 * @param {string} route Route template.
 * @param {!Object} fixture Current collection fixture.
 * @return {string} Route with encoded fixture identifiers.
 */
function fixtureRoute(route, fixture) {
  return route.replace(/\{(\w+)\}/g, (_, key) => {
    if (!fixture[key]) throw new Error(`Missing visual fixture ${key}`);
    return encodeURIComponent(fixture[key]);
  });
}

/**
 * Renders a real route and opens its controls in order.
 * @param {string} route Application route.
 * @param {string} selector Required visible state.
 * @param {!Array<*>=} actions CSS click selectors or explicit fixture input and readiness steps.
 * @param {!Object=} scenario Scenario and controlled fixture state.
 * @param {!Object=} fixture Current collection and extended fixture data.
 * @return {Promise<void>} Completion of rendering and interaction setup.
 */
async function render(route, selector, actions = [], scenario = {}, fixture = {}) {
  const scenarioName = scenario.name || '';
  const visual = scenario.extended ? visualResponses(scenario, fixture) : null;
  // The project DOM-only browser harness uses intercepted HTTP assets. The
  // target server still supplies the application, resources and API results.
  await openCaptureTarget(`about:blank${route === '/' ? '' : route.slice(1)}`, scenarioName, visual);
  await command('Emulation.setDeviceMetricsOverride', {width: 1440, height: HEIGHT, deviceScaleFactor: 1, mobile: false});
  await evaluate('history.pushState = () => undefined; history.replaceState = () => undefined');
  await evaluate(`(()=>{const NativeDate=Date;const fixed=${JSON.stringify(snapshotClock)};
    globalThis.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[fixed]));}
    static now(){return NativeDate.parse(fixed);}};})()`);
  if (scenario.camera) {
    // The isolated about:blank document cannot access physical hardware. Feed
    // a real, deterministic MediaStream to the application's actual decoder.
    // Never install a replacement scanner or insert replacement scanner markup.
    await evaluate(`(()=>{
      Object.defineProperty(window,'isSecureContext',{configurable:true,value:true});
      const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
      const ctx=canvas.getContext('2d');
      const frame=()=>{ctx.fillStyle='#dedbd4';ctx.fillRect(0,0,640,480);ctx.fillStyle='#aca18e';ctx.fillRect(80,45,480,390);ctx.fillStyle='#526574';ctx.fillRect(215,75,210,315);};
      frame();
      const timer=setInterval(frame,100);
      window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
      Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>canvas.captureStream(10),enumerateDevices:async()=>[{deviceId:'visual-camera',kind:'videoinput',label:'Visual camera',groupId:'visual'}]}});
    })()`);
  }
  const html = await (await fetch(server.base)).text();
  const origin = visual?.pairing ? captureOrigin : server.base;
  const frame = (await command('Page.getFrameTree')).frameTree.frame.id;
  await command('Page.setDocumentContent', {frameId: frame,
    html: html.replace('<head>', `<head><base href="${origin}/">`)});
  await until(`document.querySelector('.site-header, .auth-page, #retry-connection')`, 'application or authentication screen');
  await evaluate(`(async()=>{
    const style = document.createElement('style');
    style.textContent = ':root{--sans:Arial,sans-serif} *,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important;scroll-behavior:auto!important}';
    document.head.append(style);
    if(document.fonts?.ready) await document.fonts.ready;
  })()`);
  if (scenarioName.startsWith('menu-debug-')) {
    await until(`document.querySelector('#wcm-debug') && document.querySelector('#app > main:not(:has(> .ds-loading-state))')`, 'debug toolbar and collection');
    await evaluate(`(async()=>{
      const {toolbar}=await import(new URL('/__wcm_debug/bootstrap.js',document.baseURI).href);
      toolbar.destroy();
      const {mountToolbar}=await import(new URL('/__wcm_debug/toolbar.js',document.baseURI).href);
      const data=${JSON.stringify(debugFixture)};
      globalThis.__wcmVisualDebugToolbar=mountToolbar(()=>({...data,theme:document.documentElement.dataset.theme}),{interval:0});
    })()`);
  }
  if (visual?.pairing) {
    await until(visibleElement(route.includes('quick-capture') ? '.quick-capture-page' : '.collection-heading'), 'page before restoring capture credential');
    await evaluate(`(async()=>{
      const url = new URL('js/features/quick-capture-client.js',document.querySelector('script[type="module"][src]').src);
      const {saveCaptureConnection,saveCaptureDeviceName}=await import(url.href);
      saveCaptureDeviceName('Mein iPhone');
      saveCaptureConnection({},${JSON.stringify(visual.pairing.connection)});
      window.dispatchEvent(new Event('storage'));
    })()`);
    await until(visibleElement(route.includes('quick-capture') ? (visual.pairing.snapshot.role === 'producer' ? '[data-act="quick-capture-end"]' : '.quick-capture-page details summary') : '.capture-header-button'), 'restored capture credential');
  }
  for (const action of actions) {
    if (action?.waitFor) {
      await until(visibleElement(action.waitFor), action.waitFor);
      continue;
    }
    if (action?.remoteEdit) {
      const result = await requestJson(server.base, `/api/bottlings/${fixture.multiId}`, 'PATCH', {name: 'Serverseitig geänderter Name'});
      if (result.status !== 200) throw new Error('Unable to create the edit conflict');
      continue;
    }

    if (typeof action !== 'string' && action.hash) {
      await evaluate(`location.hash = '#wcm-import=' + encodeURIComponent(JSON.stringify(${JSON.stringify(action.hash)}))`);
      await settleCapture();
      continue;
    }
    const target = typeof action === 'string' ? action : action.press || action.fill || action.file || action.check;
    const expression = action.file ? `document.querySelector(${JSON.stringify(target)})` : visibleElement(target);
    await until(`(${expression}) && !(${expression}).disabled`, target);
    if (typeof action === 'string') {
      if (scenarioName === 'modal-flight-help' && action.includes('flight-plan-help')) {
        await evaluate(`(()=>{const form=document.querySelector('.flight-plan-form'); form.dataset.qaIdentity='original-dom'; form.querySelector('[data-flight-name]').value='Preserved flight';form.querySelector('[data-flight-notes]').value='Unsaved notes';})()`);
      }
      await evaluate(`(${expression}).click()`);
    } else if (action.file) {
      const data = action.fixture ? fixture.files[action.fixture].toString('base64') : Buffer.from(action.content || '').toString('base64');
      await evaluate(`(()=>{const field=${expression};const files=new DataTransfer();const bytes=Uint8Array.from(atob(${JSON.stringify(data)}),c=>c.charCodeAt(0));files.items.add(new File([bytes], ${JSON.stringify(action.name)}, {type:${JSON.stringify(action.mime || 'application/json')}}));field.files=files.files;field.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    } else if (action.check) {
      await evaluate(`(()=>{const field=${expression};if(!field.checked)field.click();})()`);
    } else if (action.press) {
      await evaluate(`(${expression}).focus({preventScroll:true})`);
      await key(action.key, action.key, action.key === 'Escape' ? 27 : 13);
    } else await evaluate(`(()=>{const field=${expression};field.value=${JSON.stringify(action.value)};field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await settleCapture();
  }
  if (scenario.notification === 'follow-up') {
    await evaluate(`(async()=>{const {toast}=await import(new URL('js/ui/notifications.js',document.querySelector('script[type="module"][src]').src).href);toast('Flasche erfasst',false,undefined,{label:'Schnellerfassung öffnen',run:()=>{}});})()`);
  }
  // Filters open their own sub-panels below; the closed collection first
  // needs to have rendered actual cards, not only its toolbar.
  if (scenarioName.startsWith('collection-filters-')) await configureCollectionFilters(scenarioName);
  await until(visibleElement(selector), selector);
  if (scenario.camera) await until(`document.querySelector('#scan-reader video')?.readyState >= 2 && document.querySelector('#scan-error')?.dataset.status === 'warning'`, 'active scanner with deterministic no-code frame', 150);
}

/**
 * Opens every cask refinement using the actual planner controls.
 * @return {!Promise<void>} Completion of the expanded fixture setup.
 */
async function expandFlightPlanner() {
  await evaluate(`(()=>{
    const form = document.querySelector('.flight-plan-form');
    const select = (selector, value) => {
      const field = form.querySelector(selector);
      field.value = value;
      field.dispatchEvent(new Event('change', {bubbles:true}));
    };
    form.querySelector('.flight-plan-advanced > summary').click();
    select('[data-flight-plan-style]', 'discover');
    select('[data-flight-plan-cask-mode]', 'specific');
    select('[data-flight-plan-age-mode]', 'range');
    for (const input of form.querySelectorAll('[name^="flight-cask-group-"]')) {
      if (!input.checked) input.click();
    }
    for (const detail of form.querySelectorAll(
      '[data-flight-plan-cask-subtype-wrap]')) {
      if (!detail.open) detail.querySelector('summary').click();
      const first = detail.querySelector('input[type="checkbox"]');
      if (first && !first.checked) first.click();
    }
    const strict = form.querySelector('[name="flight-plan-strict"]');
    if (!strict.checked) strict.click();
    strict.focus({preventScroll:true});
    document.querySelector('#modal-root .dialog').scrollTop = 0;
  })()`);
  const expanded = await evaluate(`(()=>{
    const form = document.querySelector('.flight-plan-form');
    const groups = [...form.querySelectorAll('[name^="flight-cask-group-"]')];
    const details = [...form.querySelectorAll(
      '[data-flight-plan-cask-subtype-wrap]')];
    return groups.length > 0 && groups.every(el => el.checked) &&
      details.length > 0 && details.every(el => el.open && !el.hidden &&
        el.getBoundingClientRect().height > 0) &&
      ['.flight-plan-advanced', '[data-flight-plan-cask-group-wrap]',
        '[data-flight-plan-age-range-wrap]', '[data-flight-plan-strict-wrap]',
        '[data-flight-plan-unfamiliar-wrap]'].every(selector =>
        form.querySelector(selector).getBoundingClientRect().height > 0);
  })()`);
  if (!expanded) throw new Error('Expanded flight fixture is incomplete');
}

/**
 * Waits for layout and a completed rendering opportunity after capture mutations.
 * @return {Promise<void>} Resolves after two consecutive animation frames.
 */
async function settleCapture() {
  await evaluate(`(async()=>{
    await document.fonts?.ready;
    document.body.getBoundingClientRect();
    await new Promise(resolve => requestAnimationFrame(() =>
      requestAnimationFrame(() => resolve())));
  })()`);
}

/**
 * Emulates the browser's system preference instead of overriding the DOM.
 * Each isolated capture target follows the system theme; the real controller
 * updates the document and its controls even during asynchronous redraws.
 * @param {string} theme Requested light or dark appearance.
 * @return {Promise<void>} Completion of the application's theme transition.
 */
async function setCaptureTheme(theme) {
  await command('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: theme}]});
  await until(captureThemeMatches(theme), `applied ${theme} theme`);
}

/**
 * Verifies the effective theme and the current header control, including
 * authentication screens that have no theme-switching button.
 * @param {string} theme Requested capture theme.
 * @return {string} Boolean expression evaluated inside the capture target.
 */
function captureThemeMatches(theme) {
  return `(()=>{const theme=${JSON.stringify(theme)};const root=document.documentElement;
    const button=document.querySelector('[data-act="toggle-theme"]');
    return matchMedia('(prefers-color-scheme: '+theme+')').matches &&
      root.dataset.theme===theme && getComputedStyle(root).colorScheme===theme &&
      (!button || (button.hasAttribute('data-theme-mode') ?
        button.dataset.themeMode==='system' && !!button.querySelector('svg[data-theme-icon="system"]') :
        button.getAttribute('aria-pressed')===String(theme==='dark')));
  })()`;
}

// A failed decode may still be followed by the shared loader's bounded retries.
// Completion alone is not sufficient while its loading state remains active.
const imagesSettled = `[...document.images].filter(img=>img.getClientRects().length).every(img=>img.complete && !img.hasAttribute('data-photo-loading'))`;

/**
 * Forces native lazy images to load in the test only, waits for retries to
 * finish, then decodes the final successful sources before the screenshot.
 * Unexpected pending images fail the capture instead of producing random diffs.
 * @return {Promise<void>} Stable image rendering opportunity.
 */
async function settleCaptureImages() {
  await evaluate(`(async()=>{
    const images = [...document.images].filter(img=>img.getClientRects().length);
    for (const image of images) if (image.loading === 'lazy') image.loading = 'eager';
    await Promise.all(images.map(image=>image.decode().catch(()=>{})));
  })()`);
  await until(imagesSettled, 'completed image loading and retry state', 160);
  await evaluate(`Promise.all([...document.images].filter(img=>img.getClientRects().length && img.naturalWidth>0).map(img=>img.decode())).then(()=>true)`);
  await settleCapture();
}

/**
 * Checks the existing table scenarios against the representative real photo
 * and missing-photo fixtures. Older base versions still capture their table
 * normally; the new column is mandatory in the candidate.
 * @return {Promise<void>} Validated table geometry and settled thumbnail states.
 */
async function checkCollectionTablePhotos() {
  if (comparisonBase && !await evaluate(`document.querySelector('.collection-table-photo-cell') !== null`)) return;
  const valid = await evaluate(`(()=>{
    const table=document.querySelector('.collection-table-wrap table');
    const header=table?.tHead?.rows[0]?.cells[0];
    const rows=[...(table?.tBodies[0]?.rows || [])];
    if (!header?.matches('.collection-table-photo-cell') || header.querySelector('button') || header.hasAttribute('aria-sort')) return false;
    let real=0, missing=0;
    for (const row of rows) {
      const cell=row.cells[0], image=cell?.querySelector('.collection-table-photo > img');
      if (!cell?.matches('.collection-table-photo-cell') || !image?.complete || !image.naturalWidth || image.hasAttribute('data-photo-loading')) return false;
      const r=image.getBoundingClientRect(), c=cell.getBoundingClientRect(), f=image.parentElement.getBoundingClientRect();
      const padding=[r.left-f.left,r.top-f.top,f.right-r.right,f.bottom-r.bottom];
      const padded=padding.every(value=>Math.abs(value-4)<=0.1);
      const unpadded=padding.every(value=>Math.abs(value)<=0.1);
      if (!padded && !(${comparisonBase} && unpadded)) return false;
      if (Math.abs(f.width-48)>1 || Math.abs(f.height-60)>1 || c.width>66 || getComputedStyle(image).objectFit!=='contain' ||
          Math.abs(r.left+r.width/2-c.left-c.width/2)>1 || Math.abs(r.top+r.height/2-c.top-c.height/2)>1) return false;
      if (image.hasAttribute('data-photo-load') && new URL(image.src).searchParams.get('variant')==='thumb') real++;
      if (image.matches('.image-placeholder')) missing++;
    }
    return real>0 && missing>0;
  })()`);
  if (!valid) throw new Error('Collection table must contain centered, decoded thumbnails and static missing-photo placeholders');
}

/**
 * Measures a full-document capture without enlarging the layout viewport.
 * Image readiness is handled once for pages, menus and dialogs before this step.
 * @param {number} width Current viewport width in CSS pixels.
 * @return {Promise<{captureHeight: number, documentHeight: number}>} Measured document extent.
 */
async function fullPageGeometry(width) {
  await evaluate('scrollTo(0, 0)');
  await settleCapture();
  const geometry = await evaluate(`({width:innerWidth,height:innerHeight,
    scrollY,documentHeight:document.scrollingElement.scrollHeight})`);
  if (geometry.width !== width || geometry.height !== 1100 || geometry.scrollY !== 0 ||
      !Number.isInteger(geometry.documentHeight) || geometry.documentHeight > 20000) {
    throw new Error('Invalid full-page capture geometry: ' + JSON.stringify(geometry));
  }
  return {captureHeight: Math.max(1100, geometry.documentHeight), documentHeight: geometry.documentHeight};
}

/**
 * Measures the backdrop and its brightest possible composited RGB values.
 * @return {Promise<{dialog: number[], maximum: number[]}>} Viewport-relative dialog and backdrop colour bounds.
 */
async function expandedBackdrop() {
  return await evaluate(`(()=>{
    const dialog = document.querySelector('#modal-root .dialog');
    const overlay = dialog.closest('.overlay');
    const bounds = overlay.getBoundingClientRect();
    if (bounds.left > 0 || bounds.top > 0 ||
        bounds.right < innerWidth || bounds.bottom < innerHeight) {
      throw new Error('Expanded flight backdrop does not cover the viewport');
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = getComputedStyle(overlay).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    if (ctx.getImageData(0, 0, 1, 1).data[3] === 0) {
      throw new Error('Expanded flight backdrop is transparent');
    }
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1, 1);
    const rect = dialog.getBoundingClientRect();
    return {dialog: [rect.left, rect.top, rect.right, rect.bottom],
      maximum: [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)]};
  })()`);
}

/**
 * Enlarges the viewport to include the entire scrollable modal if needed.
 * @param {number} width Viewport width in CSS pixels.
 * @return {!Promise<number>} Actual capture viewport height.
 */
async function fitModal(width) {
  const required = await evaluate(`(()=>{
    const dialog = document.querySelector('#modal-root .dialog');
    return Math.ceil((dialog.scrollHeight + 12) / 0.94) + 32;
  })()`);
  const height = Math.max(HEIGHT, required);
  if (height > 20000) throw new Error('Modal exceeds maximum capture height');
  await command('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
  await evaluate(`document.querySelector('#modal-root .dialog').scrollTop = 0`);
  await settleCapture();
  const complete = await evaluate(`(()=>{
    const dialog = document.querySelector('#modal-root .dialog');
    const rect = dialog.getBoundingClientRect();
    return innerWidth === ${width} && innerHeight === ${height} &&
      dialog.scrollHeight <= dialog.clientHeight + 1 &&
      dialog.scrollWidth <= dialog.clientWidth + 1 &&
      rect.top >= 0 && rect.bottom <= innerHeight;
  })()`);
  if (!complete) {
    throw new Error('Modal is clipped or overflows');
  }
  return height;
}

/**
 * Builds the browser expression used to measure viewport overflow and element geometry.
 * @return {string} JavaScript expression that serializes page geometry for the visual test runner.
 */
function geometryExpression() {
  return `JSON.stringify((()=>{
    const rect = el => {
      if (!el) return null;
      const r=el.getBoundingClientRect();
      return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100);
    };
    return {overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
      main:rect(document.querySelector('main')),
      header:rect(document.querySelector('.site-header')),
      heading:rect(document.querySelector('.ds-page-header')),
      panel:rect(document.querySelector('.panel')),
      grid:rect(document.querySelector('[data-ds-detail-grid]')),
      field:rect(document.querySelector('[data-ds-detail-field]')),
      dialog:rect(document.querySelector('#modal-root .dialog')),
      footer:rect(document.querySelector('#modal-root .ds-modal-footer')),
      scrollbar:innerWidth-document.documentElement.clientWidth
    };
  })())`;
}

/**
 * Sends matching key-down and key-up protocol events for the requested key.
 *
 * @param {*} key Key used to select or group values.
 * @param {*} code Code used to identify a specific outcome.
 * @param {*} windowsVirtualKeyCode Windows virtual key code input for this
 * operation.
 * @return {!Promise<*>} Completion after dispatching both keyboard events.
 */
async function key(key, code, windowsVirtualKeyCode) {
  for (const type of ['keyDown', 'keyUp']) await command('Input.dispatchKeyEvent', {type, key, code, windowsVirtualKeyCode});
}

/**
 * Verifies the dirty-editor close contract through the actual choice modal.
 * Escape must first open the guard, Escape again must preserve the identical
 * parent DOM and values, and explicit Discard must finally close the editor.
 * @param {string} name Scenario identifier for interaction diagnostics.
 * @param {string=} discardParent Selector of an unchanged enclosing manager restored after discard.
 * @return {Promise<void>} Completion of the guarded dismissal checks.
 */
async function checkGuardedDismissal(name, discardParent) {
  const cancel = visibleElement('#modal-root [data-act="modal-choice"][data-choice="cancel"]');
  const discard = visibleElement('#modal-root [data-act="modal-choice"][data-choice="discard"]');
  const snapshot = `JSON.stringify([...document.querySelectorAll('#modal-root .dialog input, #modal-root .dialog select, #modal-root .dialog textarea')].map(el => [el.name, el.value, el.checked]))`;
  await evaluate(`globalThis.__wcmVisualGuardParent = document.querySelector('#modal-root .dialog')`);
  const before = await evaluate(snapshot);
  await key('Escape', 'Escape', 27);
  await until(`(${cancel}) && (${discard})`, `${name}: unsaved changes confirmation`);
  if (!await evaluate(`document.activeElement === (${cancel}) && Boolean(document.querySelector('main')?.closest('[inert]'))`)) {
    throw new Error(`${name}: guard focus or background lock is incorrect`);
  }
  await key('Tab', 'Tab', 9);
  if (!await evaluate(`Boolean(document.activeElement?.closest?.('#modal-root .dialog'))`)) {
    throw new Error(`${name}: Tab escaped the unsaved changes confirmation`);
  }
  await key('Escape', 'Escape', 27);
  await until(`document.querySelector('#modal-root .dialog') === globalThis.__wcmVisualGuardParent`, `${name}: restored dirty editor`);
  if (await evaluate(snapshot) !== before) throw new Error(`${name}: cancelling the guard lost draft values`);
  if (!await evaluate(`Boolean(document.activeElement?.closest?.('#modal-root .dialog')) && Boolean(document.querySelector('main')?.closest('[inert]'))`)) {
    throw new Error(`${name}: cancelling the guard lost editor focus or background lock`);
  }
  await key('Escape', 'Escape', 27);
  await until(discard, `${name}: second unsaved changes confirmation`);
  await evaluate(`(${discard}).click()`);
  if (discardParent) {
    await until(visibleElement(`#modal-root ${discardParent}`), `${name}: enclosing manager restored`);
    if (await evaluate(`document.querySelector('#modal-root .dialog') === globalThis.__wcmVisualGuardParent`)) throw new Error(`${name}: discarded editor was retained`);
    await checkCleanDismissal(name);
  } else await until(`!document.querySelector('#modal-root .dialog')`, `${name}: discarded editor closed`);
  interactionChecks.push(`${name}: dirty Escape, preserved parent DOM and values on cancel, explicit discard`);
}

/**
 * Closes an unchanged editor and rejects an unexpected dirty confirmation.
 * @param {string} name Scenario identifier for diagnostics.
 * @return {Promise<void>} Completion of direct Escape dismissal.
 */
async function checkCleanDismissal(name) {
  await key('Escape', 'Escape', 27);
  await until(`!document.querySelector('#modal-root .dialog') || document.querySelector('#modal-root [data-act="modal-choice"]')`, `${name}: closed clean modal`);
  if (await evaluate(`Boolean(document.querySelector('#modal-root .dialog'))`)) {
    throw new Error(`${name}: unexpected unsaved changes confirmation for a clean modal`);
  }
}

/**
 * Exercises the backup editor on the guard-enabled candidate and comparison
 * base without changing its screenshot. The base may predate the fix for
 * capturing its initial provider controls; the candidate must additionally
 * prove that an unchanged and a reverted profile both close directly.
 * @param {boolean} guardAvailable Whether the target uses the shared guard.
 * @return {Promise<void>} Completion of clean and deliberately dirty checks.
 */
async function checkBackupProfileDismissal(guardAvailable) {
  const name = 'modal-backup-profile';
  const form = visibleElement('#backup-profile-form');
  const trigger = visibleElement('[data-act="backup-new"]');
  const provider = '#backup-profile-form [name="provider"]';
  const original = await evaluate(`document.querySelector(${JSON.stringify(provider)}).value`);
  const other = await evaluate(`[...document.querySelector(${JSON.stringify(provider)}).options].find(option => option.value !== ${JSON.stringify(original)} && !option.disabled)?.value`);
  if (!other) throw new Error('Backup profile fixture lacks an alternative provider');
  /**
   * Changes the actual provider control and dispatches its native change event.
   * @param {string} value Provider option to activate.
   * @return {Promise<void>} Completion of provider-specific field updates.
   */
  async function selectProvider(value) {
    await evaluate(`(()=>{const field=document.querySelector(${JSON.stringify(provider)});field.value=${JSON.stringify(value)};field.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await settleCapture();
  }

  /**
   * Reopens the new-profile editor using its visible application action.
   * @return {Promise<void>} Restored editor readiness.
   */
  async function reopen() {
    await until(trigger, 'backup profile action');
    await evaluate(`(${trigger}).click()`);
    await until(form, 'reopened backup profile');
    await settleCapture();
  }
  if (!comparisonBase || !guardAvailable) {
    await checkCleanDismissal(name);
    if (!guardAvailable) return;
    await reopen();
  }
  await selectProvider(other);
  await checkGuardedDismissal(name);
  if (!comparisonBase) {
    await reopen();
    await selectProvider(other);
    await selectProvider(original);
    await checkCleanDismissal(name);
    interactionChecks.push(`${name}: untouched and reverted provider controls close without confirmation`);
  }
}

/**
 * Validates focus, Tab trapping, nested restoration and the applicable close
 * contract for every modal scenario without bypassing the application guard.
 * @param {{name: string, guardedDismissal?: boolean, parentModal?: string, discardParentModal?: string}} scenario Captured visual state.
 * @return {Promise<void>} Completion of modal interaction checks.
 */
async function checkModalInteractions(scenario) {
  const {name} = scenario;
  if (!name.startsWith('modal-')) return;
  const focus = await evaluate(`Boolean(document.activeElement?.closest?.('#modal-root .dialog'))`);
  if (!focus) throw new Error(`${name}: initial focus escaped the modal`);
  await evaluate(`document.querySelector('#modal-root .ds-modal-close').focus({preventScroll:true})`);
  await key('Tab', 'Tab', 9);
  if (!await evaluate(`Boolean(document.activeElement?.closest?.('#modal-root .dialog'))`))
    throw new Error(`${name}: Tab escaped modal focus trap`);
  const parentSelector = scenario.parentModal || {
    'modal-shelf-edit': '.warehouse-furniture-manager',
    'modal-warehouse-photo': '.warehouse-furniture-manager',
    'modal-furniture-bulk-edit': '.warehouse-furniture-bulk-manager',
    'modal-new-bottling': '#new-bottle-choice-form',
    'modal-flight-help': '[data-flight-name]',
  }[name];
  if (parentSelector) {
    await key('Escape', 'Escape', 27);
    await until(visibleElement(`#modal-root ${parentSelector}`), `${name}: restored parent modal`);
  }
  if (name === 'modal-flight-help') {
    const original = await evaluate(
      `(()=>{const f=document.querySelector('#modal-root .flight-plan-form');return f?.dataset.qaIdentity==='original-dom' && f.querySelector('[data-flight-name]').value==='Preserved flight' && f.querySelector('[data-flight-notes]').value==='Unsaved notes';})()`);
    if (!original) throw new Error('Nested help modal lost the original parent DOM or unsaved field values');
    interactionChecks.push('Flight help: same form DOM and unsaved values restored after Escape');
  }
  const guardAvailable = existsSync(path.join(ROOT, 'public/js/ui/edit-guard.js'));
  if (name === 'modal-backup-profile') {
    await checkBackupProfileDismissal(!comparisonBase || guardAvailable);
  } else if (expectsGuardedDismissal(scenario, comparisonBase, guardAvailable)) {
    await checkGuardedDismissal(name, scenario.discardParentModal);
  } else {
    await checkCleanDismissal(name);
  }
  if (await evaluate(`Boolean(document.querySelector('main')?.closest('[inert]') || document.querySelector('header')?.closest('[inert]'))`))
    throw new Error(`${name}: background remained inert after dismissal`);
  interactionChecks.push(`${name}: initial focus, Tab trap, Escape and background restoration`);
  if (name === 'modal-new') {
    const before = await evaluate(
      `(()=>{document.querySelector('main').style.minHeight='1900px';scrollTo({top:520,behavior:'instant'});const r=document.querySelector('main').getBoundingClientRect();return {scroll:scrollY,left:r.left,width:r.width};})()`);
    if (before.scroll < 400) throw new Error('Could not establish nonzero background scroll');
    for (let cycle = 0; cycle < 3; cycle++) {
      await evaluate(
        `(()=>{const el=document.querySelector('header [data-act="new"]');el.focus({preventScroll:true});el.click()})()`);
      await until(`document.querySelector('#modal-root .dialog')`, 'reopened modal');
      const during = await evaluate(
        `(()=>{const r=document.querySelector('main').getBoundingClientRect();return {left:r.left,width:r.width};})()`);
      if (Math.abs(during.left - before.left) > 1 || Math.abs(during.width - before.width) > 1) throw new Error('Modal scrollbar produced a horizontal layout jump');
      await key('Escape', 'Escape', 27);
      await until(`!document.querySelector('#modal-root .dialog')`, 'closed reopened modal');
      const after = await evaluate(`({scroll:scrollY,focus:document.activeElement.matches('header [data-act="new"]')})`);
      if (Math.abs(after.scroll - before.scroll) > 1 || !after.focus) throw new Error(`Modal cycle ${cycle} lost scroll or focus`);
    }
    interactionChecks.push('New modal: 3 reopen/close cycles at nonzero background scroll, no geometry jump');
  }
}

/**
 * Seeds the collection and warehouse fixtures used by the visual regression scenarios.
 * @return {!Promise<*>} Identifiers of the seeded collection and warehouse fixtures.
 */
async function seedFixtures() {
  const distillery = await requestJson(server.base, '/api/distilleries', 'POST', {name: 'Visual Islay Distillery', latitude: 55.76, longitude: -6.43});
  if (distillery.status !== 201) throw new Error('Unable to seed distillery');
  const partial = await requestJson(server.base, '/api/bottlings', 'POST', {
    name: 'Designsystem Partially Filled',
    firstBottle: {inventoryNumber: '001230', status: 'closed'},
  });
  const full = await requestJson(server.base, '/api/bottlings', 'POST', {
    name: 'Designsystem Test Bottle',
    whiskyType: 'single_malt',
    distilleryIds: [distillery.data.id],
    subtitle: 'Visual reference release', tags: ['Favorit'],
    coloured: false, chillFiltered: false, caskStrength: true, singleCask: true, coreRange: true,
    whiskybaseUrl: 'https://www.whiskybase.com/whiskies/whisky/12345', whiskybaseId: '12345',
    abv: 46,
    volumeMl: 700,
    description: 'Ein Beschreibungstext mit mehreren Zeilen.\nDie zweite Zeile.',
    firstBottle: {
      inventoryNumber: '001234',
      status: 'closed',
      purchaseDate: '2026-11-01',
      purchasePrice: 49.9,
      merchant: 'Test Store',
      comment: 'Diese Flasche ist nur eine Testreferenz.',
    },
  });
  if (partial.status !== 201 || full.status !== 201) throw new Error('Unable to seed visual test data');
  const fullId = full.data.bottling.id;
  const tasting = await requestJson(
    server.base,
    `/api/bottlings/${fullId}/tastings`,
    'POST',
    {
      title: 'Vergleichsverkostung', tastedOn: date, rating: 85, whiskyColor: 'amber',
      flavorProfile: {woody: 6, smoky: 2, cereal: 3, fruity: 4, peaty: 5, floral: 2, medicinal: 1, winey: 2, feinty: 0, sulphury: 0},
      tastingNotes: {
        nose: 'Reife Früchte',
        palate: 'Vanille und Eiche',
        finish: 'Lang und angenehm',
      },
      ratingComment: 'Rund und harmonisch',
    }
  );
  if (tasting.status !== 201) throw new Error('Unable to seed tasting: ' + JSON.stringify(tasting.data));
  const long = await requestJson(server.base, '/api/bottlings', 'POST', {
    name: 'A very long single malt whisky title with numerous words, exceptional descriptors and a deliberately overflowing-looking name to test responsive line breaks in every interface language',
    description: 'An extended description that must not produce horizontal overflow. '.repeat(12),
    firstBottle: {inventoryNumber: '001235', status: 'closed'},
  });
  if (long.status !== 201) throw new Error('Unable to seed long-title fixture');
  return {
    bottleId: full.data.bottle.id,
    partialId: partial.data.bottling.id,
    fullId,
    tastingId: tasting.data.id,
    longId: long.data.bottling.id,
  };
}

/**
 * Seeds dedicated collection-filter fixtures after the existing scenarios so their images stay comparable.
 * @return {Promise<void>} Completion of fixture creation.
 */
async function seedCollectionFilters() {
  const labels = ['Favorit', 'Rarität', 'Eine lange Tag-Bezeichnung für den responsiven Umbruch', 'X'.repeat(60),
    ...Array.from({length: 16}, (_, i) => `Sammlung ${String(i + 1).padStart(2, '0')}`)];
  const created = await requestJson(server.base, '/api/bottlings', 'POST', {
    name: 'Designsystem Filter Fixture', tags: labels,
    firstBottle: {inventoryNumber: '001236', status: 'closed', tags: ['Geschenk', 'Favorit']},
  });
  if (created.status !== 201) throw new Error('Unable to seed collection filter fixture');
  const tasting = await requestJson(server.base, `/api/bottlings/${created.data.bottling.id}/tastings`, 'POST', {
    tastedOn: date, rating: 85, flavorProfile: {woody: 4, smoky: 7, cereal: 3, peaty: 5, fruity: 6, floral: 2, medicinal: 1, winey: 2, feinty: 0, sulphury: 0},
  });
  if (tasting.status !== 201) throw new Error('Unable to seed collection filter tasting');
}

/**
 * Seeds representative photos, a saved view, tasting flights and an occupied
 * warehouse. All writes use the target application's ordinary test API.
 * @param {!Object} fixture Existing collection identifiers.
 * @return {Promise<void>} Completion of the richer fixture setup.
 */
async function seedAdditionalFixtures(fixture) {
  /**
   * Creates or updates a fixture, failing explicitly on an unexpected response.
   * @param {string} endpoint API path.
   * @param {string} method HTTP method.
   * @param {!Object} body Test fixture data.
   * @param {number=} status Expected successful status.
   * @return {Promise<*>} Actual API payload.
   */
  async function seed(endpoint, method, body, status = 201) {
    const result = await requestJson(server.base, endpoint, method, body);
    if (result.status !== status) throw new Error(`Visual fixture ${endpoint}: ${result.status} ${JSON.stringify(result.data)}`);
    return result.data;
  }
  // Use the visual-only flat color fixture whose pixels survive WebP q82
  // unchanged. The shared import fixture develops chroma blocks at its corner.
  const photo = 'data:image/png;base64,' + readFileSync(new URL('../tests/fixtures/visual-photo-reference.png', import.meta.url)).toString('base64');
  await seed(`/api/bottles/${fixture.bottleId}/photos`, 'POST', {image: photo});
  await seed(`/api/bottles/${fixture.bottleId}/files`, 'POST', {filename: 'Beleg.png', data: photo});
  const external = await seed('/api/external-tastings', 'POST', {bottling: {name: 'External reference whisky', abv: 48}, tastedOn: date, rating: 88});
  fixture.externalId = external.id;
  const flight = await seed('/api/tasting-flights', 'POST', {name: 'Islay Vergleich', date, notes: 'Zwei Verkostungen'});
  fixture.flightId = flight.id;
  await seed(`/api/tasting-flights/${flight.id}/tastings`, 'PUT', {tastingIds: [fixture.tastingId, external.id]}, 200);
  const planned = await seed('/api/tasting-flights', 'POST', {name: 'Geplanter Flight', date, phase: 'planned', planItems: [{bottlingId: fixture.fullId, bottleId: fixture.bottleId, reason: 'manual'}]});
  fixture.plannedId = planned.id;
  const room = await seed('/api/warehouse/rooms', 'POST', {name: 'Testlager', width: 4, height: 3});
  fixture.roomId = room.id;
  await seed('/api/warehouse/rooms', 'POST', {name: 'Zweites Lager', width: 3, height: 3});
  const furniture = await seed(`/api/warehouse/rooms/${room.id}/furniture`, 'POST', {name: 'Testregal', type: 'regal', x: .2, y: .2, width: 1.2, depth: .5, rotation: 0, elevation: 0, itemHeight: 1.8});
  fixture.furnitureId = furniture.id;
  await seed(`/api/warehouse/furniture/${furniture.id}/photos`, 'POST', {image: photo});
  const shelf = await seed(`/api/warehouse/furniture/${furniture.id}/shelves`, 'POST', {name: 'Fach 1', capacity: 5});
  fixture.shelfId = shelf.id;
  await seed(`/api/warehouse/bottles/${fixture.bottleId}`, 'PUT', {shelfId: shelf.id}, 200);
  const backup = await fetch(server.base + '/api/backups', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Backup-Admin-Token': backupToken}, body: JSON.stringify({name: 'Testbackup', provider: 'local', format: 'zip', targetPath: 'usb/sammlung', enabled: true, schedule: {frequency: 'daily', hour: 3, minute: 15, weekday: 1}, retention: {daily: 7, weekly: 4, monthly: 12}})});
  if (backup.status !== 201) throw new Error(`Visual backup fixture: ${backup.status}`);
  await seed('/api/settings/saved-views', 'PUT', {views: [{id: 'visual-view', name: 'Testansicht', filters: {search: '', status: 'all', completion: 'all', distillery: 'all', rating: 'all', volumeType: 'all', profileMissing: false}, display: {sort: 'name', view: 'cards', mode: 'bottlings', columns: {bottlings: [], bottles: []}}}]}, 200);
}

/**
 * Initializes real, isolated server sessions for the authenticated visual states.
 * The test bridge supplies the cookie only to the same test server; the browser
 * document remains the existing about:blank isolation environment.
 * @return {Promise<Record<string, string>>} Session cookies by fixture role.
 */
async function seedAuthSessions() {
  /**
   * Runs an authentication fixture request and returns its response and cookie.
   * @param {string} endpoint API path.
   * @param {string} method HTTP verb.
   * @param {!Object} data Fixture credentials or setting.
   * @param {string=} cookie Existing fixture session.
   * @return {Promise<{cookie: string, data: *}>} Successful response.
   */
  async function auth(endpoint, method, data, cookie = '') {
    const response = await fetch(server.base + endpoint, {method, headers: {'Content-Type': 'application/json', Cookie: cookie}, body: JSON.stringify(data)});
    const result = await response.json();
    if (!response.ok) throw new Error(`Visual auth fixture ${endpoint}: ${response.status}`);
    return {cookie: response.headers.get('set-cookie')?.split(';')[0] || cookie, data: result};
  }
  const initial = await auth('/api/auth/login', 'POST', {username: 'admin', password: server.initialPassword});
  const admin = await auth('/api/auth/password', 'POST', {currentPassword: server.initialPassword, newPassword: 'Visual-Admin-2026!'}, initial.cookie);
  const temp = 'Visual-Temporary-2026!';
  await auth('/api/auth/users', 'POST', {username: 'collector', password: temp}, admin.cookie);
  await auth('/api/auth/users', 'POST', {username: 'new-collector', password: temp}, admin.cookie);
  const firstUser = await auth('/api/auth/login', 'POST', {username: 'collector', password: temp});
  const user = await auth('/api/auth/password', 'POST', {currentPassword: temp, newPassword: 'Visual-Collector-2026!'}, firstUser.cookie);
  const temporary = await auth('/api/auth/login', 'POST', {username: 'new-collector', password: temp});
  await auth('/api/auth/config', 'PATCH', {required: true}, admin.cookie);
  return {anonymous: '', admin: admin.cookie, user: user.cookie, temporary: temporary.cookie};
}

/**
 * Configures the actual filter controls, checking that the intended state was reached before capture.
 * @param {string} name Filter scenario identifier.
 * @return {Promise<void>} Completion of filter interactions.
 */
async function configureCollectionFilters(name) {
  await until(`document.querySelector('.whisky-card')`, 'populated collection');
  if (name === 'collection-filters-closed') {
    await until(`document.querySelector('[data-act="toggle-collection-filters"]').getAttribute('aria-expanded') === 'false'`, 'closed filters');
    return;
  }
  await evaluate(`document.querySelector('[data-act="toggle-collection-filters"]').click()`);
  await until(`!document.querySelector('#collection-general-filter').hidden`, 'general filters');
  if (name === 'collection-filters-general') return;
  if (name !== 'collection-filters-tags') {
    await evaluate(`document.querySelector('[data-act="toggle-collection-filter-panel"][data-filter-panel="flavor"]').click()`);
    await until(`!document.querySelector('#collection-flavor-filter').hidden`, 'flavor filters');
    // Loading the flavor controller is asynchronous. A visible panel can still
    // contain no controls until its lazy module has rendered the editor.
    await until(`Boolean(document.querySelector('#collection-flavor-filter [data-flavor-profile-status][value="with"]') && document.querySelector('#collection-add-flavor-axis'))`, 'loaded flavor filter controls');
    await evaluate(`document.querySelector('label:has([data-flavor-profile-status][value="with"])').click()`);
    await until(`document.querySelector('[data-flavor-profile-status][value="with"]')?.checked === true`, 'profile presence filter');
    for (const [axis, min, max] of [['smoky', 4, 9], ['fruity', 2, 8], ['peaty', 3, 7]]) {
      await until(`Boolean(document.querySelector('#collection-add-flavor-axis option[value="${axis}"]'))`, `${axis} option`);
      await evaluate(`(()=>{
        const select = document.querySelector('#collection-add-flavor-axis');
        select.value = ${JSON.stringify(axis)};
        select.dispatchEvent(new Event('change', {bubbles: true}));
      })()`);
      await until(`Boolean(document.querySelector('[data-flavor-axis="${axis}"][data-flavor-part="min"]') && document.querySelector('[data-flavor-axis="${axis}"][data-flavor-part="max"]'))`, `${axis} range inputs`);
      for (const [part, value] of [['min', min], ['max', max]]) {
        await evaluate(`(()=>{
          const input = document.querySelector('[data-flavor-axis="${axis}"][data-flavor-part="${part}"]');
          input.value = ${value};
          input.dispatchEvent(new Event('input', {bubbles: true}));
          input.dispatchEvent(new Event('change', {bubbles: true}));
        })()`);
      }
    }
    await until(`document.querySelectorAll('.collection-flavor-row').length === 3 && document.querySelectorAll('.collection-filter-chip').length === 4 && document.querySelectorAll('.whisky-card').length === 1`, 'three active flavor ranges');
    if (name === 'collection-filters-flavor') return;
  }
  await evaluate(`document.querySelector('[data-act="toggle-collection-filter-panel"][data-filter-panel="tags"]').click()`);
  await until(`!document.querySelector('#collection-tag-filter').hidden && document.querySelectorAll('[data-tag-filter-choice]').length >= 20`, 'large tag catalog');
  if (name === 'collection-filters-combined') {
    await evaluate(`document.querySelector('[data-tag-filter-choice][value="' + 'X'.repeat(60) + '"]').click(); document.querySelector('[data-tag-filter-choice][value="Geschenk"]').click()`);
    await until(`document.querySelectorAll('[data-tag-filter-choice][aria-pressed="true"]').length === 2 && document.querySelectorAll('.collection-filter-chip').length === 6 && document.querySelectorAll('.whisky-card').length === 1`, 'combined filters');
  }
}

/**
 * Validates the visible filter panel and its scrollable tag list at the actual screenshot width.
 * @return {Promise<void>} Completion of overflow and stacking checks.
 */
async function checkCollectionFilterLayout() {
  const issues = await evaluate(`(()=>{
    const errors = [];
    const visible = element => element && element.getClientRects().length > 0;
    for (const element of document.querySelectorAll('.collection-filter-primary, .collection-filter-section-bar, .collection-filter-panel, .collection-tag-choices, .collection-filter-active')) {
      if (visible(element) && element.scrollWidth > element.clientWidth + 1) errors.push(element.className + ': horizontal overflow');
    }
    const rows = [...document.querySelectorAll('.collection-flavor-row')].filter(visible).map(row => row.getBoundingClientRect());
    if (rows.some((row, i) => i && row.top < rows[i - 1].bottom - 1)) errors.push('flavor axes must stack vertically');
    return errors;
  })()`);
  if (issues.length) throw new Error(issues.join('; '));
}

/** Moves the actual zoomed photo using Chromium mouse events, not CSS injection. */
async function panPhoto() {
  const rect = await evaluate(`(()=>{const stage=document.querySelector('.photo-lightbox-stage');const r=stage.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await command('Input.dispatchMouseEvent', {type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', buttons: 1, clickCount: 1});
  await command('Input.dispatchMouseEvent', {type: 'mouseMoved', x: rect.x + 45, y: rect.y + 35, button: 'left', buttons: 1});
  await command('Input.dispatchMouseEvent', {type: 'mouseReleased', x: rect.x + 45, y: rect.y + 35, button: 'left', buttons: 0, clickCount: 1});
  await settleCapture();
  const moved = await evaluate(`(()=>{const image=document.querySelector('.photo-lightbox-image');const m=new DOMMatrixReadOnly(getComputedStyle(image).transform);return m.a>1&&(Math.abs(m.e)>1||Math.abs(m.f)>1);})()`);
  if (!moved) throw new Error('Zoomed photo did not pan');
}

/**
 * Validates modal-like progress overlays independently of the ordinary modal stack.
 * @param {!Object} scenario Captured state.
 * @return {Promise<void>} Completed interaction check.
 */
async function checkExtendedOverlay(scenario) {
  if ((scenario.name === 'operation-backup-manual-minimized' || (comparisonBase && scenario.name === 'operation-photo-upload')) && await evaluate(`Boolean(document.querySelector('.operation-toast'))`)) {
    await key('Escape', 'Escape', 27);
    if (!await evaluate(`Boolean(document.querySelector('.operation-toast')) && !document.querySelector('dialog.operation-statuses:modal')`)) throw new Error('Background progress blocked navigation or disappeared');
    interactionChecks.push(`${scenario.name}: persistent non-modal progress`);
  } else if (scenario.name.startsWith('operation-')) {
    await key('Escape', 'Escape', 27);
    if (!await evaluate(`Boolean(document.querySelector('dialog.operation-statuses:modal'))`)) throw new Error('In-flight operation was dismissible');
    interactionChecks.push(`${scenario.name}: native progress modal remains open on Escape`);
    if (scenario.name === 'operation-photo-upload' && !comparisonBase && await evaluate(`Boolean(document.querySelector('.operation-minimize'))`)) throw new Error('Photo upload must not offer minimization');
    if (scenario.name === 'operation-backup-manual') {
      const fits = await evaluate(`(()=>{const b=document.querySelector('.operation-minimize');const r=b.getBoundingClientRect();const d=b.closest('dialog').getBoundingClientRect();return r.height>=44&&r.right<=d.right&&r.left>d.left+d.width/2;})()`);
      if (!fits) throw new Error('Minimization action does not fit the dialog footer');
      await evaluate(`document.querySelector('.operation-minimize').click()`);
      if (!await evaluate(`Boolean(document.querySelector('.operation-toast-group .operation-toast')) && !document.querySelector('dialog.operation-statuses:modal')`)) throw new Error('Minimization did not move progress into the task group');
    }
  } else if (scenario.name === 'warehouse-3d-fullscreen') {
    await key('Escape', 'Escape', 27);
    await until(`!document.documentElement.classList.contains('warehouse-fullscreen-active')`, 'closed fullscreen');
  }
}

/**
 * Populates independent cask records only for the cask capture scenarios.
 * @param {!Object} fixture Existing fixture identifiers.
 * @return {Promise<void>} Completed real API fixture.
 */
async function seedCaskFixtures(fixture) {
  const root = '/api/cask-participations';
  const create = await requestJson(server.base, root, 'POST', {name: 'Fassbundle 2024', provider: 'Beispielabfüller', reference: 'Anteilsschein Nr. 42', acquiredOn: '2024-03-15', price: 400, currency: 'EUR'});
  if (create.status !== 201) throw Error('Cask contract fixture failed');
  fixture.caskId = create.data.id;
  const target = root + '/' + fixture.caskId;
  for (const [suffix, data] of [
    ['/positions', {name: 'Fass 1 · Glenallachie', kind: 'bottles', expected: 2, phase: 'maturing', caskNumber: '123', caskType: 'First Fill Oloroso Hogshead', distilledOn: '2016-05-12', expectedOn: '2025-12'}],
    ['/positions', {name: 'Fass 2 · Benrinnes', kind: 'bottles', expected: 2, phase: 'maturing', caskNumber: '456', caskType: 'Bourbon Barrel', distilledOn: '2019-09-08', expectedOn: '2029'}],
    ['/files', {filename: 'Anteilsschein.txt', data: 'data:text/plain;base64,Y2VydGlmaWNhdGU='}],
  ]) {
    // New positions are guarded by the participation's metadata validator;
    // documents are independent attachments and accept the same optional header.
    const current = await requestJson(server.base, root);
    const revision = current.data.contracts.find(item => item.id === fixture.caskId)?.editRevision;
    if (!revision) throw Error('Cask fixture revision is missing');
    const result = await fetch(server.base + target + suffix, {method: 'POST', headers: {'Content-Type': 'application/json', 'If-Match': revision}, body: JSON.stringify(data)});
    if (result.status !== 201) throw Error('Cask position or document fixture failed: ' + await result.text());
  }
  const other = await requestJson(server.base, root, 'POST', {name: 'Einzelfassbeteiligung', provider: 'Beispielabfüller', reference: 'Anteilsschein Nr. 18', acquiredOn: '2025-06-20', price: 180, currency: 'EUR'});
  if (other.status !== 201) throw Error('Second cask fixture failed');
  const current = await requestJson(server.base, root);
  const revision = current.data.contracts.find(item => item.id === other.data.id)?.editRevision;
  if (!revision) throw Error('Second cask fixture revision is missing');
  const response = await fetch(server.base + root + '/' + other.data.id + '/positions', {method: 'POST', headers: {'Content-Type': 'application/json', 'If-Match': revision}, body: JSON.stringify({name: 'Craigellachie', kind: 'fraction', percent: 2, expected: 2, phase: 'maturing', caskType: 'Refill Sherry Butt', caskNumber: '789', expectedOn: '2028'})});
  if (response.status !== 201) throw Error('Second cask position fixture failed: ' + await response.text());
}

try {
  mkdirSync(ARTIFACTS, {recursive: true});
  if (update) mkdirSync(BASELINES, {recursive: true});
  if (selectedNames.some(name => !plannedScenarios().some(scenario => scenario.name === name))) throw new Error('Unknown focused scenario name');
  await boot();
  if (capture) {
    rmSync(CAPTURES, {recursive: true, force: true});
    mkdirSync(CAPTURES, {recursive: true});
  }
  if (!update && !capture) {
    const manifestPath = path.join(BASELINES, 'manifest.json');
    if (!existsSync(manifestPath)) throw new Error('Approved visual manifest is missing. Baselines must be reviewed locally.');
    const baselineBrowser = JSON.parse(readFileSync(manifestPath, 'utf8')).browser;
    const warning = browserWarning(browserVersion, baselineBrowser, pixels);
    if (warning) {
      warnings.push(warning);
      console.warn(`VISUAL NOTICE: ${warning}`);
    }
  }
  if (update) {
    writeFileSync(path.join(BASELINES, 'manifest.json'), JSON.stringify({
      description: 'Explicitly approved design-system baseline. Do not rewrite in CI.',
      source: 'corrected Phase-5 UI baseline', browser: browserVersion,
      snapshotClock, timezone: 'Europe/Berlin', locale: 'de-DE',
      dimensions: {widths, height: HEIGHT, scale: 1}, themes,
      scenarios: targetScenarios.map(({name}) => name),
      captureIds: plannedIds(),
      note: 'Arial/sans-serif fallback, animation/transition and caret suppression only during capture',
    }, null, 2) + '\n');
  }
  let fixture = {};
  let extended = false;
  const seededFeatures = new Set();
  let sessions;
  for (const [feature, suffix] of [['quick-capture', ''], ['quick-capture-header', '/status']]) {
    if (plannedScenarios().some(scenario => scenario.baseFeature === feature) && !await supportsCapture(server.base, suffix)) {
      throw new Error(`Missing API required by the target catalog: ${feature}`);
    }
  }
  let debugServerStarted = false;
  for (const scenario of plannedScenarios()) {
    if (scenario.debug && !debugServerStarted) {
      await startDebugVisualServer();
      debugServerStarted = true;
    }
    const {name, ready, actions} = scenario;
    if (name === 'bottling-partial' || (focused && !scenario.debug && !scenario.extended && !fixture.fullId && name !== 'collection-empty')) {
      fixture = await seedFixtures();
      await seedCollectionFilters();
      await seedAdditionalFixtures(fixture);
    }
    if (scenario.extended && !extended) {
      // Extended scenarios have an independent, anonymous store. Existing
      // authenticated captures retain their original data and background.
      sessionCookie = '';
      await closeCaptureTarget();
      await server.stop();
      process.env.BACKUP_CONTROL_DIR = path.join(scratch, 'extended-backup-control');
      process.env.BACKUP_TARGET_ROOT = path.join(scratch, 'extended-backup-targets');
      server = await startTestServer();
      fixture = await seedFixtures();
      await seedCollectionFilters();
      await seedAdditionalFixtures(fixture);
      Object.assign(fixture, await seedExtendedFixtures(server, scratch));
      seededFeatures.clear();
      extended = true;
    }
    await seedDeclaredVisualFixtures([scenario], visualFeatureFixtures(server.base), seededFeatures);
    if (scenario.name.startsWith('cask-') && !fixture.caskId) await seedCaskFixtures(fixture);
    if (scenario.session && !sessions) {
      sessions = await seedAuthSessions();
      if (plannedScenarios().some(scenario => scenario.baseFeature === 'auth-user-role') && !await supportsAuthRoleChange(server.base, sessions.admin)) {
        throw new Error('Missing API required by the target catalog: auth-user-role');
      }
    }
    connectionFailure = name === 'connection-failed';
    sessionCookie = scenario.session ? sessions[scenario.session] : '';
    const route = fixtureRoute(scenario.route, fixture);
    const collectionFilterScenario = name.startsWith('collection-filters-');
    const modalScenario = name.startsWith('modal-');
    const menuScenario = name.startsWith('menu-');
    try {
      await render(route, ready, actions, scenario, fixture);
      if (name === 'modal-flight-expanded') await expandFlightPlanner();
    } catch (error) {
      problems.push(`${name}: ${error.message}`);
      console.error('FAIL', name, error.message); continue;
    }
    for (const [width, theme] of captureMatrix(scenario)) {
      const id = `${name}__${width}__${theme}`;
      try {
        await command('Emulation.setDeviceMetricsOverride', {width, height: HEIGHT, deviceScaleFactor: 1, mobile: false});
        await setCaptureTheme(theme);
        if (scenario.debug) await evaluate('globalThis.__wcmVisualDebugToolbar.refresh()');
        await settleCapture();
        await until(visibleElement(ready), ready);
        if (scenario.debug && !await evaluate(`(()=>{const r=document.querySelector('#wcm-debug').getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=0&&Math.abs(r.bottom-innerHeight)<=1;})()`)) throw new Error('Debug toolbar does not fit the viewport');
        if (collectionFilterScenario) await checkCollectionFilterLayout();
        if (name === 'warehouse') {
            await until(`[...document.querySelectorAll('.warehouse-room-preview')].every(el => el.dataset.previewState === 'ready')`, 'rendered 3D room previews');
          }
        let captureHeight = HEIGHT;
        if (modalScenario) captureHeight = await fitModal(width);
        if (scenario.panPhoto) await panPhoto();
        if (menuScenario) {
            await evaluate(`(${visibleElement(ready)}).scrollIntoView({block:'nearest',inline:'nearest'})`);
            await settleCapture();
          }
        await settleCaptureImages();
        if (tableScenarios.includes(name)) await checkCollectionTablePhotos();
        const fullPage = !modalScenario && !menuScenario && !scenario.overlay ? await fullPageGeometry(width) : null;
        if (fullPage) captureHeight = fullPage.captureHeight;
        const currentGeometry = JSON.parse(await evaluate(geometryExpression()));
        if (fullPage) Object.assign(currentGeometry, fullPage);
        if (modalScenario) currentGeometry.captureHeight = captureHeight;
        if (menuScenario || scenario.overlay) currentGeometry.captureHeight = HEIGHT;
        const backdrop = name === 'modal-flight-expanded' ? await expandedBackdrop() : null;
        const svgEvidence = capture ? fingerprintSVGRegions(await evaluate(svgEvidenceExpression(
          [server.base, captureOrigin], width, captureHeight)), svgAssets) : undefined;
        if (!await evaluate(captureThemeMatches(theme))) throw new Error(`Theme changed before ${id} capture`);
        const image = Buffer.from(
            (await command('Page.captureScreenshot', {
              format: 'png', captureBeyondViewport: Boolean(fullPage),
              ...(fullPage ? {clip: {x: 0, y: 0, width, height: captureHeight, scale: 1}} : {}),
            })).data,
            'base64'
          );
        if (!await evaluate(captureThemeMatches(theme))) throw new Error(`Theme changed during ${id} capture`);
        if (!await evaluate(imagesSettled)) throw new Error('Image loading state changed during capture');
        if (image.readUInt32BE(16) !== width || image.readUInt32BE(20) !== captureHeight) {
            throw new Error('Screenshot dimensions do not cover the requested capture area');
          }
        if (fullPage) {
            const stable = await evaluate(`innerWidth === ${width} && innerHeight === 1100 &&
              scrollY === 0 && document.scrollingElement.scrollHeight === ${fullPage.documentHeight}`);
            if (!stable) throw new Error('Document geometry changed during full-page capture');
          }
        if (backdrop) {
            try {assertModalBackdrop(image, width, captureHeight, backdrop.dialog, backdrop.maximum);}
            catch (error) {
              const invalidDir = path.join(ARTIFACTS, 'invalid');
              mkdirSync(invalidDir, {recursive: true});
              writeFileSync(path.join(invalidDir, `${id}.png`), image);
              throw error;
            }
          }
        const reference = path.join(BASELINES, `${id}.png`);
        const referenceGeometry = path.join(BASELINES, `${id}.json`);
        if (capture) {
            writeFileSync(path.join(CAPTURES, `${id}.png`), image);
            writeFileSync(path.join(CAPTURES, `${id}.json`), JSON.stringify({...currentGeometry, svgEvidence}) + '\n');
            if (!Number.isFinite(currentGeometry.overflow) || currentGeometry.overflow > 1) {
              problems.push(`${id}: horizontal overflow`);
            }
            results.push({id, status: 'captured'});
          } else if (update) {
            writeFileSync(reference, image);
            writeFileSync(referenceGeometry, JSON.stringify(currentGeometry, null, 2) + '\n');
            results.push({id, percent: 0, status: 'baseline-created'});
          } else {
            const actualDir = path.join(ARTIFACTS, 'actual');
            if (!existsSync(reference) || !existsSync(referenceGeometry)) {
              problems.push(`${id}: approved snapshot missing, run --update locally and review`);
              mkdirSync(actualDir, {recursive: true}); writeFileSync(path.join(actualDir, `${id}.png`), image);
              continue;
            }
            const initial = JSON.parse(readFileSync(referenceGeometry, 'utf8'));
            const diff = comparePNG(readFileSync(reference), image);
            const assessment = assessCapture({
              before: initial, after: currentGeometry, changed: diff.changed,
              dimensions: diff.dimensions, mode: pixels, viewportOnly: !fullPage,
            });
            if (assessment.blocking) {
              const cause = assessment.geometryErrors.length ?
                assessment.geometryErrors.join('; ') :
                `strict pixel difference: ${diff.percent}%`;
              problems.push(`${id}: ${cause}`);
            }
            // Pixel differences are reported, never silently accepted as visual
            // approval. Diagnostics must not mask a real geometry failure.
            const saveDiff = assessment.blocking || assessment.pixelChanged;
            if (saveDiff) {
              mkdirSync(actualDir, {recursive: true});
              mkdirSync(path.join(ARTIFACTS, 'diff'), {recursive: true});
              writeFileSync(path.join(actualDir, `${id}.png`), image);
              writeFileSync(path.join(ARTIFACTS, 'diff', `${id}.png`), diff.diff);
            }
            results.push({
              id, changedPixels: diff.changed, percent: diff.percent,
              dimensions: diff.dimensions,
              geometryErrors: assessment.geometryErrors,
              pixelChanged: assessment.pixelChanged, diffSaved: saveDiff,
              status: assessment.status,
            });
          }
      } catch (error) {
        problems.push(`${id}: ${error.message}`); console.error('FAIL', id, error.stack);
      }
    }
    if (modalScenario) await command('Emulation.setDeviceMetricsOverride', {width: 1440, height: HEIGHT, deviceScaleFactor: 1, mobile: false});
    try {await checkModalInteractions(scenario); await checkExtendedOverlay(scenario);} catch (error) {
      problems.push(`${name} interaction: ${error.message}`); console.error('FAIL', name, error.message);
    }
    console.log(`${name}: ${results.filter(r => r.id.startsWith(`${name}__`) && r.status !== 'failed').length} geometry checks passed`);
  }
} catch (error) {
  problems.push(`fatal: ${error.stack || error.message}`);
} finally {
  if (capture) {
    const actual = new Set(results.map(result => result.id));
    const missing = plannedIds().filter(id => !actual.has(id));
    if (missing.length) problems.push(`Missing planned captures: ${missing.join(', ')}`);
  }
  try {await closeCaptureTarget();} catch (error) {problems.push(`capture teardown: ${error.message}`);}
  browser?.kill(); await server?.stop();
  await pause(100);
  rmSync(scratch, {recursive: true, force: true});
  writeFileSync(path.join(ARTIFACTS, 'report.json'), JSON.stringify({
    mode: capture ? 'capture' : update ? 'explicit-baseline-update' : 'geometry-gate',
    pixelMode: capture ? 'not-compared' : pixels,
    browser: browserVersion,
    rendering: {
      rasterFlags: capture ? captureRasterFlags : [],
      architecture: arch(),
      platform: platform(),
      cpu: cpus()[0]?.model || 'unknown',
    },
    baselineBrowser: capture ? null :
      existsSync(path.join(BASELINES, 'manifest.json')) ?
        JSON.parse(readFileSync(path.join(BASELINES, 'manifest.json'), 'utf8')).browser : 'unknown',
    snapshotClock,
    timezone: 'Europe/Berlin',
    locale: 'de-DE',
    viewportWidths: widths,
    expectedIds: plannedIds(),
    themes,
    interactionChecks,
    interceptionStats,
    total: results.length,
    passed: results.filter(r => r.status !== 'failed').length,
    pixelDifferences: results.filter(r => r.pixelChanged).length,
    diffArtifacts: results.filter(r => r.diffSaved).length,
    failed: problems.length,
    problems,
    warnings,
    results,
  }, null, 2) + '\n');
}
if (process.env.GITHUB_STEP_SUMMARY && !capture) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `## Design-system visual checks\n\n` + `- Blocking layout/interaction issues: **${problems.length}**\n` +
    `- Captures: **${results.length}**; pixel differences (diagnostic unless strict): **${results.filter(r => r.pixelChanged).length}**\n` +
    `- Browser: ${browserVersion || 'unavailable'}; approved references: ${existsSync(path.join(BASELINES, 'manifest.json')) ? JSON.parse(readFileSync(path.join(BASELINES, 'manifest.json'), 'utf8')).browser : 'missing'}\n` +
    `- Reference images were not modified. See the uploaded visual artifacts for actual images, diffs and report.\n\n`);
}
if (capture) {
  console.log(`Designsystem visual: ${results.length} fresh captures, ` +
    `${problems.length} blocking issues; no local baseline comparison. ` +
    `Report: ${path.relative(ROOT, ARTIFACTS)}/report.json`);
} else {
  console.log(`Designsystem visual: ${results.length} captures, ` + `${problems.length} blocking issues, ` +
    `${results.filter(r => r.pixelChanged).length} pixel differences (${pixels} mode), ` +
    `${results.filter(r => r.diffSaved).length} diagnostic diffs saved. ` +
    `Report: ${path.relative(ROOT, ARTIFACTS)}/report.json`);
}
if (problems.length) {
  for (const problem of problems) console.error(`FAIL ${problem}`); process.exitCode = 1;
}
