/** Test-only, deterministic inputs for the expanded visual catalog. No served UI is replaced. */
import {readFileSync} from 'node:fs';
import {requestJson} from '../tests/helpers/server.js';
import {writeReadableZip} from '../shared/backup-zip.js';
import path from 'node:path';

const date = '2026-11-20';
const time = '2026-11-20T03:15:00.000Z';
export const captureOrigin = 'http://wcm.visual.test';
export const captureCode = '0123456789abcdef';
const captureToken = 'a'.repeat(32);
const backupToken = 'a'.repeat(64);
const password = 'SicheresTestpasswort-2026-mindestens-14!';
const photo = readFileSync(new URL('../tests/fixtures/visual-photo-reference.png', import.meta.url));
const cutout = readFileSync(new URL('../tests/fixtures/photo-cutout-transparent.png', import.meta.url));

/**
 * Detects a missing API on the comparison base without mutating its data.
 * @param {string} base Isolated server origin.
 * @param {string=} suffix Capture endpoint suffix.
 * @param {typeof fetch=} request Injectable HTTP client for the capability probe.
 * @return {Promise<boolean>} True for an implemented endpoint rejecting an unknown credential.
 */
export async function supportsCapture(base, suffix = '', request = fetch) {
  const response = await request(`${base}/api/quick-capture${suffix}`, {headers: {'X-WCM-Capture': '0'.repeat(32)}, signal: AbortSignal.timeout(10000)});
  const result = await response.json();
  if (response.status === 404 && result.errorCode === 'api.errors.apiEndpointNotFound') return false;
  if (response.status === 404 && result.errorCode === 'api.errors.quickCaptureUnavailable') return true;
  throw new Error(`Unexpected visual capture probe: ${response.status} ${JSON.stringify(result)}`);
}

/**
 * Seeds only feature fixtures explicitly requested by the current checkout's
 * visual scenarios. An older comparison base has its own scenario catalog,
 * so features introduced later are never requested there. Requested fixtures
 * remain mandatory on both sides: no HTTP failure is silently ignored.
 *
 * @param {!Array<!Object>} scenarios Scenarios selected from the target checkout.
 * @param {Record<string, () => Promise<void>>} providers Feature fixture factories.
 * @param {Set<string>=} seeded Features already created in this server instance.
 * @return {Promise<void>} Resolves after every required feature is seeded.
 */
export async function seedDeclaredVisualFixtures(scenarios, providers, seeded = new Set()) {
  const required = new Set();
  for (const scenario of scenarios) {
    for (const feature of scenario.fixtureFeatures || []) {
      if (typeof feature !== 'string' || !feature) throw new Error(`Invalid fixture feature for ${scenario.name}`);
      required.add(feature);
    }
  }
  for (const feature of required) {
    if (seeded.has(feature)) continue;
    if (!Object.hasOwn(providers, feature) || typeof providers[feature] !== 'function') {
      throw new Error(`No visual fixture provider registered for ${feature}`);
    }
    try {await providers[feature]();}
    catch (error) {throw new Error(`Visual fixture ${feature} failed: ${error.message}`, {cause: error});}
    seeded.add(feature);
  }
}

/**
 * Registers the self-contained API fixtures required by current scenarios.
 * New features add a provider and declare its key using `fixtureFeatures` in
 * the scenario catalog; older checkouts omit that declaration automatically.
 * @param {string} base Isolated server origin.
 * @return {Record<string, () => Promise<void>>} Available fixture providers.
 */
export function visualFeatureFixtures(base) {
  return {
    /**
     * Creates a custom category through the real settings API for visual scenarios.
     * A non-successful response prevents the scenario from using incomplete data.
     * @return {Promise<void>} Resolves after the category is persisted.
     */
    'custom-categories': async () => {
      const result = await requestJson(base, '/api/settings/categories', 'PUT', {categories: [{name: 'Rum'}]});
      if (result.status !== 200) throw new Error(`PUT /api/settings/categories: ${result.status} ${JSON.stringify(result.data)}`);
    },
    /**
     * Adds one bottling with a standard bottle and two samples, and one bottling
     * that exists only as a sample. Every write uses the real collection API.
     * @return {Promise<void>} Resolves after all physical entries are persisted.
     */
    'collection-samples': async () => {
      /**
       * Creates one entry and rejects any response other than 201.
       * @param {string} endpoint Collection API path.
       * @param {!Object} body Entry data.
       * @return {Promise<*>} Created entry.
       */
      const create = async (endpoint, body) => {
        const result = await requestJson(base, endpoint, 'POST', body);
        if (result.status !== 201) throw new Error(`POST ${endpoint}: ${result.status} ${JSON.stringify(result.data)}`);
        return result.data;
      };
      const mixed = await create('/api/bottlings', {
        name: 'Visual sample mixed', whiskyType: 'single_malt', abv: 46, volumeMl: 700,
        firstBottle: {inventoryNumber: '3001', status: 'closed'},
      });
      await create('/api/bottles', {bottlingId: mixed.bottling.id, inventoryNumber: '3002', status: 'closed', volumeType: 'sample', volumeMl: 50});
      await create('/api/bottles', {bottlingId: mixed.bottling.id, inventoryNumber: '3003', status: 'open', volumeType: 'sample', volumeMl: 50});
      await create('/api/bottlings', {
        name: 'Visual sample only', whiskyType: 'single_malt', abv: 50,
        firstBottle: {inventoryNumber: '3004', status: 'closed', volumeType: 'sample', volumeMl: 30},
      });
    },
  };
}

/**
 * Builds a richer collection in the isolated API after the original screenshots.
 * @param {{base: string, dir: string}} server Test server with its private data root.
 * @param {string} scratch Temporary directory for the restore archive.
 * @return {Promise<!Object>} Route IDs, real projected data and binary fixtures.
 */
export async function seedExtendedFixtures(server, scratch) {
  const base = server.base;
  /**
   * Writes test data through the real API and fails if the contract is violated.
   * @param {string} endpoint API path.
   * @param {string} method HTTP method.
   * @param {!Object=} body Optional JSON data.
   * @param {number=} status Expected response status.
   * @return {Promise<*>} Actual result.
   */
  async function seed(endpoint, method, body, status = 201) {
    const result = await requestJson(base, endpoint, method, body);
    if (result.status !== status) throw new Error(`Extended visual fixture ${endpoint}: ${result.status} ${JSON.stringify(result.data)}`);
    return result.data;
  }
  const releases = [];
  // More than the default page size, but only a handful of open flight candidates.
  for (let i = 1; i <= 25; i++) {
    releases.push(await seed('/api/bottlings', 'POST', {
      name: i <= 5 ? `Visual flight ${i}` : `Visual inventory ${String(i).padStart(2, '0')}`,
      subtitle: i === 1 ? 'Mehrbild-Referenz und zweite physische Flasche' : '',
      whiskyType: 'single_malt', ageYears: 8 + i, abv: 40 + i % 12, volumeMl: 700,
      caskType: i % 2 ? 'Bourbon Barrel' : 'Oloroso Sherry Butt',
      firstBottle: {inventoryNumber: String(2000 + i), status: i <= 5 ? 'open' : 'closed'},
    }));
  }
  const multi = releases[0];
  const second = await seed('/api/bottles', 'POST', {bottlingId: multi.bottling.id, inventoryNumber: '2099', status: 'closed'});
  const media = `/api/bottles/${multi.bottle.id}/photos`;
  const original = await seed(media, 'POST', {image: `data:image/png;base64,${photo.toString('base64')}`});
  await seed(`${media}/${original.id}/cutout`, 'PUT', {image: `data:image/png;base64,${cutout.toString('base64')}`}, 200);
  await seed(media, 'POST', {image: `data:image/png;base64,${cutout.toString('base64')}`});
  const planItems = releases.slice(0, 3).map(item => ({bottlingId: item.bottling.id, bottleId: item.bottle.id, reason: 'manual'}));
  const progress = await seed('/api/tasting-flights', 'POST', {name: 'Flight in Durchführung', date, phase: 'planned', planItems});
  await seed(`/api/tasting-flights/${progress.id}`, 'PATCH', {phase: 'inProgress'}, 200);
  await seed(`/api/tasting-flights/${progress.id}/tastings`, 'POST', {bottlingId: planItems[0].bottlingId, tastedOn: date, rating: 85});
  const completed = await seed('/api/tasting-flights', 'POST', {name: 'Abgeschlossener Flight', date, phase: 'planned', planItems: [planItems[1]]});
  await seed(`/api/tasting-flights/${completed.id}`, 'PATCH', {phase: 'inProgress'}, 200);
  await seed(`/api/tasting-flights/${completed.id}/tastings`, 'POST', {bottlingId: planItems[1].bottlingId, tastedOn: date, rating: 89});
  await seed(`/api/tasting-flights/${completed.id}`, 'PATCH', {phase: 'completed'}, 200);
  const missing = await seed('/api/tasting-flights', 'POST', {name: 'Flight mit nicht verfügbarer Flasche', date, phase: 'planned', planItems: [{bottlingId: releases[4].bottling.id, bottleId: releases[4].bottle.id, reason: 'manual'}]});
  await seed(`/api/bottles/${releases[4].bottle.id}`, 'PATCH', {status: 'empty'}, 200);
  const room = await seed('/api/warehouse/rooms', 'POST', {name: 'Gemischtes Lager', width: 5, height: 4});
  const cabinet = await seed(`/api/warehouse/rooms/${room.id}/furniture`, 'POST', {name: 'Schrank mit Mischfächern', type: 'schrank', x: .2, y: .2, width: 1.6, depth: .6, rotation: 0, elevation: 0, itemHeight: 2});
  const cabinetRoute = `/api/warehouse/furniture/${cabinet.id}`;
  const fronts = ['drawer', 'door', 'open', 'glass'];
  const shelves = [];
  for (const [i, front] of fronts.entries()) {
    shelves.push(await seed(`${cabinetRoute}/shelves`, 'POST', {name: `Fach ${i + 1}`, front, heightCm: 50, capacity: 6, doorLeaves: 2, glassFrame: front === 'glass'}));
  }
  await seed(cabinetRoute, 'PATCH', {...cabinet, doorRanges: [{from: 2, to: 2, front: 'door', doorLeaves: 2}]}, 200);
  const drawers = await seed(`/api/warehouse/rooms/${room.id}/furniture`, 'POST', {name: 'Kommode', type: 'kommode', x: 2, y: .2, width: 1.2, depth: .5, rotation: 0, elevation: 0, itemHeight: 1.2});
  await seed(`/api/warehouse/furniture/${drawers.id}/shelves`, 'POST', {name: 'Schublade', front: 'drawer', heightCm: 40, capacity: 4});
  await seed(`/api/warehouse/bottles/${multi.bottle.id}`, 'PUT', {shelfId: shelves[2].id}, 200);
  await seed(`/api/warehouse/bottles/${second.id}`, 'PUT', {shelfId: shelves[3].id}, 200);
  const projection = await seed(`/api/bottlings/${multi.bottling.id}`, 'GET', undefined, 200);
  const bottle = projection.bottling.bottles.find(item => item.id === multi.bottle.id);
  const emptyBottle = projection.bottling.bottles.find(item => item.id === second.id);
  const dashboardResponse = await fetch(base + '/api/backups', {headers: {'X-Backup-Admin-Token': backupToken}});
  if (!dashboardResponse.ok) throw new Error(`Backup fixture dashboard: ${dashboardResponse.status}`);
  const dashboard = await dashboardResponse.json();
  if (!dashboard.profiles.length) throw new Error('Backup fixture must have a profile');
  const profile = dashboard.profiles[0];
  const archiveName = 'Sicherung-2026-11-20.zip';
  const archive = path.join(scratch, archiveName);
  writeReadableZip(server.dir, archive, password, time);
  return {
    multiId: multi.bottling.id, multiBottleId: bottle.id, mixedRoomId: room.id,
    progressFlightId: progress.id, completedFlightId: completed.id, missingFlightId: missing.id,
    files: {photo, archive: readFileSync(archive)}, dashboard,
    backupProfileId: profile.id, archiveName,
    items: [bottle, emptyBottle, releases[1].bottle].map((item, index) => ({bottleId: item.id, bottlingId: index === 2 ? releases[1].bottling.id : multi.bottling.id, name: index === 2 ? releases[1].bottling.name : multi.bottling.name, inventoryNumber: item.inventoryNumber})),
    active: {name: multi.bottling.name, subtitle: multi.bottling.subtitle, bottle, settings: {photoAutomation: {cutout: false, adjustments: false}}, storage: 'Gemischtes Lager · Schrank mit Mischfächern · Fach 3'},
    emptyActive: {name: multi.bottling.name, subtitle: multi.bottling.subtitle, bottle: emptyBottle, settings: {photoAutomation: {cutout: false, adjustments: false}}, storage: 'Gemischtes Lager · Schrank mit Mischfächern · Fach 4'},
  };
}

/**
 * Supplies a deterministic pairing credential and API projection for the visual
 * scenario. It does not create an alternate renderer or modify server state.
 * @param {string|undefined} state Selected device and queue state.
 * @param {!Object} fixture Real seeded bottle data.
 * @return {{connection: Object, snapshot: import('../shared/types.js').CaptureSnapshot}|null} Stable pairing state.
 */
export function captureFixture(state, fixture) {
  if (!state) return null;
  const role = state.startsWith('producer-') ? 'producer' : 'receiver';
  const paired = state !== 'producer-waiting';
  const online = state !== 'producer-offline';
  const items = state === 'receiver-waiting' || !paired ? [] : state === 'receiver-empty' ? fixture.items.slice(1) : state === 'producer-completed' ? fixture.items.slice(2) : fixture.items;
  const device = paired ? {name: role === 'receiver' ? '' : state === 'producer-long' ? 'Sehr langer Gerätename ' + 'W'.repeat(48) : 'Mein iPhone', type: role === 'receiver' ? 'computer' : 'iphone', browser: role === 'receiver' ? '' : 'Safari', ageSeconds: online ? 0 : 90, online, lastSeen: Date.parse(time) - (online ? 0 : 90000)} : null;
  return {connection: {role, token: captureToken, ...(role === 'producer' ? {code: captureCode} : {})}, snapshot: {role, paired, device, completed: 2, completedItems: state === 'producer-completed' ? fixture.items.slice(0, 2) : [], items, active: role === 'producer' || !items.length ? null : state === 'receiver-empty' ? fixture.emptyActive : fixture.active}};
}

/**
 * Returns only explicitly controlled HTTP responses for one capture target.
 * Normal routes are forwarded to the isolated application. A held request is
 * never sent to the server and is discarded when the target closes.
 * @param {!Object} scenario Current visual scenario.
 * @param {!Object} fixture Extended fixture, scoped to this comparison side.
 * @return {{pairing: ReturnType<typeof captureFixture>, respond: (url: string, method: string) => ({status: number, body: *}|{hold: boolean}|null)}} Target-local fixture contract.
 */
export function visualResponses(scenario, fixture) {
  const pairing = captureFixture(scenario.captureState, fixture);
  let prepared = false;
  const mode = scenario.responseCase;
  const result = {id: 'visual-restore', bottlings: 146, bottles: 162, distilleries: 32, files: 486, bytes: 1600000000};
  /**
   * Resolves the selected test response while leaving unrelated endpoints real.
   * @param {string} url Intercepted path without query.
   * @param {string} method Request verb.
   * @return {{status: number, body: *}|{hold: boolean}|null} Fixture response, held request, or pass-through.
   */
  function respond(url, method) {
    if (pairing && method === 'GET') {
      const {role, paired, device, items} = pairing.snapshot;
      if (url === '/api/quick-capture') return {status: 200, body: pairing.snapshot};
      if (url === '/api/quick-capture/status') return {status: 200, body: {role, paired, device: device ? {name: device.name, type: device.type, online: device.online} : null, pending: items.length}};
    }
    if (method === 'POST' && /^\/api\/bottles\/[^/]+\/photos$/.test(url)) {
      if (mode === 'photo-hold') return {hold: true};
      if (mode === 'photo-failure') return {status: 503, body: {errorCode: 'api.errors.tooManyPendingImagesPleaseTryAgainLater'}};
    }
    if (mode === 'warehouse-empty' && method === 'GET' && url === '/api/warehouse') return {status: 200, body: {rooms: [], assignments: {}, bottles: []}};
    if (['backup-history', 'backup-prepare', 'backup-manual-hold', 'backup-safety'].includes(mode)) {
      const id = fixture.backupProfileId;
      if (url === '/api/backups' && method === 'GET') {
        const body = {...fixture.dashboard, passwordConfigured: true, worker: {online: mode === 'backup-prepare'}, snapshots: {[id]: [{id: fixture.archiveName, filename: fixture.archiveName, time, size: 1600000000}]}, safetyBackups: mode === 'backup-safety' ? [{id: '11111111-2222-4333-8444-555555555555', createdAt: time, bytes: 6523456789}] : [], jobs: [{id: 'visual-failed', profileId: id, type: 'run', state: 'failed', startedAt: time, errorCode: 'backup.errors.mountMarkerMissing'}, {id: 'visual-success', profileId: id, type: 'run', state: 'success', startedAt: time}]};
        if (prepared) body.jobs.unshift({id: 'visual-prepare', profileId: id, type: 'prepare', state: 'success', startedAt: time, importId: result.id, filename: fixture.archiveName});
        return {status: 200, body};
      }
      if (mode === 'backup-manual-hold' && url === '/api/export/zip/jobs' && method === 'POST') return {hold: true};
      if (url === `/api/backups/${id}/prepare` && method === 'POST') {prepared = true; return {status: 202, body: {id: 'visual-prepare'}};}
      if (url === `/api/backups/${id}/snapshots` && method === 'POST') return {status: 202, body: {id: 'visual-success'}};
    }
    if (mode?.startsWith('restore-') && method === 'POST') {
      if (url === '/api/backups/import-zip') return mode === 'restore-upload-hold' ? {hold: true} : {status: 200, body: result};
      if (url === `/api/backups/import-zip/${result.id}/apply`) {
        if (mode === 'restore-apply-hold') return {hold: true};
        if (mode === 'restore-cleanup') return {status: 200, body: {applied: true, cleanupStatus: 'pending'}};
        if (mode === 'restore-success') return {status: 200, body: {applied: true, cleanupStatus: 'complete'}};
      }
    }
    return null;
  }
  return {pairing, respond};
}
