import test from 'node:test';
import assert from 'node:assert/strict';
import {getWarehouseRenderPreferences, saveWarehouseRenderPreference, WAREHOUSE_RENDER_KEY}
  from '../../public/js/domain/warehouse-render-preferences.js';

test('3D rendering preferences are device-local, validated and default to dynamic 96 by 256 with a 10 cm footprint', () => {
  const values = new Map();
  const storage = {getItem: key => values.get(key), setItem: (key, value) => values.set(key, value)};
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 96, side: 256, dynamic: true, footprintCm: 10});
  assert.equal(saveWarehouseRenderPreference('limit', 0, storage), true);
  assert.equal(saveWarehouseRenderPreference('side', 512, storage), true);
  assert.equal(saveWarehouseRenderPreference('dynamic', false, storage), true);
  assert.equal(saveWarehouseRenderPreference('footprintCm', 15, storage), true);
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 0, side: 512, dynamic: false, footprintCm: 15});
  assert.equal(saveWarehouseRenderPreference('unknown', 123, storage), false);
  values.set(WAREHOUSE_RENDER_KEY, '{broken');
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 96, side: 256, dynamic: true, footprintCm: 10});
  values.set(WAREHOUSE_RENDER_KEY, JSON.stringify({limit: -1, side: 99999, dynamic: null, footprintCm: 0}));
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 96, side: 256, dynamic: true, footprintCm: 10});
  assert.equal(saveWarehouseRenderPreference('side', 512, {getItem() {throw Error();}, setItem() {throw Error();}}), false);
});

test('existing rendering preferences acquire the new default without changing other settings', () => {
  const storage = {getItem: () => JSON.stringify({limit: 192, side: 512, dynamic: false})};
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 192, side: 512, dynamic: false, footprintCm: 10});
});
