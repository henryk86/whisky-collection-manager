import {t} from '../../i18n/index.js';
import {query as select} from '../../ui/dom.js';
import {lookupInventoryNumber} from '../../domain/selectors.js';
import {requestCachedJson} from '../../api.js';
import {synchronizeWarehouseProjection} from '../../../../shared/warehouse-bottle-projection.js';
/**
 * A scan navigates or fills the inventory field. It never opens an editor.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {Function} Function that resolves a scanned inventory code or fills the assignment field.
 */
export function createCodeResolver({state, navigate, toast, closeModal,
  renderModal, query = select, getJson = requestCachedJson}) {
  let resolutionSequence = 0;
  /**
   * Revalidates the collection with the server before resolving an inventory code.
   *
   * @param {string} value Decoded or manually entered inventory number.
   * @param {boolean=} assign Whether to fill the bottle form instead of navigating.
   * @return {Promise<void>} Completion after the current lookup or a reported refresh failure.
   */
  async function resolveCode(value, assign = false) {
    value = value.trim();
    if (!value) {
      toast(t("scanner.validation.codeRequired"), true);
      return;
    }
    const sequence = ++resolutionSequence;
    const activeModal = state.modal;
    let collection;
    try {
      // A fresh HTTP revalidation is required even if the code is already
      // known locally: another device may have added, removed or reassigned it.
      collection = await getJson('/api/collection');
      if (!Array.isArray(collection?.bottlings)) throw new Error('Invalid collection response');
    }
    catch {
      if (sequence === resolutionSequence && state.modal === activeModal) {
        toast(t('scanner.validation.collectionRefreshFailed'), true);
      }
      return;
    }
    // Ignore a response from a superseded or dismissed scanner dialog.
    if (sequence !== resolutionSequence || state.modal !== activeModal) return;
    state.collection = collection;
    state.warehouse = synchronizeWarehouseProjection(state.warehouse, collection);
    const match = lookupInventoryNumber(collection, value);
    const found = match?.bottle;
    if (found) {
      if (assign) {
        toast(t("scanner.validation.inventoryNumberAlreadyAssigned"), true);
        return;
      }
      navigate('detail', match.bottling.id, {highlightBottleId: found.id, });
      return;
    }
    if (assign && state.scanReturn) {
      const previous = state.scanReturn;
      closeModal();
      state.modal = previous.modal;
      renderModal();
      const form = query('#bottle-form');
      if (form) {
        for (const [k, v] of Object.entries(previous.values || {})) {
          if (form.elements[k] && typeof v === 'string') {
            form.elements[k].value = v;
          }
        }
        form.elements.inventoryNumber.value = value;
      }
      state.scanReturn = null;
      return;
    }
    closeModal();
    const msg = t("scanner.validation.unassignedCode", {code: value});
    toast(msg, true);
  }
  return resolveCode;
}
