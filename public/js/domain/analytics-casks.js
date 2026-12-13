import {CASK_GROUPS, CASK_DIMENSIONS, CASK_PHASES, classifyCask, caskPhaseMatches} from './cask-classification.js';

/**
 * @typedef {{name: string, count: number}} CaskCount
 */

/**
 * @typedef {{name: string, count: number, dimensions: Record<string, CaskCount[]>}} CaskGroupCount
 */

/**
 * Counts unique bottlings per cask group and per dimension value. An absent
 * dimension contributes to unspecified only if no matching entry in that group
 * supplies a value. Unrecognized descriptions count as unknown only in any.
 * Phase membership follows the shared flight matcher, but counts are unweighted.
 * @param {!Array<{caskType?: string}>} bottlings Already filtered, unique release records.
 * @param {string=} phase Requested cask phase.
 * @return {!Array<CaskGroupCount>} Nonempty group totals in descending frequency.
 */
export function aggregateCasks(bottlings, phase = 'any') {
  const selected = CASK_PHASES.includes(phase) ? phase : 'any';
  /** @type {Map<string, CaskGroupCount>} */
  const totals = new Map();
  for (const bottling of bottlings) {
    const classified = classifyCask(bottling.caskType);
    const entries = classified.profiles.filter(entry => caskPhaseMatches(entry.phase, selected));
    const groups = new Set(entries.map(entry => entry.group));
    if (!classified.profiles.length && selected === 'any') groups.add('unknown');
    for (const group of groups) {
      let total = totals.get(group);
      if (!total) {
        total = {name: group, count: 0, dimensions: {}};
        totals.set(group, total);
      }
      total.count++;
      const matching = entries.filter(entry => entry.group === group);
      for (const dimension of Object.keys(CASK_DIMENSIONS[group])) {
        const values = new Set(matching.flatMap(entry => entry.features[dimension] || []));
        if (!values.size) values.add('unspecified');
        const counts = total.dimensions[dimension] ||= [];
        for (const value of values) {
          const existing = counts.find(row => row.name === value);
          if (existing) existing.count++;
          else counts.push({name: value, count: 1});
        }
      }
    }
  }
  for (const total of totals.values()) {
    for (const counts of Object.values(total.dimensions)) {
      counts.sort((a, b) => Number(a.name === 'unspecified') - Number(b.name === 'unspecified') || b.count - a.count || a.name.localeCompare(b.name));
    }
  }
  return [...totals.values()].sort((a, b) => b.count - a.count || CASK_GROUPS.indexOf(a.name) - CASK_GROUPS.indexOf(b.name));
}
