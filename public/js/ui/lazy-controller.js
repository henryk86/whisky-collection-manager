import {classifyBuildLoadError} from './resource-url.js';

/**
 * Retains a feature instance and its delegated-event methods for the lifetime of
 * the page. Concurrent callers share initialization; a rejected factory can be
 * attempted again (a failed browser module import may still require a reload).
 * @param {() => Promise<*>} factory Asynchronous module import and controller construction.
 * @return {{load: () => Promise<*>, current: () => *, methods: Object}} Loader and stable event dispatch target.
 */
export function lazyController(factory) {
  let instance;
  let pending;
  const methods = {};
  /**
   * Initializes the feature once and publishes its methods only on success.
   * @return {Promise<*>} Feature controller or renderer.
   */
  function load() {
    if (!pending) pending = Promise.resolve().then(factory).then(value => {
      instance = value;
      Object.assign(methods, value);
      return value;
    }).catch(async error => {
      pending = null;
      throw await classifyBuildLoadError(error);
    });
    return pending;
  }
  return {
    load, methods,
    /**
     * Reads the feature without triggering a module load.
     * @return {*} Already initialized feature, or undefined.
     */
    current: () => instance,
  };
}
