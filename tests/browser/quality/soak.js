import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {session} from '../support.js';
import {json} from '../../helpers/quality-fixtures.js';

const mib = 1024 * 1024;
const limits = {serverHeap: 24 * mib, serverExternal: 64 * mib, serverRss: 96 * mib, browserHeap: 24 * mib, nodes: 500, listeners: 200, documents: 5};
const cycles = Number(process.env.WCM_SOAK_CYCLES || 100);
test('repeated navigation, modal edits and durable writes do not retain unbounded resources', {timeout: 1200000}, async () => {
  assert.ok(Number.isInteger(cycles) && cycles >= 20 && cycles <= 1000);
  const samples = [];
  fs.mkdirSync('test-artifacts', {recursive: true});
  try {
    await session(async ({page, open, base, sampleMemory}) => {
      const created = await json(base, '/api/bottlings', 'POST', {name: 'Soak fixture', firstBottle: {inventoryNumber: 'SOAK-1'}});
      assert.equal(created.status, 201);
      const {bottling, bottle} = created.data;
      const cdp = await page.context().newCDPSession(page);
      await open();
      // Exercise the retained table picker, not only routes that unmount it.
      await page.locator('[data-act="toggle-view"][aria-pressed="false"]').click();
      const picker = page.locator('.collection-table-columns');
      await picker.locator('summary').click();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const {result: {objectId}} = await cdp.send('Runtime.evaluate', {expression: 'document.querySelector(".collection-table-columns")'});
      assert.ok(objectId);
      const initial = await picker.elementHandle();
      const choice = picker.locator('[data-collection-column="editing"]');
      const originallyChecked = await choice.isChecked();
      try {
        assert.equal((await cdp.send('DOMDebugger.getEventListeners', {objectId})).listeners.filter(item => item.type === 'toggle').length, 0);
        // Changing a column exercises the real render path without focusing outside the disclosure.
        for (let i = 0; i < cycles; i++) {
          const checked = i % 2 === 0 ? !originallyChecked : originallyChecked;
          await choice.setChecked(checked);
          assert.equal(await page.locator('thead [data-column="editing"]').count(), Number(checked));
          assert.equal(await picker.evaluate(node => node.open), true);
          assert.equal(await picker.evaluate((node, previous) => node === previous, initial), true);
          assert.equal((await cdp.send('DOMDebugger.getEventListeners', {objectId})).listeners.filter(item => item.type === 'toggle').length, 0);
        }
        await choice.setChecked(originallyChecked);
        await page.locator('#search').focus();
        assert.equal(await picker.evaluate(node => node.open), false);
        for (let i = 0; i < cycles; i++) {
          await page.locator('#search').fill(i % 2 ? 'Soak' : 'So');
          assert.equal(await picker.evaluate(node => node.open), false);
        }
        assert.equal(await picker.evaluate((node, previous) => node === previous, initial), true);
        assert.equal((await cdp.send('DOMDebugger.getEventListeners', {objectId})).listeners.filter(item => item.type === 'toggle').length, 0);
      } finally {
        await initial.dispose();
        await cdp.send('Runtime.releaseObject', {objectId});
      }
      await page.locator('#search').fill('');
      await page.locator('[data-act="toggle-view"][aria-pressed="false"]').click();
      for (let i = 0; i < cycles; i++) {
        await page.locator(`.whisky-card[data-id="${bottling.id}"]`).click();
        await page.locator(`#bottle-${bottle.id} [data-act="edit-bottle"]`).click();
        const form = page.locator('#bottle-form');
        await form.locator('[name="comment"]').fill(`Cycle ${i}`);
        await form.locator('[type="submit"]').click();
        await form.waitFor({state: 'detached'});
        await page.locator('header [data-act="toggle-menu"]').click();
        await page.locator('#site-drawer [data-act="goto-home"]').click();
        await page.locator(`.whisky-card[data-id="${bottling.id}"]`).waitFor();
        if (i >= 4 && ((i + 1) % 5 === 0 || i === cycles - 1)) {
          await cdp.send('HeapProfiler.collectGarbage');
          const browser = await cdp.send('Runtime.getHeapUsage');
          const dom = await cdp.send('Memory.getDOMCounters');
          const server = await sampleMemory();
          samples.push({cycle: i + 1, browserHeap: browser.usedSize, nodes: dom.nodes, listeners: dom.jsEventListeners, documents: dom.documents, serverHeap: server.heapUsed, serverExternal: server.external, serverRss: server.rss});
        }
      }
      const saved = await json(base, `/api/bottlings/${bottling.id}`);
      assert.equal(saved.data.bottling.bottles[0].comment, `Cycle ${cycles - 1}`);
      await cdp.detach();
    }, undefined, {measureMemory: true});
    const start = samples.slice(0, 2), end = samples.slice(-2);
    for (const [name, limit] of Object.entries(limits)) {
      const growth = (end[0][name] + end[1][name] - start[0][name] - start[1][name]) / 2;
      assert.ok(growth <= limit, `${name}: growth ${growth} exceeds initial budget ${limit}`);
    }
  } finally {fs.writeFileSync('test-artifacts/soak.json', JSON.stringify({cycles, limits, samples}, null, 2));}
});
