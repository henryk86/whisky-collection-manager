/**
 * Resolves requirements declared alongside delegated event handlers. No action
 * prefix or naming convention implies a resource or module dependency.
 * @param {!Object} options Feature controllers and resource manager callback.
 * @return {!Object} Registration and preparation operations.
 */
export function createActionLoader({state, controllers, ensureResources}) {
  /** @type {Map<string, {features?: string[], resources?: string[], when?: (state: Object) => boolean}>} */
  const requirements = new Map();

  /**
   * Registers dependencies for exact action names.
   * @param {string[]} names Registered handler names.
   * @param {{features?: string[], resources?: string[], when?: (state: Object) => boolean}} spec Requirements for those actions.
   */
  function require(names, spec) {
    for (const name of names) {
      if (requirements.has(name)) throw Error(`Duplicate action requirements: ${name}`);
      requirements.set(name, spec);
    }
  }

  /**
   * Registers a whole feature's handlers with their common requirements.
   * @param {!Object} handlers Actual delegated handler map.
   * @param {{features?: string[], resources?: string[], when?: (state: Object) => boolean}} spec Feature dependencies.
   * @return {!Object} Original handlers for composition with other groups.
   */
  function declare(handlers, spec) {
    require(Object.keys(handlers), spec);
    return handlers;
  }

  /**
   * Loads the exact dependencies of an action before its handler runs.
   * @param {string} name Delegated action name.
   * @return {Promise<void>} Completion of module and resource preparation.
   */
  async function prepare(name) {
    const spec = requirements.get(name);
    if (!spec || (spec.when && !spec.when(state))) return;
    await Promise.all([
      ...(spec.features || []).map(feature => controllers[feature].load()),
      ...(spec.resources?.length ? [ensureResources(spec.resources)] : []),
    ]);
  }
  return {require, declare, prepare};
}
