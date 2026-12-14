import {t, formatNumber} from '../i18n/index.js';
import {distillationYearsOf, hasBottlingDetail} from '../../../shared/bottling-properties.js';

/**
 * Compact, labelled facts for distinguishing similarly named bottlings on the
 * map.
 *
 * @param {!Object} bottling Bottling record being processed.
 * @return {string} Available age, strength and release dates joined with middle dots.
 */
export function mapBottlingFacts(bottling) {
  const facts = [];
  if (hasBottlingDetail(bottling.ageYears)) {
    facts.push(t('map.bottling.age', {count: Number(bottling.ageYears)}));
  }
  if (hasBottlingDetail(bottling.abv)) {
    const abv = formatNumber(Number(bottling.abv), {maximumFractionDigits: 3});
    facts.push(`${abv} % Vol.`);
  }
  const years = distillationYearsOf(bottling);
  if (years.length) facts.push(t('map.bottling.distillationYear', {years: years.join(', ')}));
  if (hasBottlingDetail(bottling.bottlingYear)) {
    facts.push(t('map.bottling.bottlingYear', {year: bottling.bottlingYear}));
  } else if (hasBottlingDetail(bottling.releaseYear)) {
    facts.push(t('map.bottling.releaseYear', {year: bottling.releaseYear}));
  }
  return facts.join(' · ');
}
