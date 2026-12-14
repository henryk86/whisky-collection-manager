import {BOTTLE_STATUS, VOLUME_TYPE} from '../../../shared/bottle-status.js';

/**
 * Mutually exclusive inventory labels for the collection overview. Closed is
 * the implicit/default state for standard and sample bottles. Open bottles are
 * called out explicitly; empty bottles are not displayed. Each physical bottle
 * contributes to exactly one group.
 *
 * @param {!Array<*>} bottles Physical bottle records to include.
 * @return {!Array<!Object>} Mutually exclusive groups of nonempty physical bottles with inventory counts.
 */
export function inventoryCountGroups(bottles) {
  const categories = [
    {type: VOLUME_TYPE.STANDARD, status: BOTTLE_STATUS.CLOSED, labelKey: 'home.badges.standardClosed'},
    {type: VOLUME_TYPE.STANDARD, status: BOTTLE_STATUS.OPEN, labelKey: 'home.badges.standardOpen'},
    {type: VOLUME_TYPE.SAMPLE, status: BOTTLE_STATUS.CLOSED, labelKey: 'home.badges.sampleClosed'},
    {type: VOLUME_TYPE.SAMPLE, status: BOTTLE_STATUS.OPEN, labelKey: 'home.badges.sampleOpen'},
  ];
  return categories.flatMap(group => {
    const count = bottles.filter(bottle =>
      (bottle.volumeType === VOLUME_TYPE.SAMPLE ? VOLUME_TYPE.SAMPLE : VOLUME_TYPE.STANDARD) === group.type &&
      (bottle.status || BOTTLE_STATUS.CLOSED) === group.status
    ).length;
    return count ? [{
      type: group.type, status: group.status, count,
      labelKey: group.labelKey,
    }] : [];
  });
}
