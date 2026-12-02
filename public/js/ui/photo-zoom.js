/** Display-only image magnification: never changes the stored picture. */
export const PHOTO_ZOOM_MIN = 1;
export const PHOTO_ZOOM_MAX = 6;
/**
 * Limits photo-viewer zoom to its configured bounds.
 *
 * @param {*} zoom Map scale used for projection.
 * @return {number} Zoom factor clamped to the viewer's configured range.
 */
export const clampPhotoZoom = zoom => Math.max(PHOTO_ZOOM_MIN, Math.min(PHOTO_ZOOM_MAX, zoom));

/**
 * Keeps the zoomed photo within its allowable pan area.
 *
 * @param {*} view Current zoom scale and pan offsets in CSS pixels.
 * @param {*} stage Viewport width and height in CSS pixels.
 * @param {*} image Unscaled image width and height in CSS pixels.
 * @return {*} Zoom and pan state with both offsets constrained to the visible image bounds.
 */
export function constrainPhotoPan(view, stage, image) {
  const maxX = Math.max(0, (image.width * view.zoom - stage.width) / 2);
  const maxY = Math.max(0, (image.height * view.zoom - stage.height) / 2);
  return {
    ...view,
    x: Math.max(-maxX, Math.min(maxX, view.x)),
    y: Math.max(-maxY, Math.min(maxY, view.y)),
  };
}

/**
 * Changes photo zoom around a fixed interaction point.
 *
 * @param {*} view Current zoom scale and pan offsets in CSS pixels.
 * @param {*} requestedZoom New zoom level requested by the user.
 * @param {*} point Zoom anchor relative to the viewport in CSS pixels.
 * @param {*} stage Viewport width and height in CSS pixels.
 * @param {*} image Unscaled image width and height in CSS pixels.
 * @param {*=} targetPoint New position of the zoom anchor (for a moving pinch midpoint).
 * @return {*} Constrained zoom and pan state retaining the specified interaction point where possible.
 */
export function zoomPhotoAt(view, requestedZoom, point, stage, image, targetPoint = point) {
  const zoom = clampPhotoZoom(requestedZoom);
  const ratio = zoom / view.zoom;
  return constrainPhotoPan({
    zoom,
    x: targetPoint.x - stage.width / 2 - (point.x - stage.width / 2 - view.x) * ratio,
    y: targetPoint.y - stage.height / 2 - (point.y - stage.height / 2 - view.y) * ratio,
  }, stage, image);
}

/**
 * Creates a zoom and pan controller for an image displayed in a viewport.
 *
 * @return {!Object} Image mounting, navigation and zoom operations.
 */
export function createPhotoZoom() {
  /** @type {?HTMLElement} */
  let stage = null;
  /** @type {?HTMLImageElement} */
  let image = null;
  let view = {zoom: 1, x: 0, y: 0};
  /** @type {Map<number, {x: number, y: number, type: string}>} */
  const pointers = new Map();
  /** @type {?AbortController} */
  let listeners = null;
  /** @type {?ResizeObserver} */
  let resizeObserver = null;

  /**
   * Reads the viewport and unscaled image layout dimensions for pan constraints.
   * @return {!Object} Viewport and unscaled image dimensions in CSS pixels.
   */
  function dimensions() {
    return {
      stage: {width: stage?.clientWidth || 1, height: stage?.clientHeight || 1},
      image: {width: image?.offsetWidth || 1, height: image?.offsetHeight || 1},
    };
  }

  /**
   * Updates the DOM elements managed by render.
   */
  function render() {
    if (!stage?.isConnected || !image) return;
    const {stage: area, image: picture} = dimensions();
    view = constrainPhotoPan(view, area, picture);
    image.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    updateCursor();
    const controls = stage.closest('.photo-lightbox')?.querySelector('.photo-lightbox-zoom');
    if (!controls) return;
    const value = controls.querySelector('[data-photo-zoom-level]');
    if (value) value.textContent = `${Math.round(view.zoom * 100)} %`;
    const minus = /** @type {?HTMLButtonElement} */ (controls.querySelector('[data-act="photo-zoom-out"]'));
    const plus = /** @type {?HTMLButtonElement} */ (controls.querySelector('[data-act="photo-zoom-in"]'));
    const reset = /** @type {?HTMLButtonElement} */ (controls.querySelector('[data-act="photo-zoom-reset"]'));
    if (minus) minus.disabled = view.zoom <= PHOTO_ZOOM_MIN;
    if (plus) plus.disabled = view.zoom >= PHOTO_ZOOM_MAX;
    if (reset) reset.disabled = view.zoom <= PHOTO_ZOOM_MIN;
  }

  /**
   * Converts pointer client coordinates to coordinates relative to the photo viewport.
   *
   * @param {{clientX: number, clientY: number}} event Native or synthesized pointer coordinates.
   * @return {!Object} Pointer coordinates relative to the image viewport.
   */
  function pointOf(event) {
    const rect = stage.getBoundingClientRect();
    return {x: event.clientX - rect.left, y: event.clientY - rect.top};
  }

  /**
   * Changes the photo zoom while preserving the selected point and constraining pan.
   *
   * @param {*} next Next candidate state or entry.
   * @param {*=} point Optional anchor in viewport pixels; defaults to the viewport center.
   */
  function zoomTo(next, point) {
    if (!stage?.isConnected || !image) return;
    const {stage: area, image: picture} = dimensions();
    view = zoomPhotoAt(view, next, point || {x: area.width / 2, y: area.height / 2}, area, picture);
    render();
  }

  /**
   * Reflects the current tracked gesture rather than the browser's :active
   * state, which may remain active after capture is interrupted.
   */
  function updateCursor() {
    stage?.classList.toggle('is-zoomed', view.zoom > PHOTO_ZOOM_MIN);
    stage?.classList.toggle('is-panning', view.zoom > PHOTO_ZOOM_MIN && pointers.size > 0);
  }

  /**
   * Releases one tracked pointer, including a capture that is still active.
   * @param {number} id Pointer identifier from the native pointer event.
   */
  function releasePointer(id) {
    pointers.delete(id);
    if (stage?.hasPointerCapture(id)) stage.releasePointerCapture(id);
    updateCursor();
  }

  /** Releases every active pointer without modifying the current image view. */
  function clearPointers() {
    for (const id of [...pointers.keys()]) releasePointer(id);
  }

  /**
   * Resets zoom or multiplies the current zoom by the supplied factor.
   * @param {number} direction Zoom multiplier; zero resets the view and gesture.
   */
  function zoom(direction) {
    if (direction === 0) reset();
    else zoomTo(view.zoom * direction);
  }

  /** Resets zoom, pan and tracked pointer gestures to the initial view. */
  function reset() {
    clearPointers();
    view = {zoom: 1, x: 0, y: 0};
    render();
  }

  /** Releases the old modal's listeners, observer and any captured pointers. */
  function detach() {
    clearPointers();
    listeners?.abort();
    resizeObserver?.disconnect();
    listeners = null;
    resizeObserver = null;
    stage = null;
    image = null;
  }

  /**
   * Starts a primary-button drag or a touch gesture. Only two touch pointers
   * can participate in a pinch; mouse and touch input never form a pinch pair.
   * @param {!PointerEvent} event Native pointer-down event on the stage.
   */
  function startPointer(event) {
    if (event.button !== 0 || pointers.has(event.pointerId) || pointers.size >= 2) return;
    if (pointers.size && (event.pointerType !== 'touch' || [...pointers.values()][0].type !== 'touch')) return;
    // Capture does not cancel browser defaults. In particular a browser may
    // otherwise start a selection or native drag and cancel the pointer stream.
    event.preventDefault();
    try {
      stage.setPointerCapture(event.pointerId);
    } catch (error) {
      if (error?.name !== 'NotFoundError') throw error;
      return;
    }
    pointers.set(event.pointerId, {x: event.clientX, y: event.clientY, type: event.pointerType});
    updateCursor();
  }

  /**
   * Applies drag deltas in viewport pixels or a pinch around its moving midpoint.
   * @param {!PointerEvent} event Native pointer-move event, including captured moves.
   */
  function movePointer(event) {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    // Recover if the browser delivered a move after losing a mouse/pen release.
    if (event.pointerType !== 'touch' && !(event.buttons & 1)) {
      releasePointer(event.pointerId);
      return;
    }
    const before = [...pointers.values()];
    const current = {x: event.clientX, y: event.clientY, type: previous.type};
    pointers.set(event.pointerId, current);
    if (pointers.size === 2) {
      const [oldA, oldB] = before;
      const [a, b] = [...pointers.values()];
      const oldDistance = Math.max(1, Math.hypot(oldA.x - oldB.x, oldA.y - oldB.y));
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const origin = pointOf({clientX: (oldA.x + oldB.x) / 2, clientY: (oldA.y + oldB.y) / 2});
      const destination = pointOf({clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2});
      const {stage: area, image: picture} = dimensions();
      view = zoomPhotoAt(view, view.zoom * distance / oldDistance, origin, area, picture, destination);
      render();
    } else if (view.zoom > PHOTO_ZOOM_MIN) {
      view = {...view, x: view.x + current.x - previous.x, y: view.y + current.y - previous.y};
      render();
    }
  }

  /** Registers one scoped set of gesture listeners for the mounted lightbox. */
  function attach() {
    detach();
    stage = typeof document === 'undefined' ? null : /** @type {?HTMLElement} */ (document.querySelector('.photo-lightbox-stage'));
    image = /** @type {?HTMLImageElement} */ (stage?.querySelector('.photo-lightbox-image') || null);
    if (!stage || !image) return;
    reset();
    listeners = new AbortController();
    const {signal} = listeners;
    image.draggable = false;
    image.addEventListener('load', render, {signal});
    stage.addEventListener('dragstart', event => event.preventDefault(), {capture: true, signal});
    stage.addEventListener('wheel', (/** @type {WheelEvent} */ event) => {
      event.preventDefault();
      zoomTo(view.zoom * (event.deltaY < 0 ? 1.2 : 1 / 1.2), pointOf(event));
    }, {passive: false, signal});
    stage.addEventListener('dblclick', (/** @type {MouseEvent} */ event) => {
      event.preventDefault();
      zoomTo(view.zoom > 1 ? 1 : 2, pointOf(event));
    }, {signal});
    stage.addEventListener('pointerdown', startPointer, {signal});
    stage.addEventListener('pointermove', movePointer, {signal});
    stage.addEventListener('pointerup', event => releasePointer(event.pointerId), {signal});
    stage.addEventListener('pointercancel', event => releasePointer(event.pointerId), {signal});
    stage.addEventListener('lostpointercapture', event => {
      if (!stage.hasPointerCapture(event.pointerId)) releasePointer(event.pointerId);
    }, {signal});
    stage.ownerDocument.defaultView?.addEventListener('blur', clearPointers, {signal});
    // Image decoding, gallery navigation and viewport changes can alter the
    // permissible pan range. Observe layout, not the transformed rectangle.
    resizeObserver = new ResizeObserver(() => {
      if (signal.aborted) return;
      if (!stage.isConnected) detach();
      else render();
    });
    resizeObserver.observe(stage);
    resizeObserver.observe(image);
  }
  return {attach, zoom, reset};
}
