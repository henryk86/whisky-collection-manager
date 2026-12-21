import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {WHISKY_TYPE_LABELS} from '../../shared/bottle-status.js';
import {WHISKY_TYPES} from '../../server/domain/collection.js';
import {whiskyTypeName} from '../../public/js/domain/labels.js';

for (const [type, name] of [['gin', 'Gin'], ['new_make', 'New Make']]) {
  test(`${name} is a canonical category across validation and display`, () => {
    assert.equal(WHISKY_TYPE_LABELS[type], name);
    assert.ok(WHISKY_TYPES.includes(type));
    assert.equal(whiskyTypeName({whiskyType: type}), name);
  });
}

test('New Make appears before Gin in category selectors', () => {
  const types = Object.keys(WHISKY_TYPE_LABELS);
  assert.equal(types.indexOf('new_make') + 1, types.indexOf('gin'));
});

test('category form labels are neutral while the existing whisky category IDs remain unchanged', () => {
  const de = JSON.parse(fs.readFileSync('public/locales/de.json', 'utf8'));
  const en = JSON.parse(fs.readFileSync('public/locales/en.json', 'utf8'));
  assert.equal(de['forms.bottling.whiskyCategory'], 'Kategorie');
  assert.equal(en['forms.bottling.whiskyCategory'], 'Category');
  assert.equal(WHISKY_TYPE_LABELS.single_malt, 'Single Malt Scotch Whisky');
  assert.equal(WHISKY_TYPE_LABELS.blended_scotch, 'Blended Scotch Whisky');
});
