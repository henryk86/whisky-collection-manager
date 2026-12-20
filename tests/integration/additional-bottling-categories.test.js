import test from 'node:test';
import assert from 'node:assert/strict';
import {startTestServer, requestJson} from '../helpers/server.js';

for (const [type, name] of [['gin', 'Gin'], ['new_make', 'New Make']]) {
  test(`${name} can be created, persisted, and exported as a regular bottling`, async () => {
    const ctx = await startTestServer();
    try {
      const created = await requestJson(ctx.base, '/api/bottlings', 'POST', {
        name: `${name} test bottling`,
        whiskyType: type,
        firstBottle: {status: 'closed'},
      });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      assert.equal(created.data.bottling.whiskyType, type);
      assert.equal(created.data.bottle.status, 'closed');
      const collection = await requestJson(ctx.base, '/api/collection');
      assert.equal(collection.data.bottlings.find(b => b.id === created.data.bottling.id)?.whiskyType, type);
      const csv = await fetch(`${ctx.base}/api/export/csv`);
      assert.equal(csv.status, 200);
      assert.ok((await csv.text()).includes(name));
    } finally {
      await ctx.stop();
    }
  });
}
