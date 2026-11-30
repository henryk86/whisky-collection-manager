import {t} from '../../i18n/index.js';
import {query as select} from '../../ui/dom.js';
import {request} from '../../api.js';
import {resetResourceState} from '../../resources/definitions.js';
/**
 * A scan navigates or fills the inventory field. It never opens an editor.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {Function} Function that resolves a scanned inventory code or fills the assignment field.
 */
export function createCodeResolver({state, navigate, toast, closeModal,
  renderModal, query = select, getJson = request, invalidateResources = null}) {
  let resolutionSequence = 0;
  /**
   * Resolves an inventory code against the current server inventory.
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
    const session = state.auth;
    let match;
    try {
      const result = await getJson(`/api/bottles/lookup?number=${encodeURIComponent(value)}`);
      if (!result || (result.match !== null && (typeof result.match?.bottleId !== 'string' || typeof result.match?.bottlingId !== 'string'))) throw new Error('Invalid lookup response');
      match = result.match;
    }
    catch {
      if (sequence === resolutionSequence && state.modal === activeModal && state.auth === session) {
        toast(t('scanner.validation.collectionRefreshFailed'), true);
      }
      return;
    }
    // Ignore a response from a superseded or dismissed scanner dialog.
    if (sequence !== resolutionSequence || state.modal !== activeModal || state.auth !== session) return;
    if (match) {
      if (assign) {
        toast(t("scanner.validation.inventoryNumberAlreadyAssigned"), true);
        return;
      }
      // The server lookup may refer to inventory changed on another device.
      if (invalidateResources) invalidateResources();
      else resetResourceState(state);
      navigate('detail', match.bottlingId, {highlightBottleId: match.bottleId, });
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
