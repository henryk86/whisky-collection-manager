/**
 * Tracks only real, incomplete photos inside the application. Native lazy
 * loading owns requests; the observer merely decorates the existing frames.
 * Cached images and failed requests never keep the loading animation alive.
 * @param {!Element} root Application root, including the modal host.
 */
export function installPhotoLoading(root) {
  const selector = 'img[data-photo-load]';
  /** @type {!Map<HTMLImageElement, boolean>} */
  const pending = new Map();
  const visibility = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (!(target instanceof HTMLImageElement) || !pending.has(target)) continue;
      if (!root.contains(target) || target.complete) {update(target); continue;}
      pending.set(target, isIntersecting);
      target.toggleAttribute('data-photo-visible', isIntersecting);
    }
  });

  /**
   * Synchronizes a photo with its native loading state and viewport tracking.
   * @param {!HTMLImageElement} image Real photo, possibly removed or replaced.
   */
  function update(image) {
    const loading = root.contains(image) && image.hasAttribute('data-photo-load') && Boolean(image.getAttribute('src')) && !image.complete;
    if (loading) {
      if (!pending.has(image)) {
        pending.set(image, false);
        visibility.observe(image);
      }
    } else if (pending.delete(image)) visibility.unobserve(image);
    image.toggleAttribute('data-photo-loading', loading);
    image.toggleAttribute('data-photo-visible', loading && pending.get(image) === true);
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
    if (event.target instanceof HTMLImageElement && event.target.matches(selector)) update(event.target);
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
  // Reconciliation can remove runtime attributes even for an unchanged image.
  // Restore them from the native state without re-requesting the photo.
  mutations.observe(root, {subtree: true, childList: true, attributes: true,
    attributeFilter: ['src', 'data-photo-load', 'data-photo-loading', 'data-photo-visible']});
  visit(root);
}
