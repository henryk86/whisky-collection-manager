const collectionPickerSelector = '[data-collection-picker], .collection-saved-menu';

/**
 * Closes every open collection disclosure except the one containing the
 * current interaction. The DOM is the authoritative disclosure state.
 * @param {Element} root Stable application root.
 * @param {EventTarget|null} target Interaction target or newly opened picker.
 */
function closeOtherCollectionPickers(root, target) {
  for (const picker of root.querySelectorAll(collectionPickerSelector)) {
    if (picker instanceof HTMLDetailsElement && picker.open && !(target instanceof Node && picker.contains(target))) picker.open = false;
  }
}

/**
 * Fits the shared collection checkbox menu into the visible viewport. Keep
 * the natural menu height when it fits, otherwise use the larger side and
 * let its own scroll container expose every option.
 * @param {Element} picker Open column or filter disclosure.
 */
export function positionCollectionPicker(picker) {
  const trigger = picker.querySelector('summary');
  const menu = /** @type {HTMLElement|null} */ (picker.querySelector('[data-collection-picker-menu]'));
  if (!trigger || !menu || !picker.hasAttribute('open') || !trigger.getClientRects().length) return;
  const rect = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop || 0;
  const bottom = top + (viewport?.height || window.innerHeight);
  const gap = 13; // 5px anchor gap and 8px viewport margin.
  const above = Math.max(0, rect.top - top - gap);
  const below = Math.max(0, bottom - rect.bottom - gap);
  const height = menu.scrollHeight + menu.offsetHeight - menu.clientHeight;
  const openAbove = height > below && above > below;
  picker.toggleAttribute('data-picker-above', openAbove);
  menu.style.setProperty('--collection-picker-max-height', `${Math.floor(openAbove ? above : below)}px`);
}

/**
 * Repositions open disclosures after responsive changes or a view refresh.
 * @param {Document|Element} root Collection container.
 */
export function positionCollectionPickers(root) {
  for (const picker of root.querySelectorAll('[data-collection-picker][open]')) positionCollectionPicker(picker);
}

/**
 * Binds the common disclosure lifecycle and viewport positioning. Outside
 * interactions close the menu before a delegated action can refresh the view.
 * Interactions within its options leave it open.
 * @param {Element} root Stable application root.
 */
export function bindCollectionPickers(root) {
  const document = root.ownerDocument;
  document.addEventListener('pointerdown', event => closeOtherCollectionPickers(root, event.target), true);
  document.addEventListener('click', event => closeOtherCollectionPickers(root, event.target), true);
  document.addEventListener('focusin', event => closeOtherCollectionPickers(root, event.target), true);
  root.addEventListener('toggle', event => {
    const picker = event.target;
    if (!(picker instanceof HTMLDetailsElement) || !picker.open || !picker.matches(collectionPickerSelector)) return;
    closeOtherCollectionPickers(root, picker);
    if (picker.matches('[data-collection-picker]')) positionCollectionPicker(picker);
  }, true);
  let frame = 0;
  /** Schedules one measurement per frame, even during scrolling. */
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      positionCollectionPickers(root);
    });
  };
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, {passive: true});
  window.visualViewport?.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('scroll', schedule);
}
