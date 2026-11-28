/**
 * Binds pointer interaction for two overlaid native range inputs. Keyboard and
 * assistive-technology interaction remain native. The common track chooses the
 * nearest thumb, including the direction of travel when both thumbs coincide.
 * @param {!Element} root Delegated event root.
 */
export function bindDualRanges(root) {
  /** @type {{id: number, track: HTMLElement, low: HTMLInputElement, high: HTMLInputElement, thumb: HTMLInputElement|null}|null} */
  let drag = null;

  /**
   * Moves the active thumb, using the same endpoints as the native thumb centers.
   * @param {!PointerEvent} event Current pointer event.
   */
  function move(event) {
    if (!drag || drag.id !== event.pointerId || !drag.track.isConnected) return;
    const {track, low, high} = drag;
    const rect = track.getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(track).getPropertyValue('--range-thumb-size')) / 2;
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left - radius) / Math.max(1, rect.width - radius * 2)));
    const minimum = Number(low.min);
    const maximum = Number(low.max);
    const step = Number(low.step);
    const value = Math.round(fraction * (maximum - minimum) / step) * step + minimum;
    const lower = Number(low.value);
    const upper = Number(high.value);
    if (!drag.thumb) {
      if (lower === upper && value === lower) return;
      drag.thumb = Math.abs(value - lower) < Math.abs(value - upper) || (lower === upper && value < lower) ? low : high;
      drag.thumb.focus({preventScroll: true});
    }
    const next = drag.thumb === low ? Math.min(value, upper) : Math.max(value, lower);
    if (Number(drag.thumb.value) === next) return;
    drag.thumb.value = String(next);
    drag.thumb.dispatchEvent(new Event('input', {bubbles: true}));
  }

  root.addEventListener('pointerdown', (/** @type {PointerEvent} */ event) => {
    const track = /** @type {HTMLElement|null} */ (/** @type {Element} */ (event.target).closest?.('[data-dual-range]'));
    if (!track || drag || event.button !== 0) return;
    const [low, high] = /** @type {NodeListOf<HTMLInputElement>} */ (track.querySelectorAll('input[type="range"]'));
    if (!low || !high || low.disabled || high.disabled) return;
    event.preventDefault();
    drag = {id: event.pointerId, track, low, high, thumb: null};
    track.setPointerCapture(event.pointerId);
    move(event);
  });
  root.addEventListener('pointermove', (/** @type {PointerEvent} */ event) => move(event));
  root.addEventListener('pointerup', (/** @type {PointerEvent} */ event) => {
    if (drag?.id !== event.pointerId) return;
    move(event);
    drag = null;
  });
  for (const type of ['pointercancel', 'lostpointercapture']) root.addEventListener(type, (/** @type {PointerEvent} */ event) => {
    if (drag?.id === event.pointerId) drag = null;
  });
}
