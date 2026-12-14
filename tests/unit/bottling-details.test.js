import test from 'node:test';
import assert from 'node:assert/strict';
import {t} from '../../public/js/i18n/index.js';
import {bottlingDetails} from '../../public/js/domain/bottling-details.js';
import {hasBottlingDetail} from '../../shared/bottling-properties.js';

/**
 * Supplies the fixed distillery label used by this fixture.
 * @return {string} Fixture label 'Bowmore, Port Ellen'.
 */
const distilleryNames = () => 'Bowmore, Port Ellen';

/**
 * Transforms the entries used by by label.
 *
 * @param {*} fields Value used by this operation.
 * @return {!Object} Entries transformed for the consuming code.
 */
const byLabel = fields =>
  Object.fromEntries(fields.map(([label, value, suffix = '']) => [label, `${label === 'detail.facts.labelCompositionComplete' ? t(value) : value}${suffix ? ` ${suffix === 'detail.facts.yearSuffix' ? t(suffix) : suffix}` : ''}`]));

test(
  'details exclude absent labels, placeholder values, and unknown composition',
  () => {
    const details = bottlingDetails({
      name: 'Big Peat', whiskyType: null, brand: '', ageYears: null,
      abv: undefined, distilleryIds: [], compositionComplete: false,
      caskType: ' ', region: '–', bottlingDate: null, bottlingYear: null,
      description: null,
    }, distilleryNames);
    assert.deepEqual(details, []);
  }
);

test(
  'details include only supplied fields with units and the exact dates',
  () => {
    const fields = bottlingDetails({
      whiskyType: 'blended_malt',
      brand: 'Big Peat',
      distilleryIds: ['bowmore', 'port-ellen'],
      compositionComplete: true,
      ageYears: 5,
      abv: 60.2,
      volumeMl: 700,
      distillationDate: '2008-03-20',
      distillationYear: 2008,
      bottlingDate: '2013-06-20',
      bottlingYear: 2013,
      caskNumber: '126/2008',
      limitedEditionCount: 276,
    }, distilleryNames);
    const rows = byLabel(fields);
    assert.equal(rows['forms.bottling.whiskyCategory'], 'Blended Malt Scotch Whisky');
    assert.equal(rows['forms.bottling.participatingDistilleries'], 'Bowmore, Port Ellen');
    assert.equal(rows['detail.facts.labelCompositionComplete'], 'Ja');
    assert.equal(rows['forms.bottling.distillationDates'], '20.03.2008');
    assert.equal(rows['forms.bottling.bottlingDate'], '20.06.2013');
    assert.equal(rows['forms.bottling.abv'], '60.2 % Vol.');
    assert.equal(rows['forms.bottling.ageYears'], '5 Jahre');
    assert.equal(rows['forms.bottling.caskNumber'], '126/2008');
    assert.equal(rows['detail.facts.labelLimitedEdition'], '276');
    assert.ok(!Object.hasOwn(rows, 'forms.bottling.caskType'));
  }
);

test(
  'year-only dates and entered numeric zero are treated as provided values',
  () => {
    const fields = byLabel(bottlingDetails({
      distilleryIds: [], ageYears: 0, distillationYear: 2005,
      bottlingDate: '', bottlingYear: 2010,
    }, distilleryNames));
    assert.equal(fields['forms.bottling.ageYears'], '0 Jahre');
    assert.equal(fields['forms.bottling.distillationDates'], '2005');
    assert.equal(fields['forms.bottling.bottlingDate'], '2010');
  }
);

test('shared detail presence predicate preserves numeric zero and ignores placeholders', () => {
  for (const value of [0, 46.3, '0', ' Talisker ']) assert.equal(hasBottlingDetail(value), true);
  for (const value of [null, undefined, NaN, Infinity, '', '  ', '-', '–', false, {}]) assert.equal(hasBottlingDetail(value), false);
});
