import test from 'node:test';
import assert from 'node:assert/strict';
import {getWarehouseRenderPreferences, saveWarehouseRenderPreference, WAREHOUSE_RENDER_KEY}
  from '../../public/js/domain/warehouse-render-preferences.js';

test('3D rendering preferences are device-local, validated and default to dynamic 96 by 256', () => {
  const values = new Map();
  const storage = {getItem: key => values.get(key), setItem: (key, value) => values.set(key, value)};
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 96, side: 256, dynamic: true});
  assert.equal(saveWarehouseRenderPreference('limit', 0, storage), true);
  assert.equal(saveWarehouseRenderPreference('side', 512, storage), true);
  assert.equal(saveWarehouseRenderPreference('dynamic', false, storage), true);
  assert.equal(saveWarehouseRenderPreference('footprintCm', 15, storage), false);
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 0, side: 512, dynamic: false});
  assert.equal(saveWarehouseRenderPreference('unknown', 123, storage), false);
  values.set(WAREHOUSE_RENDER_KEY, '{broken');
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 96, side: 256, dynamic: true});
  values.set(WAREHOUSE_RENDER_KEY, JSON.stringify({limit: -1, side: 99999, dynamic: null, footprintCm: 0}));
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 96, side: 256, dynamic: true});
  assert.equal(saveWarehouseRenderPreference('side', 512, {getItem() {throw Error();}, setItem() {throw Error();}}), false);
});

test('obsolete footprint settings are ignored without changing other settings', () => {
  const storage = {getItem: () => JSON.stringify({limit: 192, side: 512, dynamic: false, footprintCm: 15})};
  assert.deepEqual(getWarehouseRenderPreferences(storage), {limit: 192, side: 512, dynamic: false});
});
