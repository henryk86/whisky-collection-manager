import {distillationYearsOf} from '../../../../shared/bottling-properties.js';
import {flightEntries, PLAN_LIMIT} from '../../../../shared/tasting-flights.js';
import {currentLanguage, t} from '../../i18n/index.js';
import {bottlingDistilleryIds} from '../../domain/distillery-origin.js';

/** @typedef {import('../../../../shared/types.js').Collection} Collection */
/** @typedef {import('../../../../shared/types.js').TastingFlight} TastingFlight */
/** @typedef {{name: string, distilleryIds?: string[], distilleryId?: string|null, distillery?: string, subtitle?: string|null, caskType?: string|null, ageYears?: number|null, abv?: number|null, distillationYear?: number|null, distillationYears?: number[], distillationDates?: string[], bottlingYear?: number|null, distillationDate?: string|null, bottlingDate?: string|null}} PrintSubject */
/** @typedef {{title: string, distillery: string, circleTitle: string, subtitle: string, cask: string, facts: string, years: string}} FlightSample */
/** @typedef {{title: string, date: string, samples: FlightSample[], count: string, brand: string}} FlightSheet */

/**
 * Resolves the release subjects in the persisted serving order. A planned flight
 * keeps its planned sequence during and after tasting; legacy recorded flights
 * use their ordered tasting references. Missing releases must never shift slots.
 * @param {Collection} collection Current inventory and recorded tasting subjects.
 * @param {TastingFlight} flight Persisted flight metadata and ordered references.
 * @return {PrintSubject[]|null} One to six complete subject references, or null if not printable.
 */
export function flightSheetSubjects(collection, flight) {
  const planned = flight.planItems || [];
  if (planned.length) {
    const subjects = planned.map(item => collection.bottlings.find(b => b.id === item.bottlingId));
    return subjects.length <= PLAN_LIMIT && subjects.every(b => b?.name?.trim()) ? subjects : null;
  }
  const refs = flightEntries(collection, flight);
  return refs.length && refs.length <= PLAN_LIMIT && refs.length === flight.tastingIds.length && refs.every(ref => ref.bottling?.name?.trim()) ? refs.map(ref => ref.bottling) : null;
}

/**
 * Uses the recorded calendar year, falling back only to a full date of the same kind.
 * A release year is not a bottling year; age is never inferred from year differences.
 * @param {number|null|undefined} year Explicit year.
 * @param {string|null|undefined} date Full ISO calendar date.
 * @return {number|null} Available calendar year.
 */
function recordedYear(year, date) {
  if (Number.isInteger(year) && year > 0) return year;
  return /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? Number(date.slice(0, 4)) : null;
}

/**
 * Resolves a single named distillery without mistaking multiple contributors
 * or an unresolved free-text external subject for an identified distillery.
 * @param {PrintSubject} subject Release or external tasting subject.
 * @param {Collection['distilleries']} distilleries Current distillery catalog.
 * @return {string} Known single distillery name, or empty text.
 */
function singleDistillery(subject, distilleries) {
  const ids = bottlingDistilleryIds(subject);
  if (Array.isArray(subject.distilleryIds) || subject.distilleryId) {
    return ids.length === 1 ? distilleries.find(d => d.id === ids[0])?.name.trim() || '' : '';
  }
  const name = subject.distillery?.trim();
  if (!name) return '';
  const matches = distilleries.filter(d => d.name.trim().toLowerCase() === name.toLowerCase());
  return matches.length === 1 ? matches[0].name.trim() : '';
}

/**
 * Creates the glass identity and optional metadata from the actual release data.
 * @param {PrintSubject} subject Release data, including partial external subjects.
 * @param {(key: string, params?: Record<string, *>) => string} translate Locale lookup.
 * @param {string} language Locale for number formatting.
 * @param {Collection['distilleries']=} distilleries Catalog for resolving single distillery names.
 * @return {FlightSample} Plain text for a single printed glass position.
 */
export function flightSheetSample(subject, translate, language, distilleries = []) {
  const format = new Intl.NumberFormat(language, {maximumFractionDigits: 3, useGrouping: false});
  const age = Number.isFinite(subject.ageYears) && subject.ageYears >= 0 ? translate('tastingFlights.sheetAge', {count: subject.ageYears}) : '';
  const abv = Number.isFinite(subject.abv) && subject.abv >= 0 ? translate('tastingFlights.sheetAbv', {value: format.format(subject.abv)}) : '';
  const distillation = distillationYearsOf(subject).join('/');
  const bottling = recordedYear(subject.bottlingYear, subject.bottlingDate);
  const years = distillation && bottling ? translate('tastingFlights.sheetBothYears', {distillation, bottling}) :
    distillation ? translate('tastingFlights.sheetDistilled', {year: distillation}) : bottling ? translate('tastingFlights.sheetBottled', {year: bottling}) : '';
  const title = subject.name.trim();
  const distillery = singleDistillery(subject, distilleries);
  const prefix = `${distillery} `;
  const circleTitle = distillery && title.toLowerCase().startsWith(prefix.toLowerCase()) ? title.slice(prefix.length).trim() || title : title;
  return {
    title, distillery: distillery.toUpperCase(), circleTitle, subtitle: subject.subtitle?.trim() || '', cask: subject.caskType?.trim() || '',
    facts: [age, abv].filter(Boolean).join(' - '), years,
  };
}

/**
 * Builds a localized immutable-by-value snapshot for a printable flight.
 * @param {Collection} collection Current inventory and tasting references.
 * @param {TastingFlight} flight Selected persisted flight.
 * @return {FlightSheet|null} Print data, or null for unsupported membership.
 */
export function flightSheetModel(collection, flight) {
  const subjects = flightSheetSubjects(collection, flight);
  if (!subjects) return null;
  const language = currentLanguage();
  return {
    title: flight.name,
    date: new Intl.DateTimeFormat(language, {day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'}).format(new Date(`${flight.date}T00:00:00Z`)),
    samples: subjects.map(subject => flightSheetSample(subject, t, language, collection.distilleries || [])),
    count: t('tastingFlights.sheetCount', {count: subjects.length}),
    brand: t('ui.branding.whiskyCollectionManager'),
  };
}
