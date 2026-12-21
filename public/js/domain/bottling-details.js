import {bottlingDistilleryIds} from '../../../shared/collection-selectors.js';
import {distillationPeriodText, hasBottlingDetail} from '../../../shared/bottling-properties.js';
import {categoryLabels} from './labels.js';
import {bottlingOrigins} from './distillery-origin.js';
import {countryTranslationKey} from './countries.js';
import {t} from '../i18n/index.js';
import {formatDate} from '../ui/format.js';

/**
 * Formats a full calendar date for display, preferring it over a year-only value.
 *
 * @param {*} date Full date, if recorded.
 * @param {*} year Year to display when the date is absent.
 * @return {*} Reformatted date or the original fallback year.
 */
function humanDate(date, year) {
  if (hasBottlingDetail(date)) {
    const parts = date.split('-');
    return parts.length === 3 ? formatDate(date) : date;
  }
  return year;
}

/**
 * Construct labels independently of the HTML view so empty values are never
 * rendered. compositionComplete=false is the default for unknown recipes, not
 * a confirmed "no". Keep numeric 0 as a supplied value; do not confuse it with
 * an empty field.
 *
 * @param {!Object} bottling Bottling record being processed.
 * @param {*} distilleryNames Lookup of distillery display names by identifier.
 * @param {!Array<*>=} distilleries Distillery catalog used to resolve origin information.
 * @param {?Object=} settings Current category definitions.
 * @return {!Array<!Array<*>>} Nonempty label-value pairs for the bottling details.
 */
export function bottlingDetails(bottling, distilleryNames, distilleries = [], settings = null) {
  const ids = bottlingDistilleryIds(bottling);

  const origin = bottlingOrigins(bottling, distilleries);
  const fields = [
    ['forms.bottling.whiskyCategory', categoryLabels(settings)[bottling.whiskyType]],
    ['forms.bottling.brandOrProductLine', bottling.brand],
    ['forms.bottling.participatingDistilleries', ids.length ? distilleryNames(bottling) : null],
    [
      'detail.facts.labelCompositionComplete',
      bottling.compositionComplete === true ? 'common.choices.yes' : null,
    ],
    ['forms.bottling.ageYears', bottling.ageYears, 'detail.facts.yearSuffix'],
    ['forms.bottling.abv', bottling.abv, '% Vol.'],
    ['forms.bottling.releaseYear', bottling.releaseYear],
    ['forms.bottling.nominalVolume', bottling.volumeMl, 'ml'],
    ['forms.bottling.bottler', bottling.bottler],
    ['forms.bottling.label', bottling.label],
    ['forms.bottling.bottledFor', bottling.bottledFor],
    ['forms.bottling.market', bottling.market],
    ['detail.facts.labelRegion', origin.regions.join(', ')],
    ['detail.facts.labelCountry', origin.countries.map(id => {
      const key = countryTranslationKey(id);
      return key ? t(key) : id;
    }).join(', ')],
    ['forms.bottling.caskType', bottling.caskType],
    [
      'forms.bottling.distillationDates',
      distillationPeriodText(bottling, formatDate),
    ],
    ['forms.bottling.bottlingDate', humanDate(bottling.bottlingDate, bottling.bottlingYear)],
    ['forms.bottling.caskNumber', bottling.caskNumber],
    ['detail.facts.labelLimitedEdition', bottling.limitedEditionCount],
    ['forms.bottling.whiskybaseId', bottling.whiskybaseId],
  ];

  return fields.filter(([, value]) => hasBottlingDetail(value));
}
