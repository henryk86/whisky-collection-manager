/** @type {WeakMap<HTMLElement, {count: number, wasInert: boolean}>} */
const locks = new WeakMap();

/**
 * Acquires an independent interaction lock on a page element. Route loading
 * and dialogs may overlap; only the last owner restores the original state.
 * @param {!HTMLElement} element Element to exclude from interaction.
 * @return {() => void} Idempotent release for this owner only.
 */
export function acquireInert(element) {
  let lock = locks.get(element);
  if (!lock) {
    lock = {count: 0, wasInert: element.inert};
    locks.set(element, lock);
  }
  lock.count++;
  element.inert = true;
  let released = false;
  /** Releases this acquisition without affecting any remaining owners. */
  return () => {
    if (released) return;
    released = true;
    lock.count--;
    if (lock.count === 0) {
      element.inert = lock.wasInert;
      locks.delete(element);
    }
  };
}
