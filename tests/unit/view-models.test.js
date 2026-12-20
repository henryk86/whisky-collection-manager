import test from 'node:test';
import assert from 'node:assert/strict';
import {createMapSidebarViewModel, createMapBottlingPreviewModel} from
  '../../public/js/views/models/map.js';
import {createSettingsViewModel} from
  '../../public/js/views/models/settings.js';
import {createBackupDashboardViewModel} from
  '../../public/js/views/models/backups.js';
import {formatTemplateFile} from '../../scripts/format-html-templates.js';
import {buildDistilleryMap} from '../../public/js/domain/distillery-map.js';

test('view models filter and paginate without mutating their inputs', () => {
  const sites = [{id: 'a', bottlings: [{name: 'Alpha'}, {name: 'Beta'}]}];
  const result = createMapSidebarViewModel(sites, 'a', 'ALPHA', 99, 1);
  assert.equal(result.currentPage, 1);
  assert.deepEqual(result.subset, [{name: 'Alpha', type: 'bottling'}]);
  assert.deepEqual(sites[0].bottlings, [{name: 'Alpha'}, {name: 'Beta'}]);
  const state = {
    collection: {distilleries: [{name: 'Zulu'}, {name: 'Alpha'}], }, distillerySearch: ' alpha ',
  };
  const before = structuredClone(state);
  const model = createSettingsViewModel(state);
  assert.equal(model.matchCount, 1);
  assert.equal(model.distilleries[0].name, 'Alpha');
  assert.deepEqual(state, before);
});

test('backup view model groups snapshots and limits recent jobs', () => {
  const profile = {id: 'a', format: 'zip'};
  const job = {profileId: 'a', type: 'run'};
  const model = createBackupDashboardViewModel({
    profiles: [profile],
    jobs: Array(20).fill(job), snapshots: {a: Array(20).fill({id: 's'})},
  });
  assert.equal(model.jobs.length, 12);
  assert.equal(model.profileRows[0].snapshots.length, 15);
  assert.equal(model.profileRows[0].legacy, false);
  assert.equal(model.profileRows[0].last, job);
});

test('HTML formatter is idempotent and preserves inline and raw text', () => {
  const source = '<!-- wcm-template:example -->\r\n' + '<div><p>Hello <strong>{{text:name}}</strong> !</p></div>\r\n' +
    '<textarea>  unchanged\n text </textarea>\r\n' +
    '<!-- /wcm-template -->\r\n';
  const formatted = formatTemplateFile(source);
  assert.equal(formatTemplateFile(formatted), formatted);
  assert.doesNotMatch(formatted, /\r/);
  assert.match(formatted, /Hello <strong>\{\{text:name\}\}<\/strong> !/);
  assert.match(formatted, /<textarea>  unchanged\n text <\/textarea>/);
});

test('analytics chart models calculate widths and date-window totals without changing source rows', async () => {
  const {createRankBarViewModel, aggregateAnalyticsPeriods} = await import('../../public/js/views/models/analytics.js');
  const rows = [{name: '2026-01-02', count: 10}, {name: '2026-01-08', count: 5}, {name: '2026-02-01', count: 1}];
  const before = structuredClone(rows);
  const bars = createRankBarViewModel(rows, 'count', 2);
  assert.deepEqual(bars.data.map(entry => entry.width), [100, 50]);
  assert.equal(bars.hasMore, true);
  assert.deepEqual(aggregateAnalyticsPeriods(rows, {analyticsStartDate: '2026-01-03'}, 'count'), [{name: '2026-01', count: 5}, {name: '2026-02', count: 1}]);
  assert.deepEqual(rows, before);
});

test('warehouse room view model prepares room capacity and normalizes invalid plan preferences', async () => {
  const {createWarehouseRoomViewModel} = await import('../../public/js/views/models/warehouse.js');
  const warehouse = {
    rooms: [{id: 'room', furniture: [{shelves: [{id: 'shelf', capacity: 8}]}]}],
    bottles: [{id: 'bottle'}], assignments: {bottle: 'shelf'},
  };
  const state = {warehousePlanLevel: 'invalid', warehousePlanMode: 'invalid', warehousePlanCorner: 'invalid', warehousePlanZoom: 999};
  const before = structuredClone({warehouse, state});
  const model = createWarehouseRoomViewModel(warehouse, state);
  assert.deepEqual(model.rooms[0].capacity, {occupied: 1, defined: 8, unlimited: 0, shelves: 1});
  assert.deepEqual([model.level, model.planMode, model.planCorner, model.zoom], ['all', '3d', 'nw', 100]);
  assert.deepEqual({warehouse, state}, before);
});

test('tasting editor view model resolves saved records, missing routes and draft defaults', async () => {
  const {createTastingEditorViewModel} = await import('../../public/js/views/models/tastings.js');
  const record = {id: 'tasting', title: 'A tasting'};
  const state = {page: 'tasting', selected: 'bottling', tastingId: 'tasting', flightId: 'flight', collection: {bottlings: [{id: 'bottling', tastings: [record]}], tastingFlights: [{id: 'flight', tastingIds: ['tasting']}]}};
  const before = structuredClone(state);
  const model = createTastingEditorViewModel(state);
  assert.equal(model.value, record);
  assert.equal(model.backAction, 'tasting-back-flight');
  assert.deepEqual(state, before);
  assert.equal(createTastingEditorViewModel({...state, tastingId: 'new'}).draft, true);
  assert.deepEqual(createTastingEditorViewModel({...state, selected: 'missing'}).redirect, {page: 'tastings-home', selected: null});
});

test('warehouse geometry and shelf contents preserve source records and physical occupancy', async () => {
  const {createRoomDiagramModel, createShelfContentsModel} = await import('../../public/js/views/models/warehouse-details.js');
  const {createWarehouseSelectionModel} = await import('../../public/js/views/models/warehouse.js');
  const room = {id: 'r', name: 'Room', width: 3, height: 2, furniture: [{id: 'f', name: 'Cabinet', width: 1, depth: 0.5, x: 1, y: 0.5, rotation: 0, shelves: [{id: 's', name: 'Shelf', capacity: 4}]}]};
  const warehouse = {rooms: [room], bottles: [{id: 'a', name: 'Beta', number: 10, bottlingId: 'b'}, {id: 'c', name: 'Alpha', number: 2, bottlingId: 'b'}], assignments: {a: 's', c: 's'}};
  const before = structuredClone(warehouse);
  const geometry = createRoomDiagramModel(room, warehouse);
  assert.equal(geometry.vbH, 400);
  assert.equal(geometry.shapes[0].width, 198);
  assert.equal(geometry.shapes[0].assigned, 2);
  const contents = createShelfContentsModel(warehouse, 's', [{id: 'b', abv: 46}]);
  assert.equal(contents.title, 'Room / Cabinet / Shelf');
  assert.deepEqual(contents.rows.map(row => [row.bottle.id, row.abv]), [['c', 46], ['a', 46]]);
  const selection = createWarehouseSelectionModel(warehouse, {warehouseSelectedFurnitureIds: ['f'], warehouseHiddenFurnitureIds: ['f']}, room);
  assert.equal(selection.selectedCount, 1);
  assert.equal(selection.hasHidden, true);
  assert.equal(selection.items[0].occupied, 2);
  assert.deepEqual(warehouse, before);
});

test('map sidebar sorts all matches by base name and subtitle before pagination without changing the map dataset', () => {
  const distilleries = [{id: 'k', name: 'Kilchoman'}];
  const bottlings = [
    {id: '5', name: 'Zulu'},
    {id: '4', name: 'Alpha Reserve'},
    {id: '3', name: 'Alpha', subtitle: 'Zulu'},
    {id: '2', name: 'Alpha', subtitle: 'Beta'},
    {id: '1', name: 'Alpha'},
    {id: '0', name: 'Alpha', subtitle: 'Beta'},
  ].map(entry => ({...entry, distilleryIds: ['k'], bottleCount: 1}));
  const {located: sites} = buildDistilleryMap({distilleries, bottlings});
  const before = structuredClone(sites);
  const first = createMapSidebarViewModel(sites, 'k', '', 1, 3);
  const second = createMapSidebarViewModel(sites, 'k', '', 2, 3);
  assert.deepEqual(first.subset.map(entry => entry.id), ['1', '0', '2']);
  assert.deepEqual(second.subset.map(entry => entry.id), ['3', '4', '5']);
  assert.deepEqual(createMapSidebarViewModel(sites, 'k', 'BETA', 1, 3).subset.map(entry => entry.id), ['0', '2']);
  assert.equal(first.subset[1].name, 'Alpha · Beta');
  assert.deepEqual(sites, before);
});

test('map preview represents the release rather than an arbitrary physical bottle', () => {
  const resource = {
    bottling: {
      id: 'release', name: 'Kilchoman', subtitle: 'Loch Gorm', distilleryIds: ['k'],
      ageYears: 8, abv: 46.2, releaseYear: 2020, caskType: 'Sherry',
      bottles: [
        {id: 'a', inventoryNumber: '0001', status: 'closed', comment: 'Private bottle'},
        {id: 'b', inventoryNumber: '0002', status: 'open', photos: [{path: 'images/original.png', cutout: {selected: true, path: 'images/cutout.png'}}]},
      ],
    },
    distilleries: [{id: 'k', name: 'Kilchoman'}],
  };
  const before = structuredClone(resource);
  const model = createMapBottlingPreviewModel(resource);
  assert.equal(model.name, 'Kilchoman · Loch Gorm');
  assert.equal(model.photoPath, 'images/cutout.png');
  const facts = Object.fromEntries(model.fields);
  assert.equal(facts.Bestand, '2 Flaschen');
  assert.equal(facts.Alkoholgehalt, '46,2 % Vol.');
  assert.equal(facts.Fasstyp, 'Sherry');
  assert.equal(facts.Erscheinungsjahr, '2020');
  assert.equal(facts.Inventarnummer, undefined);
  assert.equal(facts.Status, undefined);
  assert.equal(facts.Lagerort, undefined);
  assert.equal(facts.Bewertung, undefined);
  assert.deepEqual(resource, before);
  const empty = createMapBottlingPreviewModel({bottling: {name: 'Empty', bottles: []}, distilleries: []});
  assert.equal(empty.photoPath, '');
  assert.deepEqual(empty.fields, [['Bestand', '0 Flaschen']]);
});

test('photo drafts keep editable values independent of saved settings and other sessions', async () => {
  const {createPhotoEditorSession, createPhotoDraft, createPhotoControlsModel} = await import('../../public/js/features/photo-editor/view-model.js');
  const photo = {path: 'photos/example.png'};
  const original = structuredClone(photo);
  const session = Object.assign(createPhotoEditorSession(), createPhotoDraft(photo, 'b', 'p'));
  const second = createPhotoEditorSession();
  session.values.brightness = 17;
  session.maskStrokes.push({x: 1});
  assert.notEqual(session.values.brightness, session.savedSourceValues.original.brightness);
  assert.deepEqual(second.maskStrokes, []);
  assert.equal(createPhotoControlsModel(session, photo).hasSavedCutout, false);
  assert.deepEqual(photo, original);
});

test('collection row and rating models resolve inventory price, latest tasting and glass fills', async () => {
  const {createCollectionTableModel, createCollectionRatingModel} = await import('../../public/js/views/models/home.js');
  const bottling = {id: 'b', tastings: [{id: 't', tastedOn: '2026-11-12', rating: 87.5}], bottles: [{id: 'p', purchasePrice: 60, currency: 'EUR', updatedAt: '2026-11-13'}]};
  const before = structuredClone(bottling);
  const table = createCollectionTableModel({bottling}, bottling.bottles, 'Origin');
  assert.deepEqual(table.price, {currency: 'EUR', value: 60});
  assert.equal(table.updated, '2026-11-13');
  assert.equal(table.tasted, '2026-11-12');
  assert.deepEqual(createCollectionRatingModel(bottling), {score: 87.5, fills: [100, 100, 100, 100, 37.5]});
  assert.deepEqual(bottling, before);
});

test('composition and finance models prepare percentages and currency-specific data', async () => {
  const {createCompositionViewModel, createFinanceViewModel} = await import('../../public/js/views/models/analytics.js');
  const rows = [{name: 'a', count: 1}, {name: 'b', count: 3}, {name: 'zero', count: 0}];
  const {total, segments} = createCompositionViewModel(rows);
  assert.equal(total, 4);
  assert.deepEqual(segments.map(({from, to, percent}) => [from, to, percent]), [[0, 25, 25], [25, 100, 75]]);
  const finance = {prices: [{currency: 'EUR'}, {currency: 'USD'}], byDistillery: [{currency: 'EUR', total: 5}, {currency: 'USD', total: 8}], costMonthly: [{currency: 'USD', total: 8}]};
  const before = structuredClone(finance);
  const model = createFinanceViewModel(finance);
  assert.deepEqual(model.distilleries[0].rows, [finance.byDistillery[0]]);
  assert.deepEqual(model.timelines[0].rows, []);
  assert.deepEqual(model.timelines[1].rows, finance.costMonthly);
  assert.deepEqual(finance, before);
});

test('missing map sites are filtered and limited without mutating the source list', async () => {
  const {createMapMissingModel} = await import('../../public/js/views/models/map.js');
  const missing = Array.from({length: 20}, (_, i) => ({name: `Distillery ${i}`}));
  assert.equal(createMapMissingModel(missing, 'DISTILLERY').items.length, 18);
  assert.equal(createMapMissingModel(missing, 'DISTILLERY').more, 2);
  assert.equal(missing.length, 20);
});


test('map focus keeps cask and bottling with identical IDs separate', async () => {
  const {createMapDataModel} = await import('../../public/js/views/models/map.js');
  const resource = {
    distilleries: [{id: 'one', name: 'One', latitude: 55, longitude: -6}, {id: 'two', name: 'Two', latitude: 56, longitude: -5}],
    bottlings: [{id: 'same', name: 'Bottling', distilleryIds: ['one'], bottleCount: 1}],
    caskParticipations: [{id: 'same', name: 'Participation', positions: [{id: 'p', distilleryId: 'two', expected: 2, received: 0, phase: 'maturing'}]}],
  };
  const bottling = createMapDataModel({mapResource: resource, selected: 'same', mapFocusType: 'bottling'}, false, null, null);
  const cask = createMapDataModel({mapResource: resource, selected: 'same', mapFocusType: 'cask'}, false, null, bottling.priorFocusId);
  assert.equal(bottling.selectedId, 'one');
  assert.equal(cask.selectedId, 'two');
  assert.equal(cask.relatedKind, 'cask');
  assert.equal(cask.relatedBottling.name, 'Participation');
  assert.deepEqual(cask.relatedSites.map(site => site.id), ['two']);
  assert.notEqual(cask.priorFocusId, bottling.priorFocusId);
});


test('map total counts mapped blends and open entitlements once while keeping per-site associations', async () => {
  const {createMapDataModel} = await import('../../public/js/views/models/map.js');
  const resource = {
    distilleries: [
      {id: 'one', name: 'One', latitude: 55, longitude: -6},
      {id: 'two', name: 'Two', latitude: 56, longitude: -5},
      {id: 'unknown', name: 'Unknown location'},
    ],
    bottlings: [
      {id: 'blend', name: 'Blend', distilleryIds: ['one', 'two'], bottleCount: 2},
      {id: 'single', name: 'Single', distilleryIds: ['one'], bottleCount: 3},
      {id: 'unmapped', name: 'Unmapped', distilleryIds: ['unknown'], bottleCount: 1},
    ],
    caskParticipations: [{id: 'contract', positions: [
      {id: 'open', distilleryId: 'one', expected: 4, received: 2, phase: 'maturing'},
      {id: 'unknown-yield', distilleryId: 'two', expected: null, received: 0, phase: 'maturing'},
      {id: 'closed', distilleryId: 'one', expected: 3, received: 0, phase: 'completed'},
    ]}],
  };
  const snapshot = structuredClone(resource);
  const model = createMapDataModel({mapResource: resource}, false, null, null);
  assert.equal(model.bottleTotal, 7); // 5 mapped physical bottles + 2 known outstanding bottles; the unknown-yield marker is not a bottle.
  assert.equal(model.sites.find(site => site.id === 'one').bottleCount, 7);
  assert.equal(model.sites.find(site => site.id === 'two').bottleCount, 3);
  assert.equal(model.missing.find(site => site.id === 'unknown').bottleCount, 1);
  assert.equal(model.sites.reduce((sum, site) => sum + site.bottleCount, 0), 10);
  assert.deepEqual(resource, snapshot);
  assert.equal(createMapDataModel({mapResource: resource}, true, null, null).bottleTotal, 7);
});


test('map total excludes the one-unit visual placeholder for unknown-yield cask positions', async () => {
  const {createMapDataModel} = await import('../../public/js/views/models/map.js');
  const resource = {
    distilleries: [{id: 'site', name: 'Site', latitude: 55, longitude: -6}],
    bottlings: [{id: 'release', name: 'Release', distilleryIds: ['site'], bottleCount: 395}],
    caskParticipations: [{id: 'contract', positions: [
      {id: 'four', distilleryId: 'site', expected: 4, received: 0, phase: 'maturing'},
      {id: 'unknown', distilleryId: 'site', expected: null, received: 0, phase: 'maturing'},
    ]}],
  };
  const model = createMapDataModel({mapResource: resource}, false, null, null);
  assert.equal(model.bottleTotal, 399);
  assert.equal(model.sites[0].bottleCount, 400, 'site marker retains the unknown-yield placeholder');
  assert.equal(model.sites[0].caskPositions.find(p => p.id === 'unknown').bottleCount, 1);
});


test('map summary ignores unmapped stock while counting each mapped bottle once', async () => {
  const {createMapDataModel} = await import('../../public/js/views/models/map.js');
  const resource = {
    distilleries: [
      {id: 'mapped', name: 'Mapped', latitude: 55, longitude: -6},
      {id: 'unmapped', name: 'Unmapped'},
    ],
    bottlings: [
      {id: 'on-map', name: 'Mapped release', distilleryIds: ['mapped'], bottleCount: 1},
      {id: 'off-map', name: 'Unmapped release', distilleryIds: ['unmapped'], bottleCount: 3},
    ],
    caskParticipations: [],
  };
  const model = createMapDataModel({mapResource: resource}, false, null, null);
  assert.equal(model.bottleTotal, 1);
  assert.equal(model.sites[0].bottleCount, 1);
  assert.equal(model.missing[0].bottleCount, 3);
  assert.equal(createMapDataModel({mapResource: resource}, true, null, null).bottleTotal, 1);
});
