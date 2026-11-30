import test from 'node:test';
import assert from 'node:assert/strict';
import {splitDistilleryNames, matchImportedDistilleries} from '../../public/js/features/import/distillery-matching.js';
import {normalizeImportPayload} from '../../public/js/features/import/payload.js';

const distilleries = [
  {id: 'd-caol', name: 'Caol Ila'}, {id: 'd-bow', name: 'Bowmore'},
  {id: 'd-ard', name: 'Ardbeg'}, {id: 'd-port', name: 'Port Ellen'},
];

test(
  'External import: a comma-separated distillery field creates four individual contributors',
  () => {
    assert.deepEqual(
      splitDistilleryNames(' Caol Ila, Bowmore, Ardbeg, Port Ellen '),
      ['Caol Ila', 'Bowmore', 'Ardbeg', 'Port Ellen']
    );
    assert.deepEqual(
      matchImportedDistilleries(' Caol Ila, Bowmore, Ardbeg, Port Ellen ', distilleries),
      [
        {name: 'Caol Ila', id: 'd-caol'}, {name: 'Bowmore', id: 'd-bow'},
        {name: 'Ardbeg', id: 'd-ard'}, {name: 'Port Ellen', id: 'd-port'},
      ]
    );
  }
);

test(
  'External import: one distillery still imports normally; names are normalized and duplicates removed',
  () => {
    assert.deepEqual(
      splitDistilleryNames('  caol   ila,  BOWMORE ; Caol Ila\nPort Ellen,  '),
      ['caol ila', 'BOWMORE', 'Port Ellen']
    );
    assert.deepEqual(
      matchImportedDistilleries('  caol   ila,  BOWMORE ; Caol Ila\nPort Ellen,  ', distilleries),
      [
        {name: 'caol ila', id: 'd-caol'}, {name: 'BOWMORE', id: 'd-bow'},
        {name: 'Port Ellen', id: 'd-port'},
      ]
    );
    assert.deepEqual(matchImportedDistilleries('Ardbeg', distilleries), [{name: 'Ardbeg', id: 'd-ard'}]);
  }
);

test(
  'External import: commas inside a historical distillery name do not split the name',
  () => {
    assert.deepEqual(
      splitDistilleryNames("John O'Groats (original, 1826), Bowmore"),
      ["John O'Groats (original, 1826)", 'Bowmore']
    );
  }
);

test(
  'External import: longer contributor lists are not truncated midway through a name',
  () => {
    const names = Array.from({length: 14}, (_, n) => `Brennerei ${n + 1} mit extra langen Namen`);
    const raw = names.join(', ');
    assert.ok(raw.length > 150);
    const payload = normalizeImportPayload({
      version: 2, source: 'external', distilleryName: raw,
      fields: {
        whiskybaseId: '9999', name: 'Test Blend',
        whiskybaseUrl: 'https://www.whiskybase.com/whiskies/whisky/9999/test',
      },
    });
    assert.deepEqual(splitDistilleryNames(payload.distilleryName), names);
  }
);

test('new fragment schema rejects old and unmarked payload versions', () => {
  const fields = {
    whiskybaseId: '9999', name: 'Test',
    whiskybaseUrl: 'https://www.whiskybase.com/whiskies/whisky/9999/test',
  };
  assert.throws(() => normalizeImportPayload({version: 1, fields}));
  assert.throws(() => normalizeImportPayload({version: 2, fields}));
  assert.equal(normalizeImportPayload({version: 2, source: 'external', fields}).version, 2);
});
