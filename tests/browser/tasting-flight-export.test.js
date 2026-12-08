import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {domOnly, session} from './support.js';

// Exercise the real immutable HTTP build, not a fixture that exposes every SVG
// from the checkout. The latter concealed the production-only export failure.
test('browser: flight sheet exports using versioned resources and accessible gold radios', async () => {
  await session(async ({page, base}) => {
    const prefix = await (await fetch(`${base}/build/current`)).text();
    const publicBase = `${base}${prefix}public/`;
    const html = `<html lang="de"><head><base href="${base}/"><link rel="stylesheet" href="${publicBase}style.css"></head><body><main id="fixture"></main><div id="modal-root"></div></body></html>`;
    if (domOnly) {
      await page.goto('about:blank');
      await page.setContent(html);
    } else {
      await page.route(`${base}/flight-export-fixture`, route => route.fulfill({contentType: 'text/html', body: html}));
      await page.goto(`${base}/flight-export-fixture`);
    }
    const model = {
      title: 'Whisky im Vergleich', date: '08.12.2026', brand: 'Whisky Collection Manager', count: '2 Proben',
      samples: [
        {title: 'Kilchoman 03-year-old', subtitle: '100% Islay - Inaugural Release', cask: 'Bourbon Casks', facts: '3 Jahre - 50 % Vol.', years: 'Destilliert 2008'},
        {title: 'Big Peat 1992 - The Gold Edition DL', subtitle: 'The Vintage Series', cask: 'Sherry Butt', facts: '25 Jahre - 52,1 % Vol.', years: 'Abgefüllt 2017'},
      ],
    };
    const logoResponses = [];
    page.on('response', response => {
      if (response.url() === `${publicBase}assets/app-icon.svg`) logoResponses.push(response.status());
    });
    const results = await page.evaluate(async ({publicBase, model}) => {
      const {buildFlightSheet} = await import(`${publicBase}js/features/tasting-flight/export.js`);
      const {flightSheetDialog, bindFlightSheetOptions} = await import(`${publicBase}js/features/tasting-flight/notes-dialog.js`);
      const {replaceContent} = await import(`${publicBase}js/ui/dom-renderer.js`);
      const {modalFrame} = await import(`${publicBase}js/ui/modal-layout.js`);
      const {t} = await import(`${publicBase}js/i18n/index.js`);
      const fixture = document.querySelector('#modal-root');
      replaceContent(fixture, modalFrame({title: t('tastingFlights.sheetDialogTitle'), content: flightSheetDialog('flight-1', model.samples.length), closeLabel: t('common.actions.cancel')}));
      bindFlightSheetOptions(fixture.querySelector('[data-flight-sheet-options]'), model.samples.length);
      const outputs = [];
      for (const density of [0, 1, 2]) {
        const pdf = await buildFlightSheet(model, density);
        const text = await pdf.text();
        outputs.push({type: pdf.type, magic: text.slice(0, 5), pages: Number(text.match(/\/Count (\d+) \/Kids/)?.[1]), image: text.includes('/Subtype /Image')});
      }
      return outputs;
    }, {publicBase, model});
    assert.deepEqual(results, [1, 3, 2].map(pages => ({type: 'application/pdf', magic: '%PDF-', pages, image: true})));
    assert.ok(logoResponses.length > 0);
    assert.ok(logoResponses.every(status => status === 200 || status === 304));
    const radio = value => page.locator(`input[name="flight-sheet-density"][value="${value}"]`);

    const metrics = input => input.evaluate(node => {
      const css = getComputedStyle(node), rect = node.getBoundingClientRect();
      return {width: rect.width, height: rect.height, appearance: css.appearance, border: css.borderTopColor, background: css.backgroundColor, backgroundClip: css.backgroundClip, padding: css.padding, outline: css.outlineStyle, outlineWidth: css.outlineWidth, outlineOffset: css.outlineOffset, focusVisible: node.matches(':focus-visible')};
    });
    // Check pixels of the visible glyph, not just CSS declarations: a checked
    // control can have correct dimensions and semantics but render no dot.

    const centerPixel = async input => {
      const {data, info} = await sharp(await input.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject: true});
      const offset = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
      return [...data.subarray(offset, offset + 3)];
    };

    const assertVisibleSelection = async (checked, unchecked) => {
      assert.ok(await checked.isChecked());
      assert.ok(!await unchecked.isChecked());
      const selected = await metrics(checked);
      assert.equal(selected.backgroundClip, 'content-box');
      assert.equal(selected.padding, '3px');
      assert.notEqual(selected.background, (await metrics(unchecked)).background);
      assert.notEqual(selected.background, 'rgba(0, 0, 0, 0)');
      const [dot, empty] = await Promise.all([centerPixel(checked), centerPixel(unchecked)]);
      assert.notDeepEqual(dot, empty, 'selected radio must paint a visible center dot');
      assert.deepEqual(dot, selected.background.match(/\d+/g).slice(0, 3).map(Number));
    };

    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({width, height: 900});
      for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
        await radio(2).click();
        const selected = await metrics(radio(2));
        assert.equal(selected.width, 18);
        assert.equal(selected.height, 18);
        assert.equal(selected.appearance, 'none');
        await assertVisibleSelection(radio(2), radio(3));
        assert.notEqual(selected.border, 'rgb(0, 0, 0)');
        assert.equal(selected.outline, 'none');
        assert.ok(await page.locator('.dialog').evaluate(node => node.scrollWidth <= node.clientWidth + 1));
        if (width === 1440) await page.locator('.dialog').screenshot({path: `test-artifacts/flight-export-radios-${theme}.png`, animations: 'disabled'});
        await page.keyboard.press('ArrowDown');
        assert.ok(await radio(3).isChecked());
        const keyboard = await metrics(radio(3));
        assert.ok(keyboard.focusVisible);
        assert.equal(keyboard.outline, 'solid');
        assert.equal(keyboard.outlineWidth, '2px');
        assert.equal(keyboard.outlineOffset, '2px');
        await assertVisibleSelection(radio(3), radio(2));
      }
    }
    // Older and newer token sets can differ. The selected dot must still
    // paint in the documented accent color without the choice-focus token.
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => {
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.setProperty('--ds-color-choice-focus', 'initial');
      }, theme);
      await radio(2).click();
      await assertVisibleSelection(radio(2), radio(3));
      const accent = await radio(2).evaluate(node => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--ds-color-accent)';
        node.parentElement.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
      assert.equal((await metrics(radio(2))).background, accent);
      await radio(3).click();
      await assertVisibleSelection(radio(3), radio(2));
    }
    await page.evaluate(() => document.documentElement.style.removeProperty('--ds-color-choice-focus'));
    await page.emulateMedia({forcedColors: 'active'});
    assert.equal((await metrics(radio(3))).appearance, 'auto');
    assert.equal((await metrics(radio(3))).padding, '0px');
    assert.ok(await radio(3).isChecked());
  }, undefined, {prepareAssets: true});
});
