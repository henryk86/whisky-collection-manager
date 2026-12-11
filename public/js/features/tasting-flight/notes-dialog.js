import {closeIcon, downloadIcon} from '../../ui/action-icons.js';
import {t} from '../../i18n/index.js';
import {loadTemplates} from '../../ui/templates.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {actionButton} from '../../ui/buttons.js';
import {modalFooter} from '../../ui/modal-layout.js';
import {NOTES_DENSITIES, notePageGroups} from './notes-options.js';

const renderTemplate = await loadTemplates('dialogs/events.html');

/**
 * Renders the export-only options using standard WCM controls and modal footer.
 * @param {string} flightId Saved flight identity.
 * @param {number} count Current number of samples.
 * @return {import('../../ui/render-plan.js').RenderPlan} Dialog contents.
 */
export function flightSheetDialog(flightId, count) {
  return renderTemplate('flightSheetOptions', {
    densities: composeMarkup(NOTES_DENSITIES.map(density => renderTemplate('flightSheetDensity', {
      value: density,
      checked: density === 2 ? {checked: true} : {},
      label: `${t('tastingFlights.sheetCount', {count: density})} – ${t(`tastingFlights.sheetDensity${density}`)}`,
    }))),
    summary: t('tastingFlights.sheetPageSummary', {count: 1 + notePageGroups(count, 2).length}),
    breakdown: t('tastingFlights.sheetBreakdown', {count: notePageGroups(count, 2).length}),
    footer: modalFooter(composeMarkup(
      actionButton({icon: closeIcon, label: t('common.actions.cancel'), action: 'close-modal'}),
      actionButton({icon: downloadIcon, label: t('tastingFlights.sheetExport'), action: 'tasting-flight-sheet-export', variant: 'primary', data: {'flight-id': flightId}})
    )),
  });
}

/**
 * Reads and validates the export-only controls, never persisting a preference.
 * @param {Element} root Active dialog controls.
 * @return {number} Zero for no notes, otherwise one supported page density.
 */
export function selectedNotesDensity(root) {
  const enabled = /** @type {HTMLInputElement} */ (root.querySelector('[name="flight-sheet-notes"]'));
  if (!enabled?.checked) return 0;
  const choice = /** @type {HTMLInputElement} */ (root.querySelector('[name="flight-sheet-density"]:checked'));
  const density = Number(choice?.value);
  if (!NOTES_DENSITIES.includes(density)) throw new RangeError('Invalid tasting notes density');
  return density;
}

/**
 * Reads the export-only QR checkbox, without persisting a preference.
 * @param {Element} root Active dialog controls.
 * @return {boolean} Whether the flight and sample QR codes are included.
 */
export function selectedQrEnabled(root) {
  return Boolean(/** @type {HTMLInputElement} */ (root.querySelector('[name="flight-sheet-qr"]'))?.checked);
}

/**
 * Updates visibility and the page-count preview when the options change.
 * The listener lives only on the dialog subtree, which is removed on close.
 * @param {Element|null} root Mounted options container.
 * @param {number} count Current number of samples.
 */
export function bindFlightSheetOptions(root, count) {
  if (!root) return;
  /** Updates the localized page count without remounting any focused control. */
  function update() {
    const density = selectedNotesDensity(root);
    const group = /** @type {HTMLFieldSetElement} */ (root.querySelector('[data-flight-sheet-densities]'));
    group.hidden = density === 0;
    group.disabled = density === 0;
    const pages = notePageGroups(count, density).length;
    root.querySelector('[data-flight-sheet-summary]').textContent = t('tastingFlights.sheetPageSummary', {count: 1 + pages});
    root.querySelector('[data-flight-sheet-breakdown]').textContent = pages ? t('tastingFlights.sheetBreakdown', {count: pages}) : t('tastingFlights.sheetOnlyGlass');
  }
  root.addEventListener('change', update);
  update();
}
