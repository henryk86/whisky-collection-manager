/**
 * Decorates native lazy photos and retries failed, visible image variants.
 * An img error does not expose the HTTP status, so retries are bounded and
 * restricted to same-origin variant URLs. Removed photos never retry.
 * @param {!Element} root Application root, including the modal host.
 */
export function installPhotoLoading(root) {
  const selector = 'img[data-photo-load]';
  /** @type {Map<HTMLImageElement, {src: string, visible: boolean, attempts: number, retrying: boolean, timer: ReturnType<typeof setTimeout>|null}>} */
  const photos = new Map();
  const visibility = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (!(target instanceof HTMLImageElement)) continue;
      const state = photos.get(target);
      if (!state) continue;
      state.visible = isIntersecting;
      update(target);
    }
  });

  /**
   * Cancels delayed work and observation when a photo leaves the view.
   * @param {HTMLImageElement} image Removed or replaced image.
   */
  function forget(image) {
    const state = photos.get(image);
    if (state?.timer !== null && state?.timer !== undefined) clearTimeout(state.timer);
    photos.delete(image);
    visibility.unobserve(image);
  }

  /**
   * Determines whether the private image is a server-generated variant.
   * @param {string} source Original image URL.
   * @return {boolean} Whether automatic retry is supported.
   */
  function retryable(source) {
    try {
      const url = new URL(source, document.baseURI);
      return url.origin === new URL(document.baseURI).origin && url.pathname.startsWith('/images/') && ['thumb', 'display'].includes(url.searchParams.get('variant'));
    } catch {return false;}
  }

  /**
   * Updates native state, delaying retries until a failed image is visible.
   * @param {HTMLImageElement} image Real photo, possibly removed or replaced.
   */
  function update(image) {
    const src = image.getAttribute('src');
    let state = photos.get(image);
    if (!root.contains(image) || !image.matches(selector) || !src) {
      forget(image);
      return;
    }
    if (image.complete && image.naturalWidth > 0) {
      forget(image);
      image.removeAttribute('data-photo-loading');
      image.removeAttribute('data-photo-visible');
      image.removeAttribute('data-photo-failed');
      return;
    }
    if (state?.src !== src) {
      forget(image);
      state = {src, visible: false, attempts: 0, retrying: false, timer: null};
      photos.set(image, state);
      visibility.observe(image);
    }
    const failed = image.complete && image.naturalWidth === 0;
    const retry = failed && !state.retrying && retryable(src) && state.attempts < 2;
    if (retry && state.visible && state.timer === null) {
      const scheduled = state;
      state.timer = setTimeout(() => {
        scheduled.timer = null;
        if (photos.get(image) !== scheduled || !root.contains(image) || image.getAttribute('src') !== scheduled.src || !scheduled.visible) {update(image); return;}
        scheduled.attempts++;
        scheduled.retrying = true;
        // Reassigning the source starts a native image request without changing
        // its canonical URL or the DOM reconciler's expected attributes.
        image.src = scheduled.src;
        update(image);
      }, 2000 * (state.attempts + 1));
    } else if ((!state.visible || !retry) && state.timer !== null) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    const loading = !image.complete || retry || state.retrying;
    image.toggleAttribute('data-photo-loading', loading);
    image.toggleAttribute('data-photo-visible', loading && state.visible);
    image.toggleAttribute('data-photo-failed', failed && !loading);

  }

  /**
   * Updates photos in a newly mounted, moved or removed subtree.
   * @param {!Node} node Changed DOM subtree.
   */
  function visit(node) {
    if (!(node instanceof Element)) return;
    if (node instanceof HTMLImageElement && node.matches(selector)) update(node);
    for (const image of node.querySelectorAll(selector)) if (image instanceof HTMLImageElement) update(image);
  }

  /**
   * Settles the visual state on load or error, including non-bubbling events.
   * @param {!Event} event Image completion event.
   */
  function settled(event) {
    if (event.target instanceof HTMLImageElement && event.target.matches(selector)) {
      const state = photos.get(event.target);
      if (state) state.retrying = false;
      update(event.target);
    }
  }

  root.addEventListener('load', settled, true);
  root.addEventListener('error', settled, true);
  const mutations = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.target instanceof HTMLImageElement) update(record.target);
      } else {
        for (const node of record.removedNodes) visit(node);
        for (const node of record.addedNodes) visit(node);
      }
    }
  });
  mutations.observe(root, {subtree: true, childList: true, attributes: true,
    attributeFilter: ['src', 'data-photo-load', 'data-photo-loading', 'data-photo-visible', 'data-photo-failed']});
  visit(root);
}
