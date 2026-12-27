import {createActionLoader, registerDeferredActionGroups} from './events/action-loader.js';
import {createCollectionActions} from './events/collection-actions.js';
import {createTagActions} from './events/tag-actions.js';
import {query, queryAll, isOpenNativeSelect} from './ui/dom.js';
import {chooseLanguage, t} from './i18n/index.js';
import {request, sessionRevision, editCondition} from './api.js';
import {toast, reportLoadFailure} from './ui/notifications.js';
import {bindExportGroups, bindSplitButtons} from './ui/buttons.js';
import {togglePasswordVisibility} from './ui/password-visibility-action.js';
import {bindDualRanges} from './ui/dual-range.js';
import {preserveManualComposition, suggestSingleDistilleryComposition} from './features/forms/composition.js';
import {replaceAnalyticsFilters} from './navigation/routes.js';
import {readAnalyticsDate} from './domain/analytics-period.js';
import {saveCollectionModePreference, saveCollectionViewPreference}
  from './domain/collection-view-preference.js';
import {handleFlavorRange, setFlavorFromPointer} from './ui/flavor-profile.js';
import {publishCaptureBottle} from './features/quick-capture-client.js';

/**
 * One delegated click handler; HTML data-act values are the UI action names.
 *
 * @param {!Element} root Root element or directory.
 * @param {!Object} options2 Destructured options for this operation.
 */
export function bindEvents(
  root,
  {
    state,
    render,
    action,
    navigate,
    editors,
    settings,
    backup,
    scanner,
    externalImport,
    modal,
    photoViewer,
    photoEditor,
    filePreview,
    theme,
    resolveCode,
    warehouseView,
    detail,
    tastingsView,
    home,
    mapView,
    auth,
    actionLoader = null,
    retryDetailStorage = null,
    quickCapture = null,
    casks = null,
  }
) {
  /**
   * Requests the next inventory number and fills the named input if still mounted.
   *
   * @param {string} fieldName Name of the inventory-number input receiving the suggestion.
   * @return {!Promise<*>} Completion of the inventory-number request and field update.
   */
  const suggestNumber = async (fieldName) => {
    const result = await request('/api/suggest-number');
    const field = /** @type {HTMLInputElement} */ (query(`[name=${fieldName}]`));
    if (field) {
      field.value = result.number;
    }
  };

  /**
   * Finds the displayed physical bottle, preferring the active detail projection.
   * @param {string} id Physical bottle identifier.
   * @return {*} Bottle visible to the user.
   */
  function deletionBottle(id) {
    const detail = state.detailResource?.bottling;
    return (detail?.id === state.selected ? detail.bottles.find(bottle => bottle.id === id) : null) || state.collection?.bottlings.flatMap(bottling => bottling.bottles).find(bottle => bottle.id === id);
  }

  /**
   * Opens a confirmation only when the displayed snapshot has a deletion validator.
   * @param {*} record Record shown to the user.
   * @param {string} title Confirmation title.
   * @param {string} message Confirmation question.
   * @param {(headers: Record<string, string>) => Promise<*>} task Operation with the captured condition.
   */
  function confirmDeletion(record, title, message, task) {
    try {
      const headers = editCondition(record?.deleteRevision);
      modal.confirmAction(title, message, () => task(headers));
    } catch (error) {toast(error.message, true);}
  }

  /**
   * Shows or hides the navigation drawer and moves focus to the appropriate control.
   *
   * @param {boolean} open Whether to display the navigation drawer and backdrop.
   */
  function setMenu(open) {
    const drawer = document.getElementById('site-drawer');
    const backdrop = /** @type {HTMLElement} */ (document.querySelector('.site-drawer-backdrop'));
    const button = document.getElementById('menu-button');
    if (!drawer || !backdrop || !button) return;
    drawer.hidden = !open;
    backdrop.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) /** @type {HTMLElement} */ (drawer.querySelector('[data-act="close-menu"]'))?.focus();
    else button.focus();
  }
  const pendingCompletion = new Set();
  /**
   * Saves only the completion flag, ignoring duplicate or obsolete actions.
   * @param {string} id Bottling identity captured by the action, not the current selection.
   * @param {string} status Requested completion status.
   * @param {boolean=} offerUndo Whether to offer the inverse action on success.
   * @param {HTMLButtonElement=} button Originating menu item, if invoked from the detail page.
   * @param {Object=} known Fresh server record for a guarded undo.
   * @return {!Promise<void>} Completion of the persisted change and view refresh.
   */
  async function setBottlingCompletion(id, status, offerUndo = true, button, known) {
    if (!['complete', 'incomplete'].includes(status) || pendingCompletion.has(id)) return;
    const session = state.auth;
    const sessionEpoch = sessionRevision();
    const bottling = known || (state.detailResource?.bottling?.id === id ? state.detailResource.bottling : state.collection?.bottlings.find(entry => entry.id === id));
    if (!bottling) return;
    if (!bottling.editRevision) {toast(t('errors.api.resourceChanged'), true); return;}
    const previous = bottling.completionStatus === 'complete' ? 'complete' : 'incomplete';
    if (previous === status) return;
    pendingCompletion.add(id);
    const group = button?.closest('.ds-split-button');
    const controls = /** @type {!HTMLButtonElement[]} */ ([...group?.querySelectorAll('button') || []]);
    const disabled = controls.map(control => control.disabled);
    const restoreFocus = group?.contains(document.activeElement);
    controls.forEach(control => {control.disabled = true;});
    try {
      const result = await action(() => request(`/api/bottlings/${encodeURIComponent(id)}`, {
        method: 'PATCH', body: JSON.stringify({completionStatus: status}),
        headers: {'If-Match': bottling.editRevision},
      }), {scope: 'collection'});
      if (!result.ok || result.refreshError || state.auth !== session || sessionRevision() !== sessionEpoch) return;
      const message = status === 'complete' ? t('detail.actions.markedComplete') : t('detail.actions.markedIncomplete');
      toast(message, false, undefined, offerUndo ? {
        label: t('common.actions.undo'),
        /**
         * Reverts the just-saved status if the record still has that value.
         * @return {!Promise<void>} Completion of the inverse status change, if still applicable.
         */
        run: async () => {
          // An undo refers to the original record and is valid only while
          // the status still matches the change reported by this toast.
          if (state.auth !== session || sessionRevision() !== sessionEpoch) return;
          let current;
          try {current = (await request(`/api/bottlings/${encodeURIComponent(id)}`)).bottling;}
          catch (error) {if (error.status === 404 || error.name === 'AbortError') return; throw error;}
          if (state.auth === session && sessionRevision() === sessionEpoch && current?.completionStatus === status) await setBottlingCompletion(id, previous, false, undefined, current);
        },
      } : undefined);
    } finally {
      pendingCompletion.delete(id);
      controls.forEach((control, index) => {control.disabled = disabled[index];});
      if (restoreFocus && state.page === 'detail' && state.selected === id &&
          (document.activeElement === document.body || group?.contains(document.activeElement))) {
        /** @type {HTMLElement} */ (root.querySelector('.ds-split-button [data-split-toggle]'))?.focus();
      }
    }
  }

  // Keep cold routes independent of action-only implementations. Standalone
  // event bindings still resolve the same handlers without feature preparation.
  const loader = actionLoader || createActionLoader({state, controllers: {}, ensureResources: null});
  registerDeferredActionGroups(loader, {backup, navigate, state, render, externalImport, editors, warehouseView, tastingsView, action, modal, photoEditor}, Boolean(actionLoader));
  actionLoader?.require(['new', 'new-bottling-direct', 'edit-bottling', 'edit-bottle', 'add-bottle'], {features: ['editors'], resources: ['collection']});
  actionLoader?.require(['collection-flight-plan'], {features: ['tastings'], resources: ['collection']});
  actionLoader?.require(['flight-plan-location'], {features: ['warehouse'], resources: ['warehouse']});
  actionLoader?.require(['goto-settings-menu'], {features: ['backup'],
    /**
     * Loads backup controls only while backup access is unlocked.
     * @param {!Object} current Application state.
     * @return {boolean} Whether backup controls are available.
     */
    when: current => current.backupUnlocked});
  actionLoader?.require(['find-distillery-location', 'apply-distillery-location', 'add-distillery', 'rename-distillery'], {features: ['settings']});
  actionLoader?.require(['scan', 'scan-into-bottle', 'submit-code'], {features: ['scanner']});
  actionLoader?.require(['quick-capture-scan'], {features: ['scanner', 'quickCapture']});
  actionLoader?.require(['edit-tags'], {resources: ['collection']});
  actionLoader?.require(['preview-file'], {features: ['filePreview']});
  actionLoader?.require(['open-photo'], {features: ['photoViewer']});
  actionLoader?.require(['quick-capture-start', 'quick-capture-switch-role', 'quick-capture-save-device', 'quick-capture-disconnect-receiver', 'quick-capture-copy', 'quick-capture-end', 'quick-capture-finish', 'quick-capture-retry', 'quick-capture-discard', 'quick-capture-detail'], {features: ['quickCapture']});
  const handlers = {
    ...createCollectionActions({home, tastingsView}),
    /** Loads the read-only scanner on explicit request.
     * @param {HTMLButtonElement} button Scan control.
     * @return {Promise<void>} Action completion.
     */
    'inventory-check': async button => (await import('./features/inventory-check.js')).inventoryCheck(button, state, modal),
    ...createTagActions({state, modal, action}),
    /**
     * Opens the dedicated capture page.
     * @return {void|Promise<void>} Action completion.
     */
    'goto-quick-capture': () => navigate('quick-capture'),
    /**
     * Starts a producer session.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-start': () => quickCapture.connect(),
    /**
     * Switches between capture setup roles.
     * @return {void} No action result.
     */
    'quick-capture-switch-role': () => quickCapture.switchRole(),
    /**
     * Opens the capture session management dialog.
     * @return {Promise<void>} List loading completion.
     */
    'quick-capture-manage': () => quickCapture.manageSessions(),
    /**
     * Ends the selected capture workflow after confirmation.
     * @param {HTMLElement} button Session management action.
     * @return {Promise<void>} Closure completion.
     */
    'quick-capture-manage-end': button => quickCapture.endManagedSession(button.dataset.id),
    /**
     * Uses the shared scanner to join a same-origin capture session.
     * @return {Promise<void>} Scanner startup completion.
     */
    'quick-capture-scan': () => scanner.scanCode(false, async code => {
      modal.closeModal();
      await quickCapture.connect(code);
    }),
    /**
     * Saves the receiver's optional display name.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-save-device': () => quickCapture.saveDeviceName(),
    /**
     * Disconnects the current receiver from the producer.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-disconnect-receiver': () => quickCapture.disconnectReceiver(),
    /**
     * Copies the receiver link.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-copy': () => quickCapture.copyLink(),
    /**
     * Ends or disconnects the session.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-end': () => quickCapture.end(),
    /**
     * Completes the current physical bottle.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-finish': () => quickCapture.finish(),
    /**
     * Retries unconfirmed uploads after approval.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-retry': () => quickCapture.retryPhotos(),
    /**
     * Discards retained local files after approval.
     * @return {Promise<void>} Action completion.
     */
    'quick-capture-discard': () => quickCapture.discardPhotos(),
    /**
     * Opens the existing full bottle detail.
     * @return {*} Navigation result.
     */
    'quick-capture-detail': () => quickCapture.openDetail(),
    /**
     * Allows a manual queue retry for an already committed physical bottle.
     * @param {HTMLElement} button Explicit physical bottle and parent IDs.
     * @return {Promise<string|null>} Queue publication.
     */
    'quick-capture-enqueue': button => publishCaptureBottle(state.auth, button.dataset.bottlingId, button.dataset.id, true),
    /**
     * Handles the toggle menu interaction.
     * @return {*} No return value; toggles the navigation drawer.
     */
    'toggle-menu': () =>
      setMenu(document.getElementById('site-drawer')?.hidden !== false),
    /**
     * Handles the close menu interaction.
     * @return {*} No return value; hides the navigation drawer.
     */
    'close-menu': () => setMenu(false),
    /**
     * Retries an unavailable detail storage projection.
     * @return {*} Completion of retrying the targeted storage lookup.
     */
    'retry-detail-storage': () => retryDetailStorage?.(),
    /**
     * Opens the first collection page without changing its active filters or view.
     * @return {void|Promise<void>} Completion of navigation.
     */
    'goto-home': () => navigate('home', null, {resetPagination: true}),
    /** Opens the cask overview or detail. @param {HTMLElement} button Navigation control. @return {void|Promise<void>} Navigation. */
    'goto-casks': button => navigate('casks', button.dataset.id || null),
    /**
     * Enters a collection mode from the cask overview, preserving the user's
     * explicit choice in the same preference used by the home selector.
     * @param {HTMLElement} button Segmented navigation control.
     * @return {void|Promise<void>} Completion of navigation.
     */
    'goto-collection-mode': button => {
      const mode = button.dataset.collectionMode;
      if (!['bottlings', 'bottles'].includes(mode)) return;
      state.overviewMode = mode;
      if (!state.activeSavedViewId) {
        state.personalCollectionMode = mode;
        saveCollectionModePreference(mode);
      }
      return navigate('home', null, {resetPagination: true});
    },
    /** Dispatches a cask-page action. @param {HTMLElement} button Action control. @return {*} Action result. */
    'cask-action': button => casks.handleAction(button),
    /**
     * Opens the global tasting and flight overview.
     * @return {void} Navigation is synchronous; no result is consumed.
     */
    'goto-tastings-home': () => navigate('tastings-home'),
    /**
     * Opens the map without a selected bottling.
     * @return {void} Navigation is synchronous; no result is consumed.
     */
    'goto-map': () => navigate('map'),
    /**
     * Opens the application help page.
     * @return {void} Navigation is synchronous; no result is consumed.
     */
    'goto-help': () => navigate('help'),
    /**
     * Handles the help tab interaction.
     *
     * @param {*} button Button control involved in the interaction.
     * @return {Promise<boolean>} Whether the requested help topic was activated.
     */
    'help-tab': async button => (await import('./views/help.js')).activateHelpTopic(button.dataset.helpTopic, button.closest('.help-page')),
    /**
     * Opens the map for the currently selected bottling.
     * @return {void} Navigation is synchronous; no result is consumed.
     */
    'bottling-map': () => navigate('map', state.selected),
    /**
     * Opens the analytics overview.
     * @return {void} Navigation is synchronous; no result is consumed.
     */
    'goto-analysis': () => navigate('analytics', 'overview'),
    /**
     * Opens the storage overview.
     * @return {void} Navigation is synchronous; no result is consumed.
     */
    'goto-warehouse': () => navigate('warehouse', 'overview'),
    /**
     * Opens the custom-category creation dialog.
     * @return {Promise<void>} Completion of dialog preparation.
     */
    'add-category': () => settings.promptCategory(),
    /**
     * Opens the edit dialog for the selected custom category.
     * @param {HTMLElement} button Button identifying the category to edit.
     * @return {Promise<void>} Completion of dialog preparation.
     */
    'rename-category': button => settings.promptCategory(button.dataset.id),
    /**
     * Changes a settings list page without replacing its search field.
     * @param {!HTMLElement} button Pager action with list and page attributes.
     * @return {Promise<void>} Completion of the list update.
     */
    'settings-list-page': async button => {
      const {updateSettingsListPage} = await import('./views/settings.js');
      updateSettingsListPage(state, button.dataset.list, Number(button.dataset.page));
    },
    /** Confirms deletion of an unused custom category. @param {HTMLElement} button Category action. */
    'remove-category': button => {
      modal.confirmAction(t('settings.categories.removeTitle'), t('settings.categories.removeConfirm'), () => settings.removeCategory(button));
    },
    /**
     * Handles the settings section interaction.
     *
     * @param {*} button Button control involved in the interaction.
     * @return {!Promise<*>} Completion of settings-section navigation and any required data load.
     */
    'settings-section': async button => {
      const {activateSettingsSection} = await import('./views/settings.js');
      if (activateSettingsSection(button.dataset.settingsSection, button.closest('.settings-page'))) {
        state.settingsSection = button.dataset.settingsSection;
        if (state.settingsSection === 'users') await auth.loadUsers();
      }
    },
    /**
     * Restores the preceding sensory-profile edit.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'flavor-detail-undo': () => tastingsView.undoFlavor(),
    /**
     * Reapplies the next sensory-profile edit.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'flavor-detail-redo': () => tastingsView.redoFlavor(),
    /**
     * Handles the goto settings menu interaction.
     * @return {!Promise<*>} Completion of opening the settings page and closing the navigation drawer.
     */
    'goto-settings-menu': async () => {
      navigate('settings');
      if (state.backupUnlocked) await backup.refresh(true);
    },
    /**
     * Starts the coordinate lookup for the edited distillery.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'find-distillery-location': () => settings.findDistilleryLocation(),
    /**
     * Applies the coordinates supplied by the selected search result.
     * @param {!HTMLElement} button Triggering action element passed to the controller.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'apply-distillery-location': button =>
      settings.applyDistilleryLocation(button),
    /**
     * Switches between the available light and dark themes.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'toggle-theme': () => theme.toggleTheme(),
    /**
     * Handles the suggest first interaction.
     * @return {!Promise<*>} Completion of filling the first-bottle inventory-number suggestion.
     */
    'suggest-first': () => suggestNumber('firstInventoryNumber'),
    /**
     * Handles the suggest bottle interaction.
     * @return {!Promise<*>} Completion of filling the physical-bottle inventory-number suggestion.
     */
    'suggest-bottle': () => suggestNumber('inventoryNumber'),
    /**
     * Opens the bottling creation choice.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    new: () => editors.newBottling(),
    /**
     * Opens the form for a new bottling directly.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'new-bottling-direct': () => editors.createBottling(),
    /**
     * Returns to the collection overview.
     * @return {void} Navigation is synchronous; no result is consumed.
     */
    back: () => navigate('home'),
    /**
     * Handles the open interaction.
     *
     * @param {*} button Button control involved in the interaction.
     */
    open: async button => {
      if (button.dataset.maintenance && state.maintenance) state.maintenance.anchor = button.dataset.maintenance;
      const bottleId = button.dataset.bottleId || null;
      await navigate('detail', button.dataset.id, {highlightBottleId: bottleId});
      // In bottle mode show the chosen physical bottle, not only its parent
      // bottling.
      if (bottleId && state.page === 'detail' && state.selected === button.dataset.id) document.getElementById(`bottle-${bottleId}`)?.scrollIntoView({block: 'center', behavior: 'auto'});
    },
    /**
     * Sets the explicitly selected collection display mode.
     * @param {!HTMLElement} button Selected display control.
     */
    'toggle-view': button => {
      const view = button.dataset.displayView;
      if (!['cards', 'table'].includes(view) || state.view === view) return;
      state.view = view;
      if (!state.activeSavedViewId) {
        state.personalCollectionView = view;
        saveCollectionViewPreference(view);
      }
      render();
    },
    /**
     * Opens the editor for the selected bottling.
     * @param {!HTMLElement} button Optional work list target.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'edit-bottling': button => editors.editBottling(button?.dataset?.id),
    /**
     * Applies the explicitly selected completion status without opening the editor.
     * @param {!HTMLButtonElement} button Menu item identifying the record and target status.
     * @return {!Promise<void>} Completion of the guarded status change.
     */
    'set-bottling-completion': button => setBottlingCompletion(button.dataset.id, button.dataset.status, true, button),
    /**
     * Adds a physical bottle to the current bottling.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'add-bottle': () => editors.newBottle(),
    /**
     * Opens the editor for the physical bottle identified by the action.
     * @param {!HTMLElement} button Action element carrying data-id.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'edit-bottle': button => editors.editBottle(button.dataset.id, button.dataset.photos === 'true'),
    /**
     * Clears a pending media selection in the already mounted editor.
     * @param {!HTMLElement} button Clear action inside the draft media field.
     * @return {void} Clears the current selection without saving.
     */
    'clear-draft-media': button => editors.clearDraftMediaSelection(button),
    /**
     * Adds a native distillation field.
     * @param {!HTMLElement} button Action in the date or year group.
     * @return {*} Delegated result.
     */
    'distillation-add': button => editors.editDistillationRows(button),
    /**
     * Removes an additional native distillation field.
     * @param {!HTMLElement} button Action in the row to remove.
     * @return {*} Delegated result.
     */
    'distillation-remove': button => editors.editDistillationRows(button),
    /**
     * Closes the active modal.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'close-modal': () => modal.requestDismiss ? modal.requestDismiss() : modal.closeModal(),
    /**
     * Accepts the currently pending confirmation.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'modal-confirm-accept': () => modal.acceptConfirmation(),
    /**
     * Resolves the pending modal choice using the selected value.
     * @param {!HTMLElement} button Action element carrying data-choice.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'modal-choice': button => modal.acceptChoice(button.dataset.choice),
    /**
     * Opens the new-distillery dialog.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'add-distillery': () => settings.promptDistillery(),
    /**
     * Opens the rename dialog for the selected distillery.
     * @param {!HTMLElement} button Action element carrying data-id.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'rename-distillery': button => settings.promptDistillery(button.dataset.id),
    /**
     * Opens the barcode scanner for a lookup.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    scan: () => scanner.scanCode(),
    /**
     * Opens the scanner in inventory-number assignment mode.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'scan-into-bottle': () => scanner.scanCode(true),
    /**
     * Resolves the manually entered code using the action's assignment mode.
     * @param {!HTMLElement} button Action element carrying data-assign.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'submit-code': button => resolveCode(/** @type {HTMLInputElement} */(query('[name=manualCode]')).value, button.dataset.assign === '1'),
    /**
     * Accepts a destructive confirmation using the same modal lifecycle.
     * @return {boolean|Promise<boolean>} Delegated acceptance or mutation outcome.
     */
    'confirm-action': () => modal.acceptConfirmation(),
    /**
     * Handles the delete file interaction.
     *
     * @param {*} button Button control involved in the interaction.
     * @return {*} No return value; opens a file-deletion confirmation.
     */
    'delete-file': button => editors?.handleDraftAttachmentAction?.(button) || confirmDeletion(
      deletionBottle(button.dataset.id),
      t("ui.confirmations.deleteAttachment"),
      t("ui.confirmations.deleteAttachmentQuestion"),
      async headers => {
        const result = await action(
          () => request(
            `/api/bottles/${encodeURIComponent(button.dataset.id)}/files/${encodeURIComponent(button.dataset.fileId)}`,
            {method: 'DELETE', headers}
          ),
          {scope: 'collection'}
        );
        if (result.ok) toast(t("ui.confirmations.attachmentDeleted"));
        return result;
      }
    ),
    /**
     * Updates the explicitly assigned purpose of an existing attachment.
     * @param {!HTMLInputElement} checkbox Attachment designation control.
     * @return {Promise<void>} Mutation and collection refresh completion.
     */
    'mark-purchase-evidence': async checkbox => {
      if (editors?.handleDraftAttachmentAction?.(checkbox)) return;
      const evidence = checkbox.dataset.evidence === 'true';
      checkbox.disabled = true;
      try {
        const result = await action(() => request(
          `/api/bottles/${encodeURIComponent(checkbox.dataset.id)}/files/${encodeURIComponent(checkbox.dataset.fileId)}`,
          {method: 'PATCH', body: JSON.stringify({purchaseEvidence: evidence})}
        ), {scope: 'collection'});
        if (result.ok && checkbox.isConnected) {
          checkbox.defaultChecked = evidence;
          checkbox.checked = evidence;
          checkbox.dataset.evidence = String(!evidence);
        }
      } finally {
        if (checkbox.isConnected) checkbox.disabled = false;
      }
    },
    /**
     * Opens the file preview for the selected attachment.
     * @param {!HTMLElement} button Triggering action element passed to the controller.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'preview-file': button => filePreview.open(button),
    /**
     * Opens the selected photo in the lightbox.
     * @param {!HTMLElement} button Triggering action element passed to the controller.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'open-photo': button => photoViewer.open(button),
    /**
     * Increases the current lightbox zoom by a factor of 1.25.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'photo-zoom-in': () => photoViewer.zoom(1.25),
    /**
     * Decreases the current lightbox zoom by a factor of 1.25.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'photo-zoom-out': () => photoViewer.zoom(1 / 1.25),
    /**
     * Resets the lightbox zoom to its default.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'photo-zoom-reset': () => photoViewer.zoom(0),
    /**
     * Moves to the previous lightbox photo.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'photo-prev': () => photoViewer.step(-1),
    /**
     * Moves to the next lightbox photo.
     * @return {*} Delegated completion or result; the event dispatcher does not consume the value.
     */
    'photo-next': () => photoViewer.step(1),
    /**
     * Handles the move photo interaction.
     *
     * @param {*} button Button control involved in the interaction.
     * @return {!Promise<*>} Completion of the requested photo reordering operation.
     */
    'move-photo': button => editors?.handleDraftAttachmentAction?.(button) || (state.page === 'quick-capture' ?
      quickCapture.movePhoto(button.dataset.id, button.dataset.photoId, Number(button.dataset.dir)) :
      import('./features/photo-order.js').then(({movePhoto}) => movePhoto(button.dataset.id, button.dataset.photoId, Number(button.dataset.dir), action))),
    /**
     * Handles the delete photo interaction.
     *
     * @param {*} button Button control involved in the interaction.
     * @return {*} No return value; opens a photo-deletion confirmation.
     */
    'delete-photo': button => {
      if (editors?.handleDraftAttachmentAction?.(button)) return;
      const {id, photoId} = button.dataset;
      const capture = state.page === 'quick-capture' ? quickCapture : null;
      if (capture && !capture.canMutatePhoto(id, photoId)) return;
      return confirmDeletion(
        capture ? capture.photoBottle(id) : deletionBottle(id),
        t('ui.confirmations.deletePhoto'),
        t('ui.confirmations.deletePhotoQuestion'),
        async headers => {
          /**
           * Deletes the selected photo with the confirmed bottle revision.
           * @return {!Promise<*>} Photo deletion response.
           */
          const task = () => request(`/api/bottles/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`, {method: 'DELETE', headers});
          const result = await (capture ? capture.mutatePhoto(id, photoId, task, true) : action(task, {scope: 'collection'}));
          if (result.ok) toast(t('ui.confirmations.photoDeleted'));
          return result;
        }
      );
    },
    /**
     * Handles the delete bottle interaction.
     *
     * @param {*} button Button control involved in the interaction.
     * @return {*} No return value; opens a physical-bottle deletion confirmation.
     */
    'delete-bottle': button => confirmDeletion(
      deletionBottle(button.dataset.id),
      t("ui.confirmations.deleteBottle"),
      t("ui.confirmations.deleteBottleQuestion"),
      async headers => {
        const result = await action(() => request(`/api/bottles/${encodeURIComponent(button.dataset.id)}`, {method: 'DELETE', headers}));
        if (result.ok) toast(t("ui.confirmations.bottleDeleted"));
        return result;
      }
    ),
    /**
     * Handles the delete bottling interaction.
     * @return {*} No return value; opens a bottling-deletion confirmation.
     */
    'delete-bottling': () => {
      const id = state.selected;
      const record = state.detailResource?.bottling?.id === id ? state.detailResource.bottling : state.collection?.bottlings.find(bottling => bottling.id === id);
      return confirmDeletion(
        record,
        t("ui.confirmations.deleteBottling"),
        t("ui.confirmations.deleteBottlingQuestion"),
        async headers => {
          const result = await action(() => request(`/api/bottlings/${encodeURIComponent(id)}`, {method: 'DELETE', headers}));
          if (result.ok) {
            navigate('home', null, {replace: true});
            toast(t("ui.confirmations.bottlingDeleted"));
          }
          return result;
        }
      );
    },
  };
  bindSplitButtons(root);
  bindExportGroups(root);
  bindDualRanges(root);
  const preparing = new WeakSet();
  root.addEventListener('click', async (/** @type {MouseEvent} */ event) => {
    const target = /** @type {Element} */ (event.target);
    const mapButton = target.closest?.('[data-map-focus], [data-map-refocus], [data-map-page], [data-map-bottling], [data-map-cask], [data-map-edit]');
    if (state.page === 'map' && mapButton) {mapView.handleClick(mapButton); return;}
    const overviewButton = target.closest?.(
      '[data-collection-mode], [data-page-to], [data-act="toggle-collection-filters"], [data-act="toggle-collection-filter-panel"], [data-act="reset-all-collection-filters"], [data-reset-collection-tag], [data-act="collection-tag-choice"], [data-act="collection-tag-without"], [data-act="collection-storage-retry"], [data-act="collection-sort-column"], [data-act="collection-columns-default"], [data-reset-collection-filter], [data-reset-collection-flavor-axis]');
    if (overviewButton && state.page === 'home') {home.handleClick(overviewButton); return;}
    const button = /** @type {(HTMLElement|SVGElement) & {disabled?: boolean}} */ (target.closest('[data-act]'));
    if (!button || button.disabled) {
      return;
    }
    // Opening a whole wall compartment requires a double-click. Keep
    // the single click available for bottle selection and drag gestures.
    // Flaschen im Moebelmanager besitzen einen eigenen Einzel-Detail-Button;
    // nur Doppelklick auf die Fachflaeche oeffnet den Fachinhalt.
    if (button.dataset.act === 'warehouse-shelf-view' && button.classList?.contains('warehouse-wall-bay')) return;
    // A native checkbox's tentative click must not advertise a persisted
    // designation before the mutation succeeds. The existing action owns it.
    if (button.dataset.act === 'mark-purchase-evidence' && button.tagName === 'INPUT') event.preventDefault();
    if (button.tagName === 'A') {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
    }
    try {
      if (button.dataset.act === 'auth-toggle-password' && button instanceof HTMLElement) {togglePasswordVisibility(button); return;}
      if (button.dataset.act.startsWith('auth-')) {await auth.handleAction(button); return;}
      if (preparing.has(button)) return;
      const name = button.dataset.act;
      const page = state.page, selected = state.selected, session = state.auth, modal = state.modal, sessionEpoch = sessionRevision();
      preparing.add(button);
      let deferredHandler;
      try {deferredHandler = await loader.prepare(name);}
      finally {preparing.delete(button);}
      if (actionLoader && (!button.isConnected || state.page !== page || state.selected !== selected || state.auth !== session || sessionRevision() !== sessionEpoch || state.modal !== modal || button.dataset.act !== name)) return;
      if (button.closest('#site-drawer .site-nav')) setMenu(false);
      await (deferredHandler || handlers[name])?.(button);
    }
    catch (error) {
      reportLoadFailure(error);
    }
  });
  root.addEventListener('dblclick', event => {
    const target = /** @type {Element} */ (event.target);
    // A bottle in the room-wide rack opens its own details on double-click.
    // Single clicks still toggle bulk selection; the surrounding bay must
    // never interpret this as a compartment double-click.
    const bottle = /** @type {HTMLElement|SVGElement} */ (target.closest?.('.warehouse-room-wall .warehouse-bottle-symbol[data-act="warehouse-bottle-select"]'));
    if (bottle?.dataset?.id) {
      try {warehouseView.openBottlePreview(bottle.dataset.id);}
      catch (error) {toast(error.message, true);}
      return;
    }
    const shelf = /** @type {HTMLElement} */ (target.closest?.(
      '.warehouse-wall-bay[data-shelf-id], .warehouse-furniture-manager .warehouse-shelf[data-shelf-id]'));
    if (!shelf || shelf.dataset?.capacity === '0') return;
    // A bottle is independently selectable and draggable. Double-clicks
    // on bottle symbols or explicit buttons must not also open the shelf.
    const action = target.closest?.('[data-act]');
    if (action && action !== shelf) return;
    if (target.closest?.('button, a, input, select, textarea')) return;
    try {warehouseView.openShelfDetails(shelf.dataset.shelfId);}
    catch (error) {toast(error.message, true);}
  });
  root.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
    if (/** @type {Element} */ (event.target).matches?.('[data-whisky-picker-area]') && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      tastingsView?.commitCustomPreview?.();
      return;
    }
    if (tastingsView?.nudgeCustomColor?.(event)) return;
    if (!['Enter', ' '].includes(event.key)) return;
    const bay = /** @type {HTMLElement} */ (/** @type {Element} */ (event.target).closest?.('.warehouse-wall-bay[data-act="warehouse-shelf-view"]'));
    if (bay && bay.dataset?.capacity !== '0' && event.target === bay) {
      event.preventDefault();
      warehouseView.openShelfDetails(bay.dataset.shelfId);
    }
  });
  root.addEventListener('input', event => {
    const settingsForm = /** @type {HTMLElement|null} */ (/** @type {Element} */ (event.target).closest?.('#collection-settings-form, #photo-automation-form'));
    if (settingsForm) settingsForm.dataset.editDirty = 'true';
    handleFlavorRange(event);
    if (/** @type {Element} */ (event.target).matches?.('[data-flavor-detail] [data-tasting-score]'))
      tastingsView.previewRating();
  });
  root.addEventListener('change', event => {
    if (/** @type {Element} */ (event.target).matches?.(
      '[data-flavor-detail] [data-flavor-range], [data-flavor-detail] [data-tasting-note], [data-flavor-detail] [data-tasting-score], [data-flavor-detail] [data-tasting-rating-comment]')) tastingsView.commitFlavor();
    if (/** @type {Element} */ (event.target).matches?.('[data-flavor-detail] [data-tasting-date], [data-flavor-detail] [data-tasting-title]')) void tastingsView.persistMeta();
  });
  let flavorPointer = null;
  let customColorPointer = null;
  root.addEventListener('pointerdown', (/** @type {PointerEvent} */ event) => {
    const picker = /** @type {Element} */ (event.target)?.closest?.('[data-whisky-picker-area]');
    if (picker) {
      customColorPointer = event.pointerId;
      picker.setPointerCapture?.(event.pointerId);
      tastingsView.previewCustomFromPointer(event);
      return;
    }
    const hit = /** @type {Element} */ (event.target)?.closest?.('[data-flavor-hit]');
    if (!hit) return;
    flavorPointer = event.pointerId; hit.setPointerCapture?.(event.pointerId);
    setFlavorFromPointer(event);
  });
  root.addEventListener('pointermove', (/** @type {PointerEvent} */ event) => {
    if (customColorPointer === event.pointerId) tastingsView.previewCustomFromPointer(event);
    if (flavorPointer === event.pointerId) setFlavorFromPointer(event);
  });
  root.addEventListener('pointerup', (/** @type {PointerEvent} */ event) => {
    if (customColorPointer === event.pointerId) {
      customColorPointer = null;
      tastingsView.previewCustomFromPointer(event);
      tastingsView?.commitCustomPreview?.();
      return;
    }
    if (flavorPointer === event.pointerId) {
      flavorPointer = null; if (/** @type {Element} */ (event.target).closest?.('[data-flavor-detail]')) tastingsView.commitFlavor();
    }
  });
  root.addEventListener('pointercancel', (/** @type {PointerEvent} */ event) => {
    if (customColorPointer === event.pointerId) {
      customColorPointer = null; tastingsView.resetCustomPreview();
    }
    if (flavorPointer === event.pointerId) flavorPointer = null;
  });
  root.addEventListener('keyup', (/** @type {KeyboardEvent} */ event) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && /** @type {Element} */ (event.target).matches?.('[data-whisky-picker-area]'))
      tastingsView.commitCustomPreview();
  });
  /**
   * Dispatches the supported persistent forms and returns their real save outcome.
   * @param {HTMLFormElement} form Mounted form.
   * @param {boolean=} leave Guard-triggered save must not override its destination.
   * @return {Promise<boolean>} True only after successful persistence.
   */
  async function saveEditorForm(form, leave = false) {
    const event = {target: form, /** Programmatic saves have no browser default action. */
      preventDefault() {}};
    let saved;
    if (form.id === 'warehouse-form') saved = await warehouseView.submit(event);
    else if (form.id === 'backup-profile-form') saved = await backup.save(event);
    else if (form.id === 'photo-automation-form') saved = await settings.savePhotoAutomation(event);
    else if (form.id === 'collection-settings-form') saved = await settings.saveCollectionSettings(event);
    else if (form.id === 'custom-category-form') saved = await settings.saveCategoryForm(event);
    else if (form.id === 'cask-form') saved = await casks.save(form, leave);
    else if (form.id === 'distillery-form') saved = await settings.saveDistillery(event);
    else saved = await editors.handleForm(event, leave);
    return saved === true;
  }
  modal.setFormSaver?.(saveEditorForm);
  root.addEventListener('submit', event => {
    const target = /** @type {HTMLFormElement} */ (event.target);
    if (auth.handleSubmit(event)) return;
    if (target.id === 'quick-capture-join-form') {
      event.preventDefault();
      void quickCapture.join(target).catch(reportLoadFailure);
      return;
    }
    if (target.matches('#bottling-form, #bottle-form, #warehouse-form, #backup-profile-form, #photo-automation-form, #collection-settings-form, #custom-category-form, #distillery-form, #cask-form')) {
      event.preventDefault();
      const pending = modal.runFormSave ? modal.runFormSave(target) : saveEditorForm(target);
      pending.catch(error => toast(error.message, true));
      return;
    }
    if (target.id === 'new-bottle-choice-form') {
      event.preventDefault();
      try {
        editors.chooseExistingBottling(/** @type {HTMLFormElement & {elements: {bottlingId: HTMLSelectElement}}} */(target).elements.bottlingId.value);
      }
      catch (error) {toast(error.message, true);}
      return;
    }
    if (target.id === 'backup-password-form') {
      backup.setPassword(event).catch(error => toast(error.message, true));
    } else if (target.id === 'backup-unlock-zip-form') {
      backup.unlockPrepared(event).catch(error => toast(error.message, true));
    } else if (target.id === 'backup-import-zip-form') {
      backup.uploadZip(event).catch(error => toast(error.message, true));
    } else if (target.id === 'backup-apply-zip-form') {
      backup.applyZip(event).catch(error => toast(error.message, true));
    } else if (target.id === 'backup-unlock-form') {
      backup.unlock(event).catch(error => toast(error.message, true));
    } else if (target.id === 'backup-restore-form') {
      backup.submitRestore(event).catch(error => toast(error.message, true));
    } else {
      editors.handleForm(event).catch(error => toast(error.message, true));
    }
  });
  root.addEventListener('change', event => {
    const target = /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement} */ (event.target);
    if (target.matches?.('#bottling-form select[name=compositionComplete]')) {
      if (target.form) preserveManualComposition(target.form);
      return;
    }
    if (target.matches?.('#bottling-form select[name=whiskyType], #bottling-form input[name=distilleryIds]')) {
      if (target.form) suggestSingleDistilleryComposition(target.form);
      return;
    }
    if (state.page === 'map' && target.matches?.('#map-site-select, #map-all-distilleries')) {
      mapView.handleChange(target); return;
    }
    if (state.page === 'home' && target.matches?.(
      '#pagination-size, [id^=filter-], [data-collection-column], #collection-add-flavor-axis, [data-flavor-profile-status], [data-flavor-axis], [data-overview-filter]')) {home.handleChange(target); return;}
    if (target.matches?.('[data-draft-media] input[type="file"]')) {
      editors.updateDraftMediaSelection(target);
      return;
    }
    if (target.matches?.('input[data-cask-files], input[data-cask-editor-files]')) {
      void casks.handleUploadChange(event);
      return;
    }
    if (target.matches?.('#cask-form [name=kind], #cask-form [name=expected]')) {
      casks.handleFieldChange(event);
      return;
    }
    if (target.matches?.('input[data-bottle-files], input[data-bottle-photos]')) {
      if (state.page === 'quick-capture') quickCapture.handleUploadChange(event);
      else void detail.handleUploadChange(event);
      return;
    }
    if (target.matches?.('input[data-furniture-photos]')) {
      const input = /** @type {HTMLInputElement} */ (target);
      const files = [...input.files];
      input.value = '';
      warehouseView.uploadFurniturePhotos(input.dataset.furniturePhotos, files); return;
    }
    if (target.matches?.([
      '[data-flight-plan-style]', '[data-flight-plan-count]',
      '[data-flight-plan-availability]', '[data-flight-plan-focus]',
      '[name="flight-plan-unfamiliar"]', '[data-flight-plan-cask-mode]',
      '[name^="flight-cask-"]', '[data-flight-plan-cask-phase]',
      '[data-flight-plan-age-mode]', '[data-flight-plan-age-min]',
      '[data-flight-plan-age-max]', '[name="flight-plan-strict"]',
    ].join(', '))) {
      tastingsView.invalidateFlightPlan(); return;
    }
    if (['warehouse-texture-limit', 'warehouse-texture-side'].includes(target.id) || target.name === 'warehouse-texture-dynamic') {
      const key = (target.name === 'warehouse-texture-dynamic' ? target.name : target.id).replace('warehouse-texture-', '');
      const value = key === 'dynamic' ? /** @type {HTMLInputElement} */ (target).checked : Number(target.value);
      // The settings controller is loaded before its controls are mounted.
      // Persist immediately: a subsequent reload must not overtake an import.
      if (!settings.saveWarehouseRenderPreference(key, value)) toast(t('settings.warehouseRendering.saveFailed'), true);
      return;
    }
    if (target.id === 'ui-language') {
      chooseLanguage(target.value); return;
    }
    if (target.dataset.sectionSwitch === 'analytics') {
      navigate('analytics', target.value);
      return;
    }
    if (target.dataset.sectionSwitch === 'warehouse') {
      navigate('warehouse', target.value);
      return;
    }
    if (target.dataset.sectionSwitch === 'settings') {
      void import('./views/settings.js').then(async ({activateSettingsSection}) => {
        if (target.isConnected && activateSettingsSection(target.value, target.closest('.settings-page'))) {
          state.settingsSection = target.value;
          if (state.settingsSection === 'users') await auth.loadUsers();
        }
      }).catch(reportLoadFailure);
      return;
    }
    if (target.dataset.sectionSwitch === 'help') {
      void import('./views/help.js').then(({activateHelpTopic}) => {
        if (target.isConnected) activateHelpTopic(target.value, target.closest('.help-page'));
      }).catch(reportLoadFailure);
      return;
    }
    if (target.name === 'type' && /** @type {HTMLElement} */ (target.closest?.('#warehouse-form'))?.dataset.newFurniture === 'true') {
      const form = target.closest('#warehouse-form');
      const bottom = /** @type {HTMLInputElement} */ (form.querySelector('[name="elevation"]'));
      const height = /** @type {HTMLInputElement} */ (form.querySelector('[name="itemHeight"]'));
      if (bottom && height) {
        if (target.value === 'haengeregal' && Number(bottom.value) === 0 && Number(height.value) === 1.8) {
          bottom.value = '1.9'; height.value = '0.4';
        } else if (target.value !== 'haengeregal' && Number(bottom.value) === 1.9 && Number(height.value) === 0.4) {
          bottom.value = '0'; height.value = '1.8';
        }
      }
      return;
    }
    if (target.matches('.warehouse-bottle-check')) {
      warehouseView.toggleBottleSelection(target.dataset.id, /** @type {HTMLInputElement} */(target).checked); return;
    }
    if (target.id === 'warehouse-room-select') {
      warehouseView.selectRoom(target.value, state.selected === 'shelves' ? 'shelves' : 'rooms'); return;
    }
    if (target.id === 'warehouse-plan-corner') {
      if (warehouseView.selectCameraCorner(target.value)) render();
      return;
    }
    if (target.id === 'warehouse-plan-layer') {
      state.warehousePlanLevel = target.value; render(); return;
    }
    if (target.id === 'warehouse-plan-zoom') {
      state.warehousePlanZoom = [100, 150, 200].includes(Number(target.value)) ? Number(target.value) : 100; warehouseView.update3DZoom(state.warehousePlanZoom);
      return;
    }
    if (target.name === 'warehouse-find-placement') {
      warehouseView.setFinderPlacement(target.value); return;
    }
    const filter = target.dataset.analyticsFilter;
    if (filter && ['distillery', 'country', 'volumeType', 'status'].includes(filter)) {
      replaceAnalyticsFilters(state, {...state.analyticsFilters, [filter]: target.value}, render);
      return;
    }
    if (target.id === 'analytics-period') {
      state.analyticsPeriod = target.value === 'year' ? 'year' : 'month'; render(); return;
    }
    if (target.dataset.analyticsBoundary) {
      const boundary = target.dataset.analyticsBoundary;
      if (boundary === 'start' || boundary === 'end') {
        const key = boundary === 'start' ? 'analyticsStartDate' : 'analyticsEndDate';
        state[key] = readAnalyticsDate(target.value);
        render();
        return;
      }
    }
    if (target.matches('#backup-profile-form [name=provider]')) backup.toggleFields(target.form);
    if (target.id === 'scan-file') {
      scanner.scanImage(/** @type {HTMLInputElement} */(target).files?.[0]);
    }
  });
  root.addEventListener('input', event => {
    const target = /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement} */ (event.target);
    if (state.page === 'map' && target.matches?.('#map-bottling-search, #map-missing-search')) {
      mapView.handleInput(target); return;
    }
    if (state.page === 'home' && target.matches?.('[data-flavor-axis]')) {home.handleChange(target); return;}
    if (state.page === 'home' && ['search', 'filter-tag-search'].includes(target.id)) {home.handleInput(target); return;}
    if (target.id === 'warehouse-unassigned-wall-search') {
      warehouseView.setUnassignedWallSearch(target.value); return;
    }
    if (target.id === 'warehouse-search') {
      warehouseView.setFinderQuery(target.value); return;
    }
    if (target.id === 'bottling-choice-search') {
      editors.filterExistingBottlings(target.value);
    }
    if (target.id === 'category-search') {
      state.categorySearch = target.value;
      state.categoryBuiltinPage = 1;
      state.categoryCustomPage = 1;
      void import('./views/settings.js').then(({updateSettingsListPage}) => {
        updateSettingsListPage(state, 'builtin');
        updateSettingsListPage(state, 'custom');
      });
      return;
    }
    if (target.id === 'distillery-search') {
      state.distillerySearch = target.value;
      state.distilleryPage = 1;
      void import('./views/settings.js').then(({updateSettingsListPage}) => {
        updateSettingsListPage(state, 'distillery');
      });
      return;
    }
    if (target.matches('.distillery-filter')) {
      const term = target.value.trim().toLocaleLowerCase('de');
      const panel = target.parentElement;
      queryAll('.distillery-option', panel).forEach((/** @type {HTMLElement} */ label) => {
        const checked = label.querySelector('input').checked;
        label.hidden = !checked && !label.textContent.toLocaleLowerCase('de').includes(term);
      });
    }
  });
  document.addEventListener('keydown', event => {
    const target = /** @type {Element} */ (event.target);
    if (event.key === 'Escape' && isOpenNativeSelect(target)) return;
    // Sidebar buttons are native buttons: Tab and Enter/Space work without
    // special handling. ArrowUp/Down and Home/End offer fast navigation.
    if (target.matches?.('.section-nav-desktop .section-nav-item')) {
      const items = [...target.closest('.section-nav-desktop').querySelectorAll('.section-nav-item')];
      const current = items.indexOf(target);
      let next = current;
      if (event.key === 'ArrowDown') next = (current + 1) % items.length;
      else if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      if (next !== current) {
        event.preventDefault();
        /** @type {HTMLElement} */ (items[next]).click();
        /** @type {HTMLElement} */ (document.querySelector(`.section-nav-desktop .section-nav-item:nth-child(${next + 1})`))?.focus();
        return;
      }
    }
    if (event.key === 'Escape' && state.page === 'home' && !state.modal && !root.querySelector('main[inert]')) {
      const openPicker = /** @type {HTMLDetailsElement} */ (document.querySelector('[data-collection-picker][open], .collection-saved-menu[open]'));
      if (openPicker) {
        event.preventDefault();
        openPicker.open = false;
        openPicker.querySelector('summary')?.focus();
        return;
      }
      if (home.closeFilterPanel()) {event.preventDefault(); return;}
    }
    if (event.key === 'Escape' && state.modal) {
      if (modal.requestDismiss) void modal.requestDismiss();
      else modal.closeModal();
    } else if (event.key === 'Escape' && document.getElementById('site-drawer')?.hidden === false) {
      setMenu(false);
    }
    if (photoViewer.isOpen?.() && event.key === 'ArrowLeft') {
      event.preventDefault();
      photoViewer.step(-1);
    } else if (photoViewer.isOpen?.() && event.key === 'ArrowRight') {
      event.preventDefault();
      photoViewer.step(1);
    }
    // Non-button cards/brand elements also support keyboard activation.
    if (['Enter', ' '].includes(event.key) && target.matches('.whisky-card, .brand, tr.clickable[data-act], .warehouse-iso-object')
    ) {
      event.preventDefault();
      /** @type {HTMLElement} */ (target).click();
    }
  });
}
