import test from 'node:test';
import assert from 'node:assert/strict';
import {requestJson as api, startTestServer} from '../helpers/server.js';

test('distillery regions survive updates, validation failures and restart including an explicit blank', async t => {
  const ctx = await startTestServer();
  t.after(() => ctx.stop());
  const name = 'Region Test';
  const created = await api(ctx.base, '/api/distilleries', 'POST', {name, country: 'Germany', region: '  Bayern '});
  assert.equal(created.status, 201);
  assert.equal(created.data.region, 'Bayern');
  const path = '/api/distilleries/' + created.data.id;
  const renamed = await api(ctx.base, path, 'PATCH', {name: name + ' 2'});
  assert.equal(renamed.data.region, 'Bayern');
  for (const region of [null, 12, 'Bad\nvalue', 'x'.repeat(101)]) {
    const rejected = await api(ctx.base, path, 'PATCH', {name, region});
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.errorCode, 'api.errors.invalidDistilleryRegion');
  }
  assert.equal((await api(ctx.base, path)).data.region, 'Bayern');
  const site = (await api(ctx.base, '/api/collection')).data.distilleries.find(item => item.name === 'Ardbeg');
  assert.equal(site.region, 'Islay');
  const url = '/api/distilleries/' + site.id;
  const cleared = await api(ctx.base, url, 'PATCH', {name: site.name, region: ''});
  assert.equal(cleared.status, 200);
  await ctx.restart();
  assert.equal((await api(ctx.base, url)).data.region, '');
  assert.equal((await api(ctx.base, path)).data.region, 'Bayern');
});
