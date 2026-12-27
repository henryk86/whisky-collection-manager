import {lazyController} from '../ui/lazy-controller.js';

/**
 * Resolves requirements declared alongside delegated event handlers. No action
 * prefix or naming convention implies a resource or module dependency.
 * @param {!Object} options Feature controllers and resource manager callback.
 * @return {!Object} Registration and preparation operations.
 */
export function createActionLoader({state, controllers, ensureResources}) {
  /** @type {Map<string, {features?: string[], resources?: string[]|((state: Object) => string[]), when?: (state: Object) => boolean}>} */
  const requirements = new Map();
  /** @type {Map<string, ReturnType<typeof lazyController>>} */
  const deferred = new Map();

  /**
   * Registers dependencies for exact action names.
   * @param {string[]} names Registered handler names.
   * @param {{features?: string[], resources?: string[]|((state: Object) => string[]), when?: (state: Object) => boolean}} spec Requirements for those actions.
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
   * @param {{features?: string[], resources?: string[]|((state: Object) => string[]), when?: (state: Object) => boolean}} spec Feature dependencies.
   * @return {!Object} Original handlers for composition with other groups.
   */
  function declare(handlers, spec) {
    require(Object.keys(handlers), spec);
    return handlers;
  }

  /**
   * Registers an exact lazy action group without fetching its implementation.
   * The loaded handler map must agree with the registration before any action runs.
   * @param {string[]} names All actions owned by the group.
   * @param {() => Promise<Object>} factory Module import and handler construction.
   * @param {{features?: string[], resources?: string[]|((state: Object) => string[])}=} spec Shared dependencies.
   */
  function defer(names, factory, spec) {
    if (new Set(names).size !== names.length || names.some(name => deferred.has(name))) throw new Error('Duplicate deferred action registration');
    if (spec) require(names, spec);
    const group = lazyController(async () => {
      const handlers = await factory();
      if (Object.keys(handlers).length !== names.length || names.some(name => !Object.hasOwn(handlers, name) || typeof handlers[name] !== 'function')) {
        throw new Error('Deferred action group does not match its registration');
      }
      return handlers;
    });
    for (const name of names) deferred.set(name, group);
  }

  /**
   * Loads the exact dependencies and deferred implementation before dispatch.
   * @param {string} name Delegated action name.
   * @return {Promise<Function|undefined>} Deferred handler, or undefined for an eager or unregistered action.
   */
  async function prepare(name) {
    const spec = requirements.get(name);
    const group = deferred.get(name);
    const dependencies = spec && (!spec.when || spec.when(state)) ? spec : {};
    const resources = typeof dependencies.resources === 'function' ? dependencies.resources(state) : dependencies.resources;
    const [handlers] = await Promise.all([
      group?.load(),
      ...(dependencies.features || []).map(feature => controllers[feature].load()),
      ...(resources?.length ? [ensureResources(resources)] : []),
    ]);
    return handlers?.[name];
  }
  return {require, declare, defer, prepare};
}

/**
 * Registers feature action implementations that are not needed to render a page.
 * Names are explicit (including cross-feature actions); a group is fetched only
 * when one of its controls is used. Each factory retains its original state.
 * @param {ReturnType<typeof createActionLoader>} loader Delegated action loader.
 * @param {!Object} options Feature dependencies supplied by the event composition root.
 * @param {boolean=} prepareDependencies False only for standalone event bindings without feature loaders.
 */
export function registerDeferredActionGroups(loader, options, prepareDependencies = true) {
  const {backup, navigate, state, render, externalImport, editors, warehouseView, tastingsView, action, modal, photoEditor} = options;
  loader.defer(['photo-work'], async () => (await import('../features/photo-work.js')).photoActions({state, modal}));
  loader.defer([
    'backup-refresh', 'backup-manual-download', 'backup-lock', 'backup-new',
    'backup-edit', 'backup-run', 'backup-test', 'backup-check',
    'backup-snapshots', 'backup-restore', 'backup-prepare', 'backup-download-prepared',
    'backup-download', 'backup-delete', 'backup-confirm-delete',
    'backup-safety-page', 'backup-safety-delete', 'backup-safety-confirm-delete', 'backup-finish-restore',
  ], async () => (await import('./backup-actions.js')).createBackupActions({backup}), prepareDependencies ? {features: ['backup']} : {});
  loader.defer([
    'quality-work', 'analytics-section', 'insurance-samples', 'insurance-open', 'finance-open', 'insurance-missing', 'insurance-page', 'insurance-export',
    'analytics-reset', 'analytics-distillery', 'analytics-drill-filter', 'analytics-cask-phase',
  ], async () => (await import('./analytics-actions.js')).createAnalyticsActions({navigate, state, render, modal}));
  loader.defer([
    'import-apply', 'import-continue', 'import-existing-bottle', 'import-existing-photo',
    'import-existing-edit',
  ], async () => (await import('./import-actions.js')).createImportActions({externalImport, editors}), prepareDependencies ? {features: ['externalImport'], resources: ['collection']} : {});
  loader.defer([
    'warehouse-section', 'warehouse-plan-mode', 'warehouse-camera', 'warehouse-visibility-toggle',
    'warehouse-show-all', 'warehouse-group-visibility', 'warehouse-group-focus', 'warehouse-group-focus-end',
    'warehouse-group-new', 'warehouse-group-edit', 'warehouse-group-assign', 'warehouse-group-delete', 'warehouse-find', 'warehouse-find-location', 'warehouse-return-find',
    'warehouse-find-clear', 'warehouse-find-prev', 'warehouse-find-next', 'warehouse-open-shelves',
    'warehouse-room-new', 'warehouse-rooms-transfer', 'warehouse-room-edit', 'warehouse-room-delete',
    'warehouse-select-room', 'warehouse-furniture-new', 'warehouse-furniture-manage', 'warehouse-furniture-bulk',
    'warehouse-toggle-furniture', 'warehouse-bulk-select-all', 'warehouse-bulk-clear', 'warehouse-bulk-edit',
    'warehouse-bulk-delete', 'warehouse-furniture-edit', 'warehouse-furniture-copy', 'warehouse-furniture-delete',
    'warehouse-select-furniture', 'warehouse-shelf-new', 'warehouse-shelf-view', 'warehouse-shelf-up',
    'warehouse-shelf-down', 'warehouse-shelf-edit', 'warehouse-shelf-switch', 'warehouse-photo-move',
    'warehouse-photo-delete', 'warehouse-photo-open', 'warehouse-shelf-copy', 'warehouse-shelf-delete',
    'warehouse-assign', 'warehouse-bottles-assign-selected', 'warehouse-bottles-select-clear', 'warehouse-bottles-select-all',
    'warehouse-bottle-preview', 'warehouse-bottle-select', 'warehouse-bottles-preview-selected', 'warehouse-unassigned-prev',
    'warehouse-unassigned-next', 'warehouse-focus', 'warehouse-confirm-delete', 'warehouse-confirm-delete-unassign',
  ], async () => (await import('./warehouse-actions.js')).createWarehouseActions({warehouseView, state, navigate, render}), prepareDependencies ? {features: ['warehouse'], resources: ['warehouse']} : {});
  loader.defer([
    'tasting-flavor-clear', 'tasting-rating', 'tasting-rating-clear', 'tasting-color',
    'tasting-color-clear', 'tasting-flight-back', 'tasting-back-flight', 'tasting-open-flight',
    'tasting-flight-open', 'tasting-flight-sheet', 'tasting-flight-sheet-export',
    'flight-plan-new', 'flight-plan-help', 'flight-plan-cask-reset',
    'flight-plan-generate', 'flight-plan-create', 'flight-plan-add', 'flight-plan-move',
    'flight-plan-remove', 'flight-plan-replace', 'flight-plan-start', 'flight-plan-finish',
    'flight-plan-record', 'flight-plan-open-bottling', 'flight-plan-location', 'tasting-flight-new',
    'tasting-flight-create-confirm', 'tasting-flight-edit', 'tasting-flight-cancel-edit', 'tasting-flight-save',
    'tasting-flight-delete', 'tasting-flight-toggle-add', 'tasting-flight-attach', 'tasting-flight-remove-note',
    'tasting-flight-move', 'tasting-flight-note-open', 'tasting-flight-new-owned', 'tasting-flight-new-external',
    'tastings-back-home', 'tastings-back-list', 'tastings-open', 'tastings-new',
    'tastings-start-choice', 'tastings-start-owned', 'tastings-start-external', 'tastings-home-open',
    'tasting-create', 'tasting-edit-start', 'tasting-edit-done', 'tasting-edit-cancel',
    'tasting-open-bottling', 'tasting-external-edit', 'tasting-external-cancel', 'tasting-external-save',
    'tasting-external-assign', 'tasting-external-assign-confirm', 'tasting-delete',
  ], async () => (await import('./tasting-actions.js')).createTastingActions({tastingsView, warehouseView, state, navigate, action, modal}));
  loader.defer([
    'photo-editor-open', 'photo-editor-tab', 'photo-editor-before', 'photo-editor-auto',
    'photo-editor-reset', 'photo-editor-reset-group', 'photo-editor-pick-white', 'photo-editor-brush-mode',
    'photo-editor-brush-undo', 'photo-editor-zoom-in', 'photo-editor-zoom-out', 'photo-editor-zoom-reset',
    'photo-editor-save', 'photo-editor-cutout', 'photo-editor-toggle-cutout', 'photo-editor-remove-cutout',
  ], async () => (await import('./photo-editor-actions.js')).createPhotoEditorActions({photoEditor}), prepareDependencies ? {features: ['photoEditor'],
    /**
     * Uses the current receiver projection instead of loading the complete collection for capture edits.
     * @param {!Object} current Active route state.
     * @return {string[]} Required resources for the existing editor.
     */
    resources: current => current.page === 'quick-capture' ? [] : ['collection']} : {});
}
