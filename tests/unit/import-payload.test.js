import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeImportPayload} from '../../public/js/features/import/payload.js';
import {findReferencedBottling} from '../../public/js/domain/bottling-references.js';

const raw = {version: 2, source: 'external', fields: {name: 'Example'}};
const url = 'https://www.whiskybase.com/whiskies/whisky/15/example';

test('provider-neutral payload needs only a name and retains allowlisted fields', () => {
  const normalized = normalizeImportPayload({...raw, fields: {...raw.fields, abv: 46, injected: '<script>'}});
  assert.deepEqual(normalized.fields, {name: 'Example', abv: 46});
  assert.equal(normalized.referenceId, null);
  assert.equal(normalized.imageToken, null);
  assert.equal(normalizeImportPayload({...raw, referenceId: 'CAT-17'}).referenceId, 'CAT-17');
});

test('optional Whiskybase URL and ID survive independently or together', () => {
  for (const metadata of [{whiskybaseUrl: url}, {whiskybaseId: '15'}, {whiskybaseUrl: url, whiskybaseId: '15'}]) {
    assert.deepEqual(normalizeImportPayload({...raw, fields: {...raw.fields, ...metadata}}).fields, {...raw.fields, ...metadata});
  }
  assert.deepEqual(normalizeImportPayload({...raw, fields: {...raw.fields, whiskybaseUrl: null, whiskybaseId: ''}}).fields, raw.fields);
});

test('invalid optional references are rejected without fetching external resources', () => {
  for (const metadata of [
    {whiskybaseUrl: 'https://evil.invalid/'}, {whiskybaseUrl: 'http://www.whiskybase.com/whiskies/whisky/15'},
    {whiskybaseUrl: 'https://u@whiskybase.com/whiskies/whisky/15'}, {whiskybaseUrl: {}},
    {whiskybaseUrl: url, whiskybaseId: '16'}, {whiskybaseId: 'not-an-id'}, {whiskybaseId: []},
  ]) assert.throws(() => normalizeImportPayload({...raw, fields: {...raw.fields, ...metadata}}));
});

test('only a unique optional catalogue reference selects an existing bottling', () => {
  const existing = {id: 'local-1', name: 'Example', whiskybaseId: '15'};
  assert.equal(findReferencedBottling([existing], {whiskybaseUrl: url}), existing);
  assert.equal(findReferencedBottling([existing], raw.fields), undefined);
  assert.equal(findReferencedBottling([existing, {id: 'local-2', whiskybaseUrl: url}], {whiskybaseId: '15'}), undefined);
  assert.equal(findReferencedBottling([{...existing, whiskybaseId: '16', whiskybaseUrl: url}], {whiskybaseUrl: url}), undefined);
});

test('generic payload rejects missing names, unsafe tokens and malformed schemas', () => {
  assert.throws(() => normalizeImportPayload({...raw, imageToken: '../../../bad'}), /Bild-Token/);
  assert.throws(() => normalizeImportPayload({...raw, fields: {name: '  '}}), /Whiskyname/);
  assert.throws(() => normalizeImportPayload({...raw, fields: []}), /Importdaten/);
  assert.throws(() => normalizeImportPayload({...raw, referenceId: ''}), /Importdaten/);
  assert.throws(() => normalizeImportPayload({...raw, version: 1}), /Importdaten/);
});
