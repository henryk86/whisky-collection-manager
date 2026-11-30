import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {requestJson} from '../helpers/server.js';
import {session, seed} from './support.js';

const sizes = [390, 768, 1024, 1440];
const themes = ['light', 'dark'];

// Geometry is read from Chromium's layout boxes, not asserted from CSS text.
test(
  'browser: M4 detail panels and 2-/3-column fields keep their geometry in both themes',
  async () => {
    await session(async ({page, open, base}) => {
      const {bottling} = await seed(base, '008901');
      await open({query: `?bottling=${bottling.id}`});
      await page.locator('[data-region="detail-bottling"] [data-ds-detail-grid]').waitFor();
      for (const width of sizes) {
        await page.setViewportSize({width, height: 900});
        for (const theme of themes) {
          await page.evaluate(
            theme => {document.documentElement.dataset.theme = theme;},
            theme
          );
          const geometry = await page.evaluate(() => {
            const panel = document.querySelector('[data-region="detail-bottling"] [data-ds-panel="standard"]');
            const grid = panel.querySelector('[data-ds-detail-grid="2"]');
            const field = grid.querySelector('[data-ds-detail-field="fact"]');
            const r = panel.getBoundingClientRect();
            return {
              width: r.width,
              left: r.left,
              padding: getComputedStyle(panel).paddingLeft,
              cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
              fieldWidth: field.getBoundingClientRect().width,
              overflow: document.documentElement.scrollWidth - innerWidth,
              panelCount: panel.querySelectorAll('.panel').length,
            };
          });
          assert.ok(geometry.width > 0 && geometry.fieldWidth > 0, `${width}/${theme}: visible panel and fields`);
          assert.equal(geometry.panelCount, 0, 'no nested panel border');
          assert.ok(geometry.overflow <= 1, `${width}/${theme}: no horizontal overflow`);
          assert.ok(geometry.cols >= 1 && geometry.cols <= 2, `${width}/${theme}: 1–2 columns, never cramped 3`);
          assert.ok(parseFloat(geometry.padding) > 0);
        }
      }
    });
  }
);

test(
  'browser: M4 empty collection is a standalone onboarding state',
  async () => {
    await session(async ({page, open}) => {
      await open();
      await page.locator('[data-ds-empty-state="collection"]').waitFor();
      assert.equal(await page.locator('[data-ds-empty-state="collection"] .panel').count(), 0);
      const boxes = await page.locator('[data-ds-empty-state="collection"]').evaluate(el => ({
        border: getComputedStyle(el).borderTopStyle,
        overflow: document.documentElement.scrollWidth - innerWidth,
      }));
      assert.equal(boxes.border, 'dashed');
      assert.ok(boxes.overflow <= 1);
    });
  }
);

test(
  'browser: M4 missing attachments render quietly inside an existing bottle',
  async () => {
    await session(async ({page, open, base}) => {
      const {bottling} = await seed(base, '008902');
      await open({query: `?bottling=${bottling.id}`});
      const hint = page.locator('.bottle-documents [data-ds-empty-state="subtle"]');
      await hint.waitFor({state: 'visible'});
      assert.equal(await hint.evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
      assert.ok((await hint.innerText()).trim().length > 0);
    });
  }
);

test(
  'browser: M4 saved tasting notes use the common detail fields without losing text',
  async () => {
    await session(async ({page, open, base}) => {
      const {bottling} = await seed(base, '008903');
      const response = await fetch(
        base + `/api/bottlings/${bottling.id}/tastings`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            tastedOn: '2026-11-20',
            rating: 85,
            tastingNotes: {
              nose: 'Frucht & Vanille',
              palate: 'Malz',
              finish: 'Langer Abgang',
            },
          }),
        }
      );
      assert.equal(response.status, 201);
      await open({query: `?bottling=${bottling.id}`});
      const opener = page.locator('.tasting-summary-card [data-act="tastings-open"]');
      await opener.click();
      const notes = page.locator('.tasting-readonly-notes [data-ds-detail-field="note"]');
      await notes.first().waitFor();
      assert.equal(await notes.count(), 3);
      assert.match(await notes.first().innerText(), /Frucht & Vanille/);
      for (const width of [390, 1440]) {
        await page.setViewportSize({width, height: 900});
        const bounds = await notes.first().evaluate(el => ({
          width: el.getBoundingClientRect().width,
          overflow: document.documentElement.scrollWidth - innerWidth,
        }));
        assert.ok(bounds.width > 0 && bounds.overflow <= 1);
      }
    });
  }
);


test('browser: pending navigation retains the previous page and shows only delayed nonblocking progress', async () => {
  await session(async ({page, open}) => {
    await open();
    const oldPage = page.locator('[data-ds-empty-state="collection"]');
    await oldPage.waitFor();
    await page.evaluate(() => {
      window.__oldMain = document.querySelector('main');
      window.__oldHeader = document.querySelector('.site-header');
    });
    let release;
    const hold = new Promise(resolve => {release = resolve;});
    await page.route('**/js/views/analytics.js', async route => {
      await hold;
      await route.fallback();
    });
    try {
      await page.locator('#menu-button').click();
      await page.locator('#site-drawer [data-act="goto-analysis"]').click();
      const loading = page.locator('.ds-route-progress');
      await page.locator('main[inert][aria-busy="true"]').waitFor();
      assert.ok(await oldPage.isVisible(), 'The current content must remain visible');
      assert.equal(await page.locator('main .ds-loading-state').count(), 0);
      assert.equal(await page.locator('#site-drawer').isVisible(), false);
      assert.equal(await page.locator('.site-header [data-act="new"]').isDisabled(), true);
      assert.equal(await page.evaluate(() => window.__oldMain === document.querySelector('main') && window.__oldHeader === document.querySelector('.site-header')), true);
      await loading.waitFor();
      assert.equal((await loading.textContent()).trim(), 'Seite wird geladen …');
      for (const width of [390, 1366]) {
        await page.setViewportSize({width, height: 900});
        for (const theme of themes) {
          await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
          const geometry = await loading.evaluate(el => {
            const bar = el.getBoundingClientRect();
            return {position: getComputedStyle(el).position, pointerEvents: getComputedStyle(el).pointerEvents,
              top: bar.top, height: bar.height, width: bar.width, viewport: innerWidth,
              overflow: document.documentElement.scrollWidth - innerWidth};
          });
          assert.equal(geometry.position, 'fixed');
          assert.equal(geometry.pointerEvents, 'none');
          assert.equal(geometry.top, 0);
          assert.equal(geometry.height, 3);
          assert.equal(geometry.width, geometry.viewport);
          assert.ok(geometry.overflow <= 1);
          assert.ok(await oldPage.isVisible());
        }
      }
      await page.emulateMedia({reducedMotion: 'no-preference'});
      assert.notEqual(await loading.evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
      await page.emulateMedia({reducedMotion: 'reduce'});
      assert.equal(await loading.evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
    } finally {release();}
    await page.locator('.analytics-page').waitFor();
    assert.equal(await page.locator('main[inert], main[aria-busy="true"], main .ds-loading-state').count(), 0);
    assert.equal(await page.locator('.ds-route-progress').isVisible(), false);
    assert.equal(await page.locator('.site-header [data-act="new"]').isEnabled(), true);
    await page.evaluate(() => {
      window.__loadingFlashes = 0;
      window.__loadingObserver = new MutationObserver(() => {
        if (document.querySelector('.ds-route-progress:not([hidden]), main .ds-loading-state')) window.__loadingFlashes++;
      });
      window.__loadingObserver.observe(document.querySelector('#app'), {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']});
    });
    await page.locator('.site-header .brand').click();
    await oldPage.waitFor();
    assert.equal(await page.evaluate(() => {window.__loadingObserver.disconnect(); return window.__loadingFlashes;}), 0);
  });
});

test('browser: a superseded pending route never replaces the visible destination', async () => {
  await session(async ({page, open}) => {
    await open();
    const collection = page.locator('[data-ds-empty-state="collection"]');
    await collection.waitFor();
    let release;
    const hold = new Promise(resolve => {release = resolve;});
    let markStarted;
    const started = new Promise(resolve => {markStarted = resolve;});
    await page.route('**/js/views/analytics.js', async route => {
      markStarted();
      await hold;
      await route.fallback();
    });
    try {
      await page.locator('#menu-button').click();
      await page.locator('#site-drawer [data-act="goto-analysis"]').click();
      await started;
      await page.locator('main[inert]').waitFor();
      await page.locator('.site-header .brand').click();
      await page.locator('main:not([inert]) [data-ds-empty-state="collection"]').waitFor();
      assert.equal(await page.locator('.ds-route-progress').isVisible(), false);
    } finally {release();}
    // Revisiting the same target must await the existing module initialization
    // rather than letting the superseded navigation publish its result.
    await page.locator('#menu-button').click();
    await page.locator('#site-drawer [data-act="goto-analysis"]').click();
    await page.locator('.analytics-page').waitFor();
    assert.equal(await page.locator('main[inert], .ds-route-progress:not([hidden])').count(), 0);
  });
});

test('browser: only actual pending photos show the pulsing default bottle illustration', async () => {
  await session(async ({page, base, open}) => {
    const {bottling, bottle} = await seed(base, 'SKELETON-PHOTO');
    const empty = await seed(base, 'SKELETON-EMPTY');
    const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));
    const uploaded = await requestJson(base, `/api/bottles/${bottle.id}/photos`, 'POST', {image: `data:image/png;base64,${png.toString('base64')}`});
    assert.equal(uploaded.status, 201);
    // Install interception after the DOM-only HTTP bridge, before the first
    // view requesting private photos. Native lazy loading still selects them.
    await open({query: '?view=help'});
    let release;
    const hold = new Promise(resolve => {release = resolve;});
    await page.route('**/images/**', async route => {
      if (new URL(route.request().url()).searchParams.has('broken')) {
        return route.fulfill({status: 404, body: '', headers: {'Access-Control-Allow-Origin': '*'}});
      }
      await hold;
      await route.fulfill({status: 200, contentType: 'image/png', body: png, headers: {'Access-Control-Allow-Origin': '*'}});
    });
    const selector = `.whisky-card[data-id="${bottling.id}"] img[data-photo-load]`;
    const photo = page.locator(selector);
    try {
      await page.locator('.site-header .brand').click();
      await photo.waitFor();
      await photo.scrollIntoViewIfNeeded();
      await page.locator(`${selector}[data-photo-loading][data-photo-visible]`).waitFor();
      assert.equal(await photo.getAttribute('loading'), 'lazy');
      const missing = page.locator(`.whisky-card[data-id="${empty.bottling.id}"] img.image-placeholder`);
      await missing.waitFor();
      assert.equal(await missing.evaluate(el => el.hasAttribute('data-photo-load') || el.hasAttribute('data-photo-loading')), false);
      const placeholderUrl = await missing.evaluate(el => el.src);
      assert.equal(await missing.evaluate(el => getComputedStyle(el).animationName), 'none');
      for (const theme of themes) {
        await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
        const style = await photo.evaluate(el => {
          const css = getComputedStyle(el);
          return {image: css.backgroundImage, size: css.backgroundSize, repeat: css.backgroundRepeat, origin: css.backgroundOrigin};
        });
        assert.equal(style.image, `url("${placeholderUrl}")`, 'reuse the actual default bottle SVG, not a rectangular gradient');
        assert.equal(style.size, 'contain');
        assert.equal(style.repeat, 'no-repeat');
        assert.equal(style.origin, 'content-box');
      }
      await page.emulateMedia({reducedMotion: 'no-preference'});
      assert.equal(await photo.evaluate(el => getComputedStyle(el).animationName), 'ds-photo-loading');
      await page.emulateMedia({reducedMotion: 'reduce'});
      assert.equal(await photo.evaluate(el => getComputedStyle(el).animationName), 'none');
      assert.equal(await photo.evaluate(el => getComputedStyle(el).backgroundImage), `url("${placeholderUrl}")`);
      const frame = photo.locator('..');
      const before = await frame.boundingBox();
      release();
      await page.waitForFunction(selector => {
        const image = document.querySelector(selector);
        return image?.complete && image.naturalWidth > 0 && !image.hasAttribute('data-photo-loading');
      }, selector);
      assert.equal(await photo.evaluate(el => getComputedStyle(el).animationName), 'none');
      assert.equal(await photo.evaluate(el => getComputedStyle(el).backgroundImage), 'none');
      const after = await frame.boundingBox();
      assert.equal(after.width, before.width);
      assert.equal(after.height, before.height);
      // A permanently broken source settles to a static placeholder after bounded retries.
      await photo.evaluate(el => {el.src += '&broken=1';});
      await page.waitForFunction(selector => {
        const image = document.querySelector(selector);
        return image?.complete && image.naturalWidth === 0 && image.hasAttribute('data-photo-failed') && !image.hasAttribute('data-photo-loading');
      }, selector);
      assert.equal(await photo.evaluate(el => getComputedStyle(el).animationName), 'none');
      assert.equal(await photo.evaluate(el => getComputedStyle(el).backgroundImage), `url("${placeholderUrl}")`);
    } finally {release();}
  });
});

test('browser: reopening the drawer during navigation preserves it across the route commit', async () => {
  await session(async ({page, open}) => {
    await open();
    let release;
    const hold = new Promise(resolve => {release = resolve;});
    await page.route('**/js/views/analytics.js', async route => {
      await hold;
      await route.fallback();
    });
    const drawer = page.locator('#site-drawer');
    const link = drawer.locator('[data-act="goto-warehouse"]');
    try {
      await page.locator('#menu-button').click();
      await drawer.locator('[data-act="goto-analysis"]').click();
      await page.locator('main[inert]').waitFor();
      await page.locator('#menu-button').click();
      await drawer.waitFor();
      await link.focus();
      await link.evaluate(element => {window.__pendingDrawerLink = element;});
      release();
      await page.locator('main:not([inert]) .analytics-page:not(.warehouse-page)').waitFor();
      assert.equal(await drawer.isVisible(), true);
      assert.equal(await page.locator('#menu-button').getAttribute('aria-expanded'), 'true');
      assert.equal(await link.evaluate(element => element === window.__pendingDrawerLink && element === document.activeElement), true);
      assert.equal(await drawer.locator('[data-act="goto-analysis"]').getAttribute('aria-current'), 'page');
      await link.click();
      await page.locator('main:not([inert]) .warehouse-page').waitFor();
      assert.equal(await drawer.isVisible(), false);
      assert.equal(await link.getAttribute('aria-current'), 'page');
    } finally {release();}
  });
});

test('browser: pending cover replacement keeps the summary and bottle position stable', async () => {
  await session(async ({page, base, open}) => {
    const {bottling, bottle} = await seed(base, 'COVER-GEOMETRY');
    const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));
    assert.equal((await requestJson(base, `/api/bottles/${bottle.id}/photos`, 'POST', {
      image: `data:image/png;base64,${png.toString('base64')}`,
    })).status, 201);
    await open({query: `?bottling=${bottling.id}`});
    const selector = '.detail-summary-photo .hero-photo-open img';
    const image = page.locator(selector);
    await page.waitForFunction(selector => {
      const image = document.querySelector(selector);
      return image?.complete && image.naturalWidth > 0;
    }, selector);
    for (const width of [1366, 390]) {
      await page.setViewportSize({width, height: 900});
      let release;
      const hold = new Promise(resolve => {release = resolve;});
      const marker = `cover-geometry-${width}`;
      await page.route(url => url.searchParams.has(marker), async route => {
        await hold;
        await route.fulfill({status: 200, contentType: 'image/png', body: png, headers: {'Access-Control-Allow-Origin': '*'}});
      });
      const geometry = () => page.evaluate(() => {
        const cover = document.querySelector('.detail-summary-photo .hero-photo').getBoundingClientRect();
        const summary = document.querySelector('.detail-summary-grid').getBoundingClientRect();
        const card = document.querySelector('.bottle-entry').getBoundingClientRect();
        return {coverHeight: cover.height, summaryHeight: summary.height, cardY: card.top + window.scrollY};
      });
      try {
        const before = await geometry();
        await image.evaluate((element, marker) => {
          const url = new URL(element.src);
          url.searchParams.set(marker, '1');
          element.src = url.href;
        }, marker);
        await page.locator(`${selector}[data-photo-loading]`).waitFor();
        assert.deepEqual(await geometry(), before, 'pending cover must not shift the summary or the physical bottles');
        release();
        await page.waitForFunction(selector => {
          const image = document.querySelector(selector);
          return image?.complete && image.naturalWidth > 0 && !image.hasAttribute('data-photo-loading');
        }, selector);
        assert.deepEqual(await geometry(), before, 'decoded cover must retain the reserved frame');
      } finally {release();}
    }
  });
});

test('browser: a visible image variant retries temporary overload and clears its loading state', async () => {
  await session(async ({page, base, open}) => {
    const {bottling, bottle} = await seed(base, 'RETRY-PHOTO');
    const png = fs.readFileSync(new URL('../fixtures/photo-import-reference.png', import.meta.url));
    assert.equal((await requestJson(base, `/api/bottles/${bottle.id}/photos`, 'POST', {image: `data:image/png;base64,${png.toString('base64')}`})).status, 201);
    await open({query: '?view=help'});
    let attempts = 0;
    await page.route('**/images/**', async route => {
      attempts++;
      if (attempts === 1) return route.fulfill({status: 503, body: '', headers: {'Cache-Control': 'no-store', 'Retry-After': '2', 'Access-Control-Allow-Origin': '*'}});
      return route.fulfill({status: 200, contentType: 'image/png', body: png, headers: {'Access-Control-Allow-Origin': '*'}});
    });
    await page.locator('.site-header .brand').click();
    const selector = `.whisky-card[data-id="${bottling.id}"] img[data-photo-load]`;
    const photo = page.locator(selector);
    await photo.waitFor();
    await photo.scrollIntoViewIfNeeded();
    await page.waitForFunction(selector => {
      const image = document.querySelector(selector);
      return image?.complete && image.naturalWidth > 0 && !image.hasAttribute('data-photo-loading');
    }, selector);
    assert.equal(attempts, 2);
    assert.equal(await page.locator(`${selector}[data-photo-failed]`).count(), 0);
  });
});
