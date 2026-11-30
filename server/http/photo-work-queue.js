/** @typedef {'thumb'|'display'} VariantKind */

/**
 * Bounded, deduplicating conversion scheduler. A thumbnail reservation keeps
 * interactive overview requests admissible during bursts of display requests.
 * Background jobs may start only when no other request is queued or active.
 * @template T
 * @param {{concurrency?: number, maxPending?: number, thumbnailReserve?: number}=} limits Scheduler limits including running jobs.
 * @return {{size: number, get: (key: string) => Promise<T>|undefined, canAdmit: (kind: VariantKind, warm?: boolean) => boolean, enqueue: (key: string, kind: VariantKind, work: () => Promise<T>, warm?: boolean) => Promise<T>|undefined}} Conversion admission and lifecycle.
 */
export function createPhotoWorkQueue({concurrency = 2, maxPending = 24, thumbnailReserve = 4} = {}) {
  /** @type {Map<string, Promise<T>>} */
  const pending = new Map();
  /** @type {Array<() => void>} */
  const thumbnails = [];
  /** @type {Array<() => void>} */
  const displays = [];
  let active = 0;

  /**
   * Determines whether an independent job may enter the bounded queue.
   * @param {VariantKind} kind Requested variant.
   * @param {boolean=} warm Background request.
   * @return {boolean} Admission available.
   */
  function canAdmit(kind, warm = false) {
    if (warm && pending.size) return false;
    return pending.size < (kind === 'thumb' ? maxPending : maxPending - thumbnailReserve);
  }

  /**
   * Shares an existing conversion or registers one priority-scheduled job.
   * A rejected admission does not allocate another pending job.
   * @param {string} key Source identity.
   * @param {VariantKind} kind Requested variant.
   * @param {() => Promise<T>} work Independent conversion operation.
   * @param {boolean=} warm Background request.
   * @return {Promise<T>|undefined} Shared completion or rejected admission.
   */
  function enqueue(key, kind, work, warm = false) {
    if (pending.has(key)) return pending.get(key);
    if (!canAdmit(kind, warm)) return undefined;
    const task = new Promise((resolve, reject) => {
      /** Starts one job, always freeing capacity before the caller resumes. */
      const run = () => {
        active++;
        void Promise.resolve().then(work).then(value => {
          finish();
          resolve(value);
        }, error => {
          finish();
          reject(error);
        });
      };

      /** Releases the slot and starts the next highest-priority job. */
      const finish = () => {
        active--;
        pending.delete(key);
        (thumbnails.shift() || displays.shift())?.();
      };
      if (active < concurrency) run(); else (kind === 'thumb' ? thumbnails : displays).push(run);
    });
    pending.set(key, task);
    return task;
  }
  return {
    /** Reports the number of admitted conversions.
     * @return {number} Number of queued and active jobs.
     */
    get size() {return pending.size;},
    /**
     * Finds a conversion that can be shared without admitting another job.
     * @param {string} key Source identity.
     * @return {Promise<T>|undefined} Existing completion.
     */
    get: key => pending.get(key),
    canAdmit, enqueue,
  };
}
