import test from 'node:test';
import assert from 'node:assert/strict';
import {startTestServer, requestJson} from '../helpers/server.js';

const bottlingFields = ['ageYears', 'abv', 'volumeMl', 'releaseYear', 'distillationYear', 'bottlingYear', 'limitedEditionCount'];

test('numeric bottling and bottle writes reject negative values without changing stored data', async () => {
  const server = await startTestServer();
  const api = (path, method, data) => requestJson(server.base, path, method, data);
  try {
    for (const key of bottlingFields) {
      const rejected = await api('/api/bottlings', 'POST', {
        name: 'Invalid metadata', [key]: -1,
        // Supply a separate valid sample size to exercise nominal volume validation.
        firstBottle: {volumeType: 'sample', volumeMl: 50},
      });
      assert.equal(rejected.status, 400, `POST ${key}`);
    }
    assert.equal((await api('/api/collection')).data.bottlings.length, 0);
    const values = {ageYears: 0, abv: 46.25, volumeMl: 700, releaseYear: 2026, distillationYear: 2020, bottlingYear: 2026, limitedEditionCount: 0};
    const created = await api('/api/bottlings', 'POST', {
      name: 'Valid metadata', ...values, firstBottle: {volumeMl: 50, purchasePrice: 0},
    });
    assert.equal(created.status, 201);
    const {bottling, bottle} = created.data;
    const endpoint = `/api/bottlings/${bottling.id}`;
    const bottleEndpoint = `/api/bottles/${bottle.id}`;
    for (const key of bottlingFields) {
      assert.equal((await api(endpoint, 'PATCH', {[key]: -1})).status, 400, `PATCH ${key}`);
    }
    for (const key of ['volumeMl', 'purchasePrice']) {
      assert.equal((await api('/api/bottlings', 'POST', {name: 'Invalid first bottle', firstBottle: {[key]: -1}})).status, 400);
      assert.equal((await api('/api/bottles', 'POST', {bottlingId: bottling.id, [key]: -1})).status, 400);
      assert.equal((await api(bottleEndpoint, 'PATCH', {[key]: -1})).status, 400);
    }
    const stored = (await api('/api/collection')).data.bottlings;
    assert.equal(stored.length, 1);
    for (const key of bottlingFields) assert.equal(stored[0][key], values[key]);
    assert.equal(stored[0].bottles.length, 1);
    assert.equal(stored[0].bottles[0].volumeMl, 50);
    assert.equal(stored[0].bottles[0].purchasePrice, 0);
    assert.equal((await api(endpoint, 'PATCH', {abv: 0, ageYears: null, limitedEditionCount: null})).status, 200);
    assert.equal((await api(bottleEndpoint, 'PATCH', {purchasePrice: 12.34})).status, 200);
    assert.equal((await api(bottleEndpoint, 'PATCH', {purchasePrice: null})).status, 200);
    assert.equal((await api(endpoint, 'PATCH', {volumeMl: 0})).status, 400);
    assert.equal((await api(endpoint, 'PATCH', {releaseYear: 0})).status, 400);
  } finally {await server.stop();}
});

test('legacy negative bottling metadata remains readable and can be corrected without losing the collection', async () => {
  const server = await startTestServer();
  const api = (path, method, data) => requestJson(server.base, path, method, data);
  try {
    const created = await api('/api/bottlings', 'POST', {name: 'Legacy metadata'});
    assert.equal(created.status, 201);
    const snapshot = (await api('/api/test-fixtures/collection')).data;
    snapshot.bottlings[0].ageYears = -2;
    snapshot.bottlings[0].abv = -1;
    assert.equal((await api('/api/test-fixtures/collection', 'POST', snapshot)).status, 200);
    await server.restart();
    const endpoint = `/api/bottlings/${created.data.bottling.id}`;
    assert.equal((await api(endpoint)).data.bottling.ageYears, -2);
    assert.equal((await api(endpoint, 'PATCH', {name: 'Renamed legacy metadata'})).status, 200);
    assert.equal((await api(endpoint, 'PATCH', {ageYears: 12})).status, 200);
    const repaired = await api(endpoint, 'PATCH', {abv: null});
    assert.equal(repaired.status, 200);
    assert.equal(repaired.data.ageYears, 12);
    assert.equal(repaired.data.abv, null);
  } finally {await server.stop();}
});
