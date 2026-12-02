import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {requestJson} from '../helpers/server.js';
import {browserEngine, seed, session} from './support.js';

// Exercise the real modal and native mouse input, not a stand-in for the
// controller. Derive the permissible range from the actual painted image
// (excluding CSS padding and any object-fit letterboxing).
async function geometry(stage) {
  return stage.evaluate(el => {
    const image = el.querySelector('img');
    const style = getComputedStyle(image);
    const matrix = new DOMMatrixReadOnly(style.transform);
    const rect = el.getBoundingClientRect();
    const picture = image.getBoundingClientRect();
    const contentWidth = image.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const contentHeight = image.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const fit = Math.min(contentWidth / image.naturalWidth, contentHeight / image.naturalHeight);
    const width = fit * image.naturalWidth * matrix.a;
    const height = fit * image.naturalHeight * matrix.d;
    return {
      x: picture.x + picture.width / 2 - (rect.x + rect.width / 2),
      y: picture.y + picture.height / 2 - (rect.y + rect.height / 2),
      zoom: matrix.a,
      maxX: Math.max(0, (width - rect.width) / 2), maxY: Math.max(0, (height - rect.height) / 2),
      left: rect.x, right: rect.right, top: rect.y, bottom: rect.bottom,
      cx: rect.x + rect.width / 2, cy: rect.y + rect.height / 2,
      aspect: image.naturalWidth / image.naturalHeight,
      cursor: getComputedStyle(el).cursor,
    };
  });
}

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) <= 2, `${message}: ${actual} vs ${expected}`);
}

function clamp(value, max) {
  return Math.max(-max, Math.min(max, value));
}

function assertBounds(current) {
  near(current.x, clamp(current.x, current.maxX), 'horizontal painted-image bound');
  near(current.y, clamp(current.y, current.maxY), 'vertical painted-image bound');
}

async function waitImage(page) {
  await page.waitForFunction(() => {
    const image = document.querySelector('.photo-lightbox-image');
    return image?.complete && image.naturalWidth > 0;
  });
}

async function openGallery({page, open, base}, sizes) {
  const {bottling, bottle} = await seed(base, 'ZOOM-PAN');
  for (const [width, height] of sizes) {
    const png = await sharp({create: {width, height, channels: 3, background: '#92754c'}}).png().toBuffer();
    const result = await requestJson(base, `/api/bottles/${bottle.id}/photos`, 'POST', {image: `data:image/png;base64,${png.toString('base64')}`});
    assert.equal(result.status, 201);
  }
  await open({query: `?bottling=${bottling.id}`});
  await page.locator('.bottle-photos .photo-tile [data-act="open-photo"]').first().click();
  await waitImage(page);
  return page.locator('.photo-lightbox-stage');
}

async function drag(page, stage, dx, dy) {
  const before = await geometry(stage);
  const viewport = page.viewportSize();
  const targetX = Math.max(2, Math.min(viewport.width - 2, before.cx + dx));
  const targetY = Math.max(2, Math.min(viewport.height - 2, before.cy + dy));
  await page.mouse.move(before.cx, before.cy);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY, {steps: 6});
  const moved = await geometry(stage);
  near(moved.x, clamp(before.x + targetX - before.cx, moved.maxX), 'native mouse horizontal translation');
  near(moved.y, clamp(before.y + targetY - before.cy, moved.maxY), 'native mouse vertical translation');
  await page.mouse.up();
  return moved;
}

async function reset(page, stage) {
  await page.locator('[data-act="photo-zoom-reset"]').click();
  const current = await geometry(stage);
  assert.equal(current.zoom, 1);
  near(current.x, 0, 'reset x');
  near(current.y, 0, 'reset y');
}

async function zoomIn(page, count) {
  for (let i = 0; i < count; i++) await page.locator('[data-act="photo-zoom-in"]').click();
}

async function verifyEdges(page, stage) {
  for (const direction of [1, -1]) {
    let current;
    // Several drags are needed when the zoomed image is wider than a screen.
    for (let i = 0; i < 10; i++) {
      current = await drag(page, stage, direction * 10000, direction * 10000);
      if (Math.abs(current.x - direction * current.maxX) <= 2 && Math.abs(current.y - direction * current.maxY) <= 2) break;
    }
    near(current.x, direction * current.maxX, 'reached horizontal edge');
    near(current.y, direction * current.maxY, 'reached vertical edge');
    assertBounds(current);
    const after = await geometry(stage);
    assert.equal(after.cursor, 'grab');
    // Moving without a pressed button after an outside release must not pan.
    await page.mouse.move(current.cx, current.cy);
    const idle = await geometry(stage);
    near(idle.x, after.x, 'released x');
    near(idle.y, after.y, 'released y');
  }
}

test('browser: native mouse panning, actual image bounds, zoom controls and navigation', async () => {
  await session(async context => {
    const {page} = context;
    const stage = await openGallery(context, [[1100, 420], [420, 1100], [800, 800]]);
    for (let index = 0; index < 3; index++) {
      const initial = await geometry(stage);
      assert.equal(initial.zoom, 1);
      near(initial.x, 0, 'initial x');
      near(initial.y, 0, 'initial y');
      if (index === 0) assert.ok(initial.aspect > 2);
      if (index === 1) assert.ok(initial.aspect < .5);
      if (index === 2) near(initial.aspect, 1, 'square image');
      for (const count of [2, 5]) {
        await zoomIn(page, count);
        const magnified = await geometry(stage);
        assert.ok(magnified.zoom > 1);
        assert.equal(magnified.cursor, 'grab');
        const moved = await drag(page, stage, 46, 37);
        assert.ok(Math.abs(moved.x) > 2 || Math.abs(moved.y) > 2, 'at least one axis pans with actual pointer input');
        await verifyEdges(page, stage);
        await reset(page, stage);
      }
      // Wheel zoom at the image centre, then pan and zoom out again.
      await page.mouse.move(initial.cx, initial.cy);
      await page.mouse.wheel(0, -140);
      await page.waitForFunction(() => document.querySelector('[data-photo-zoom-level]').textContent !== '100 %');
      await drag(page, stage, -35, 29);
      await page.locator('[data-act="photo-zoom-out"]').click();
      assertBounds(await geometry(stage));
      if (index < 2) {
        const oldSrc = await stage.locator('img').getAttribute('src');
        await page.locator('[data-act="photo-next"]').click();
        await page.waitForFunction(src => document.querySelector('.photo-lightbox-image').getAttribute('src') !== src, oldSrc);
        await waitImage(page);
      }
    }
    await page.keyboard.press('Escape');
    await stage.waitFor({state: 'detached'});
    await page.locator('.bottle-photos .photo-tile [data-act="open-photo"]').first().click();
    await waitImage(page);
    assert.equal((await geometry(stage)).zoom, 1);
    // Reopening never keeps a stale transform or installs duplicate handlers.
    await zoomIn(page, 4);
    await drag(page, stage, -40, 35);
    await page.setViewportSize({width: 390, height: 844});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assertBounds(await geometry(stage));
    await drag(page, stage, 30, -30);
  });
});

test('browser: native drag is cancelled and interrupted captured pointers cannot leave stale pan state', async () => {
  await session(async context => {
    const {page} = context;
    const stage = await openGallery(context, [[900, 900]]);
    await zoomIn(page, 4);
    const before = await geometry(stage);
    // This guard is required even if a particular engine already honors the
    // draggable attribute and the image's pointer-events CSS.
    const nativeDrag = await stage.evaluate(el => {
      const img = el.querySelector('img');
      const event = new DragEvent('dragstart', {bubbles: true, cancelable: true});
      const allowed = img.dispatchEvent(event);
      el.addEventListener('pointerdown', e => {
        el.dataset.testPointer = String(e.pointerId);
        el.dataset.testPrevented = String(e.defaultPrevented);
      });
      el.addEventListener('dragstart', () => {el.dataset.testNativeDrag = 'true';});
      return {allowed, prevented: event.defaultPrevented, draggable: img.draggable};
    });
    assert.equal(nativeDrag.draggable, false);
    assert.equal(nativeDrag.allowed, false);
    assert.equal(nativeDrag.prevented, true);
    for (const interruption of ['pointercancel', 'lostpointercapture', 'blur']) {
      await page.mouse.move(before.cx, before.cy);
      await page.mouse.down();
      await page.mouse.move(before.cx + 28, before.cy + 30, {steps: 4});
      const moved = await geometry(stage);
      assert.equal(moved.cursor, 'grabbing');
      assert.equal(await stage.getAttribute('data-test-prevented'), 'true');
      assert.equal(await stage.getAttribute('data-test-native-drag'), null);
      assert.ok(Math.abs(moved.y) > 2);
      await stage.evaluate((el, type) => {
        const pointerId = Number(el.dataset.testPointer);
        if (type === 'lostpointercapture') el.releasePointerCapture(pointerId);
        else if (type === 'blur') window.dispatchEvent(new Event('blur'));
        else el.dispatchEvent(new PointerEvent(type, {pointerId, pointerType: 'mouse', bubbles: true}));
      }, interruption);
      await page.mouse.move(before.cx + 60, before.cy + 55, {steps: 3});
      const cancelled = await geometry(stage);
      assert.equal(cancelled.cursor, 'grab');
      near(cancelled.x, moved.x, 'cancelled x');
      near(cancelled.y, moved.y, 'cancelled y');
      await page.mouse.up();
      await drag(page, stage, -28, -30);
    }
    await reset(page, stage);
    const centre = await geometry(stage);
    await page.mouse.dblclick(centre.cx, centre.cy);
    assert.equal((await geometry(stage)).zoom, 2);
  });
});

test('browser: touch pinch, one-finger pan and cancellation use the same pointer controller', {skip: browserEngine !== 'chromium' && 'Native multi-touch injection is available through Chromium CDP'}, async () => {
  await session(async context => {
    const {page} = context;
    await page.setViewportSize({width: 390, height: 844});
    const stage = await openGallery(context, [[800, 800]]);
    const client = await page.context().newCDPSession(page);
    try {
      await client.send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 2});
      const start = await geometry(stage);
      const touch = (id, x, y) => ({id, x, y});

      const send = async (type, touchPoints) => {
        await client.send('Input.dispatchTouchEvent', {type, touchPoints});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      };
      await send('touchStart', [touch(1, start.cx - 35, start.cy), touch(2, start.cx + 35, start.cy)]);
      await send('touchMove', [touch(1, start.cx - 90, start.cy), touch(2, start.cx + 90, start.cy)]);
      await send('touchEnd', []);
      const pinched = await geometry(stage);
      assert.ok(pinched.zoom > 2, `actual pinch zoom: ${pinched.zoom}`);
      await send('touchStart', [touch(1, start.cx, start.cy)]);
      await send('touchMove', [touch(1, start.cx + 35, start.cy - 30)]);
      const panned = await geometry(stage);
      near(panned.x, clamp(pinched.x + 35, panned.maxX), 'touch x');
      near(panned.y, clamp(pinched.y - 30, panned.maxY), 'touch y');
      await send('touchCancel', []);
      await send('touchStart', [touch(1, start.cx, start.cy)]);
      await send('touchMove', [touch(1, start.cx - 25, start.cy + 25)]);
      await send('touchEnd', []);
      const resumed = await geometry(stage);
      near(resumed.x, clamp(panned.x - 25, resumed.maxX), 'touch after cancel x');
      near(resumed.y, clamp(panned.y + 25, resumed.maxY), 'touch after cancel y');
      assertBounds(resumed);
      await reset(page, stage);
    } finally {
      await client.detach();
    }
  });
});
