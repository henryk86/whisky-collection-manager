import {closeIcon, deleteIcon, successIcon} from '../ui/action-icons.js';
import {readExternalFields} from './tasting-presentation.js';
import {composeMarkup} from '../ui/render-plan.js';
import {replaceElement} from '../ui/dom-renderer.js';
import {actionButton} from '../ui/buttons.js';
import {sectionHeader, headingTitle} from '../ui/headers.js';
import {t, formatNumber} from '../i18n/index.js';
import {panel} from '../ui/content.js';
import {request, editCondition} from '../api.js';
import {toast} from '../ui/notifications.js';
import {flavorChart, readFlavorProfile, displayFlavorProfile}
  from '../ui/flavor-profile.js';
import {cloneTasting, createTastingHistory} from '../domain/tasting-history.js';
import {glencairnRating, syncGlencairnRating} from '../ui/glencairn-rating.js';
import {whiskyColorSelector, whiskyCustomColorName} from '../ui/whisky-color-selector.js';
import {
  isAllowedWhiskyHex, normalizeWhiskyColor, whiskyPickerHex,
  whiskyPickerPosition
} from '../../../shared/whisky-colors.js';
import {parseTastingScore} from '../../../shared/tasting.js';
import {allStandaloneTastings} from '../../../shared/standalone-tastings.js';
import {loadTemplates} from '../ui/templates.js';
import {createTastingEditorViewModel} from './models/tastings.js';

const renderTemplate = await loadTemplates('tastings/tastings.html');

/**
 * Owns tasting editor state, history, draft creation and persisted edits.
 * @param {!Object} options Collection state and editor dependencies.
 * @return {!Object} Editor lifecycle and input actions.
 */
export function createTastingEditorController({state, shell, navigate, refresh, showModal, closeModal, presentation, closeAddChooser, editGuard}) {
  const {backLink, pageTitle, bottlingInfo, flightHint, tastingReadOnly} = presentation;
  let flavorSession = null;

  /**
   * Checks whether external applies.
   * @return {boolean} True when the current page edits an external tasting.
   */
  const isExternal = () => state.page === 'external-tasting';

  /**
   * Checks whether the editor is working with a standalone tasting.
   * @return {*} Standalone tasting records in the loaded collection.
   */
  const standalone = () => allStandaloneTastings(state.collection || {});

  /**
   * Resolves the current editor's tasting subject.
   * @return {*} Selected collection bottling, or undefined when not found.
   */
  const subject = () => state.collection?.bottlings?.find(b => b.id === state.selected);

  /**
   * Selects the tasting editor page appropriate to the subject.
   *
   * @param {boolean=} external Whether the tasting is external rather than attached to an owned bottling.
   * @return {*} Route name for the external or collection tasting editor.
   */
  const editPage = (external = isExternal()) => external ? 'external-tasting' : 'tasting';

  let externalSavePending = null;

  let externalEdit = null;

  let draftSavePending = null;

  /**
   * Finds the flavor editor section in the current tasting form.
   * @return {*} Mounted flavor-editor element, if present.
   */
  function flavorNode() {
    return globalThis.document?.querySelector?.('[data-flavor-detail]') || null;
  }

  /**
   * Reads flavor axes, tasting notes, score and other editable tasting fields from the mounted editor.
   * @return {!Object} Current tasting editor values.
   */
  function readTastingEditor() {
    const node = flavorNode();
    return {
      tastedOn: node.querySelector('[data-tasting-date]')?.value || '',
      title: node.querySelector('[data-tasting-title]')?.value || '',
      flavorProfile: readFlavorProfile(node),
      tastingNotes: Object.fromEntries(['nose', 'palate', 'finish'].map(key => [key, node.querySelector(`[data-tasting-note="${key}"]`)?.value || '',])),
      rating: parseTastingScore(node.querySelector('[data-tasting-score]')?.value),
      ratingComment: node.querySelector('[data-tasting-rating-comment]')?.value || '',
      whiskyColor: node.querySelector('[data-whisky-color]')?.dataset.whiskyColor || null,
    };
  }

  /**
   * Updates tasting buttons for tastings.
   */
  function updateTastingButtons() {
    const node = flavorNode();
    if (!node || !flavorSession) return;
    const undo = node.querySelector('[data-act="flavor-detail-undo"]');
    const redo = node.querySelector('[data-act="flavor-detail-redo"]');
    if (undo) undo.disabled = !flavorSession.history.canUndo;
    if (redo) redo.disabled = !flavorSession.history.canRedo;
    const missing = node.querySelector('[data-flavor-missing]');
    if (missing) missing.hidden = Boolean(flavorSession.history.value.flavorProfile);
    const clearRating = node.querySelector('[data-act="tasting-rating-clear"]');
    if (clearRating) clearRating.disabled = flavorSession.history.value.rating == null;
    const clearColor = node.querySelector('[data-act="tasting-color-clear"]');
    const clearFlavor = node.querySelector('[data-act="tasting-flavor-clear"]');
    if (clearFlavor) clearFlavor.disabled = !flavorSession.history.value.flavorProfile;
    if (clearColor) clearColor.disabled = !flavorSession.history.value.whiskyColor;
  }

  /**
   * Restores the tasting controls and visualizations from the active history snapshot.
   */
  function redrawTasting() {
    const node = flavorNode();
    if (!node || !flavorSession) return;
    const value = flavorSession.history.value;
    displayFlavorProfile(node, value.flavorProfile);
    const date = node.querySelector('[data-tasting-date]');
    const title = node.querySelector('[data-tasting-title]');
    if (date) date.value = value.tastedOn;
    if (title) title.value = value.title;
    for (const key of ['nose', 'palate', 'finish']) {
      const input = node.querySelector(`[data-tasting-note="${key}"]`);
      if (input) input.value = value.tastingNotes[key];
    }
    const ratingComment = node.querySelector('[data-tasting-rating-comment]');
    if (ratingComment) ratingComment.value = value.ratingComment;
    const rating = node.querySelector('[data-tasting-rating]');
    if (rating) replaceElement(rating, glencairnRating(value.rating));
    const color = node.querySelector('[data-whisky-color]');
    if (color) replaceElement(color, whiskyColorSelector(value.whiskyColor));
    updateTastingButtons();
  }

  /**
   * Validates and records the mounted editor values in the local history.
   * @return {boolean} Whether the edit could be committed; false on invalid input.
   */
  function commitTasting() {
    if (!flavorSession?.editing) return true;
    const node = flavorNode();
    if (!node || !flavorSession) return;
    let value;
    const score = node.querySelector('[data-tasting-score]');
    try {value = readTastingEditor();}
    catch {
      if (score) {
        score.setCustomValidity(t('tasting.ratingInvalid'));
        const error = node.querySelector('#tasting-score-error');
        if (error) error.textContent = t('tasting.ratingInvalid');
        score.setAttribute('aria-invalid', 'true');
      }
      return false;
    }
    if (score) {
      score.setCustomValidity(''); score.removeAttribute('aria-invalid');
      const error = node.querySelector('#tasting-score-error');
      if (error) error.textContent = '';
    }
    if (flavorSession.history.record(value)) {
      syncGlencairnRating(node.querySelector('[data-tasting-rating]'), value.rating);
      // Do not replace focused form controls while a blur/change event fires.
      // This also prevents the browser from losing a pending glass-button
      // click.
      updateTastingButtons();
    }
    return true;
  }

  /**
   * Previews a valid numeric tasting score in the Glencairn rating widget without saving it.
   */
  function previewRating() {
    const widget = flavorNode()?.querySelector('[data-tasting-rating]');
    if (!widget) return;
    try {
      syncGlencairnRating(widget, parseTastingScore(widget.querySelector('[data-tasting-score]')?.value));
    }
    catch {
      // Leave the last valid preview intact until the input is corrected.
    }
  }

  /**
   * Sets the selected tasting score in the editor and commits the change.
   *
   * @param {*} value Value to process.
   */
  function chooseRating(value) {
    if (!flavorSession?.editing) return;
    const node = flavorNode()?.querySelector('[data-tasting-rating]');
    if (!node) return;
    node.dataset.ratingValue = value == null ? '' : String(value);
    const input = node.querySelector('[data-tasting-score]');
    if (input) input.value = value == null ? '' : formatNumber(value, {useGrouping: false});
    commitTasting();
    redrawTasting();
    const selector = value == null ? '[data-act="tasting-rating-clear"]' : `[data-rating-points="${value}"]`;
    flavorNode()?.querySelector(selector)?.focus?.();
  }

  /**
   * Update the preview during pointer movement without saving every intermediate
   * colour.
   *
   * @param {*} hex Custom whisky color to preview in the editor.
   * @param {number} x Horizontal coordinate in the current coordinate system.
   * @param {number} y Vertical coordinate in the current coordinate system.
   */
  function previewCustomColor(hex, x, y) {
    if (!flavorSession?.editing || !isAllowedWhiskyHex(hex)) return;
    const color = flavorNode()?.querySelector('.whisky-custom-row');
    if (!color) return;
    color.classList.add('is-previewing');
    const position = x == null || y == null ? whiskyPickerPosition(hex) : {x, y};
    const picker = color.querySelector('[data-whisky-picker-area]');
    if (picker) {
      picker.style.setProperty('--picker-x', `${(position.x * 100).toFixed(1)}%`);
      picker.style.setProperty('--picker-y', `${(position.y * 100).toFixed(1)}%`);
      picker.dataset.pickerX = String(position.x);
      picker.dataset.pickerY = String(position.y);
    }
    const liquid = color.querySelector('.whisky-custom-preview .glencairn-liquid');
    if (liquid) liquid.style.fill = hex;
    const input = color.querySelector('[data-whisky-custom-hex]');
    if (input) input.value = hex.toUpperCase();
    const label = color.querySelector('[data-whisky-custom-name]');
    if (label) {
      const name = whiskyCustomColorName(hex);
      if (label.textContent !== name) label.textContent = name;
    }
  }

  /**
   * Converts a pointer position in the custom-color picker to a live color preview.
   *
   * @param {!MouseEvent} event Event that triggered this operation.
   */
  function previewCustomFromPointer(event) {
    if (!flavorSession?.editing) return;
    const picker = /** @type {Element} */ (event.target).closest?.('[data-whisky-picker-area]');
    if (!picker) return;
    const rect = picker.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    previewCustomColor(whiskyPickerHex(x, y), x, y);
  }

  /**
   * Arrow keys are a keyboard-accessible alternative to dragging the
   * two-dimensional picker.
   *
   * @param {!KeyboardEvent} event Event that triggered the handler.
   * @return {boolean} True when the key event was handled by the custom-color picker.
   */
  function nudgeCustomColor(event) {
    if (!flavorSession?.editing || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return false;
    const picker = /** @type {HTMLElement} */ (/** @type {Element} */ (event.target).closest?.('[data-whisky-picker-area]'));
    if (!picker) return false;
    event.preventDefault();
    const input = flavorNode()?.querySelector('[data-whisky-custom-hex]');
    const current = isAllowedWhiskyHex(input?.value) ? input.value : whiskyPickerHex(0.65, 0.48);
    const position = whiskyPickerPosition(current);
    const x = Number(picker.dataset.pickerX ?? position.x);
    const y = Number(picker.dataset.pickerY ?? position.y);
    const delta = event.shiftKey ? 0.10 : 0.02;
    const nx = Math.max(0, Math.min(1, x + (event.key === 'ArrowRight' ? delta : event.key === 'ArrowLeft' ? -delta : 0)));
    const ny = Math.max(0, Math.min(1, y + (event.key === 'ArrowDown' ? delta : event.key === 'ArrowUp' ? -delta : 0)));
    previewCustomColor(whiskyPickerHex(nx, ny), nx, ny);
    return true;
  }

  /**
   * Validate the internal HEX draft; the same restriction is enforced during API
   * normalization.
   *
   * @param {*} raw Untrusted custom color input to normalize and validate before selecting.
   * @return {boolean} True when the custom hex color passed validation and was applied.
   */
  function chooseCustomHex(raw) {
    if (!flavorSession?.editing) return false;
    let value;
    try {value = normalizeWhiskyColor(`custom:${String(raw).trim()}`);}
    catch {return false;}
    chooseColor(value);
    return true;
  }

  /**
   * Commits the currently previewed custom whisky color when a hex value is present.
   * @return {boolean} Whether the custom color could be applied.
   */
  function commitCustomPreview() {
    const hex = flavorNode()?.querySelector('[data-whisky-custom-hex]')?.value;
    return hex ? chooseCustomHex(hex) : false;
  }

  /**
   * Removes or resets custom preview.
   */
  function resetCustomPreview() {redrawTasting();}

  /**
   * Discard the custom draft itself, not only its visible HEX label.
   *
   * @param {!Element} node DOM or syntax node to process.
   */
  function clearCustomDraft(node) {
    const row = node.querySelector('.whisky-custom-row');
    if (!row) return;
    const hex = /** @type {HTMLInputElement} */ (row.querySelector('[data-whisky-custom-hex]'));
    if (hex) {
      hex.value = '';
      hex.defaultValue = '';
    }
    const label = row.querySelector('[data-whisky-custom-name]');
    if (label) label.textContent = '';
    const liquid = /** @type {HTMLElement|SVGElement} */ (row.querySelector('.whisky-custom-preview .glencairn-liquid'));
    if (liquid) liquid.style.fill = 'transparent';
    const picker = /** @type {HTMLElement} */ (row.querySelector('[data-whisky-picker-area]'));
    if (picker) {
      picker.style.removeProperty('--picker-x');
      picker.style.removeProperty('--picker-y');
      delete picker.dataset.pickerX;
      delete picker.dataset.pickerY;
    }
    row.classList.remove('is-selected', 'is-previewing');
  }

  /**
   * Applies a fixed or custom whisky-color selection, clearing obsolete custom values.
   *
   * @param {*} value Value to process.
   */
  function chooseColor(value) {
    if (!flavorSession?.editing) return;
    const node = flavorNode()?.querySelector('[data-whisky-color]');
    if (!node) return;
    // Fixed colours (and clear) discard the previous custom HEX entirely.
    if (!value || !value.startsWith('custom:')) clearCustomDraft(node);
    node.dataset.whiskyColor = value || '';
    commitTasting();
    redrawTasting();
    const selector = value?.startsWith('custom:') ?
      '[data-whisky-picker-area]' :
      (value ? `[data-color-key="${value}"]` : '[data-act="tasting-color-clear"]');
    flavorNode()?.querySelector(selector)?.focus?.({preventScroll: true});
  }

  /**
   * Removes or resets flavor.
   */
  function clearFlavor() {
    if (!flavorSession?.editing) return;
    if (!flavorSession || !flavorSession.history.value.flavorProfile) return;
    if (flavorSession.history.record({
      ...flavorSession.history.value, flavorProfile: null,
    })) {
      redrawTasting();
      flavorNode()?.querySelector('[data-act="tasting-flavor-clear"]')?.focus?.();
    }
  }

  /**
   * Moves the flavor editing history to the adjacent available snapshot.
   *
   * @param {*} direction Direction used for traversal or movement.
   */
  function stepFlavor(direction) {
    if (!flavorSession?.editing) return;
    const changed = direction < 0 ? flavorSession.history.undo() : flavorSession.history.redo();
    if (changed) redrawTasting();
  }

  /**
   * Resolves the active tasting or draft, retaining a mounted local editor during background refresh.
   * @param {boolean=} force Explicit editor transition rather than a background refresh.
   */
  function editor(force = false) {
    if (!force && sessionActive() && flavorNode() && (flavorSession.editing || externalEdit)) return;
    // Returning from a tasting should show the compact flight list, not the
    // expanded add form.
    if (state.flightId) closeAddChooser();
    const {external, record, bottling, draft, existing, value, flightBack, backAction, backLabel, redirect} = createTastingEditorViewModel(state);
    if (redirect) {
      navigate(redirect.page, redirect.selected, {replace: true}); return;
    }
    const id = existing?.id || 'new';
    if (!flavorSession || flavorSession.id !== id || flavorSession.bottlingId !== (bottling.id || id) ||
      flavorSession.external !== external) {
      flavorSession = {
        id,
        bottlingId: bottling.id || id,
        draft,
        external,
        editing: draft,
        history: createTastingHistory(value),
        original: cloneTasting(value),
        revision: existing?.editRevision,
      };
      externalEdit = null;
    }
    if (!draft && !flavorSession.editing) {
      if (flavorSession.revision !== existing?.editRevision) {
        flavorSession.revision = existing?.editRevision;
        flavorSession.history = createTastingHistory(value);
        flavorSession.original = cloneTasting(value);
      }
      shell(renderTemplate('analyticsPage5', {
        backLink: backLink(backAction, backLabel),
        pageTitle: pageTitle(t('tastings.editorViewTitle'), t('tastings.editorViewIntro')),
        bottlingInfo: bottlingInfo(bottling, external, false),
        tastingReadOnly: tastingReadOnly(value),
      }));
      return;
    }
    shell(renderTemplate('analyticsPage6', {
      backLink: backLink(backAction, backLabel),
      pageTitle: pageTitle(
        draft ? t('tastings.editorCreateTitle') : t('tastings.editorEditTitle'),
        draft ? t('tastings.editorCreateIntro') : t('tastings.editorEditIntro')
      ),
      id: bottling?.id || record?.id || 'new',
      title: t('flavor.title'),
      bottlingInfo: bottlingInfo(bottling, external, draft),
      existing: existing ? flightHint(existing) : (flightBack ? renderTemplate('tastingFlightContext', {newInFlight: t('tastingFlights.newInFlight'), }) : ''),
      date: t('tastings.date'),
      tastedOn: flavorSession.history.value.tastedOn,
      nameOptional: t('tastings.nameOptional'),
      value: flavorSession.history.value.title,
      titlePlaceholder: t('tastings.titlePlaceholder'),
      undo: t('flavor.undo'),
      ariaLabel: t('flavor.undo'),
      disabledAttributes: flavorSession.history.canUndo ? {} : {"disabled": true},
      redo: t('flavor.redo'),
      redoLabel: t('flavor.redo'),
      canRedo: flavorSession.history.canRedo ? {} : {"disabled": true},
      draft: draft ? '' :
        renderTemplate('tastingEditDone', {
          saveButton: actionButton({icon: successIcon, label: t('common.actions.save'), action: 'tasting-edit-done', variant: 'primary'}),
          cancelButton: actionButton({icon: closeIcon, label: t('common.actions.cancel'), action: 'tasting-edit-cancel'}),
          tastingDeleteButton: actionButton({icon: deleteIcon, action: 'tasting-delete', variant: 'destructive', label: t('common.actions.delete'), data: {'tasting-id': value.id}}),
        }),
      colorHeading: sectionHeader({
        title: t('tasting.colorHeading'),
        layout: 'tasting-panel-heading',
        actionsBare: true,
        actions:
          actionButton({icon: closeIcon, action: 'tasting-color-clear', label: t('tasting.colorClear'), disabled: !(flavorSession.history.value.whiskyColor)}),
      }),
      whiskyColorSelector: whiskyColorSelector(flavorSession.history.value.whiskyColor),
      flavorHeading: sectionHeader({
        title: t('flavor.title'),
        layout: 'tasting-panel-heading',
        actionsBare: true,
        actions:
          actionButton({icon: closeIcon, action: 'tasting-flavor-clear', label: t('tastings.clearRadar'), disabled: !(flavorSession.history.value.flavorProfile)}),
      }),
      hiddenAttributes: flavorSession.history.value.flavorProfile ? {"hidden": true} : {},
      notRecorded: t('flavor.notRecorded'),
      flavorChart: flavorChart(flavorSession.history.value.flavorProfile, {editable: true}),
      headingTitle: headingTitle({title: t('tasting.notes'), }),
      content: composeMarkup(['nose', 'palate', 'finish'].map(key => renderTemplate('editorLabel', {
        t: t(`forms.bottling.${key}`),
        key: key,
        tastingNotes: flavorSession.history.value.tastingNotes[key],
      }))),
      ratingHeading: sectionHeader({
        title: t('tasting.overallRating'),
        layout: 'tasting-panel-heading',
        actionsBare: true,
        actions:
          actionButton({icon: closeIcon, action: 'tasting-rating-clear', label: t('tasting.clearRating'), disabled: flavorSession.history.value.rating == null}),
      }),
      glencairnRating: glencairnRating(flavorSession.history.value.rating),
      ratingComment: t('tasting.ratingComment'),
      ratingCommentValue: flavorSession.history.value.ratingComment,
      actions: draft ? renderTemplate('actions2', {
        cancelButton: actionButton({icon: closeIcon, label: t('common.actions.cancel'), action: 'tasting-edit-cancel'}),
        tastingCreateButton: actionButton({
          icon: successIcon,
          label: t('tastings.save'),
          action: 'tasting-create',
          variant: 'primary',
        }),
      }) : '',
    }));
  }

  /**
   * Returns the route of the active editor for identity checks and guarded exits.
   * @return {boolean} True if the current session still owns the mounted route.
   */
  function sessionActive() {
    const session = flavorSession;
    return Boolean(session && state.page === editPage(session.external) &&
      (session.external ? state.selected === session.id : state.selected === session.bottlingId && state.tastingId === session.id));
  }

  /**
   * Reads current inputs as well as history so focused, invalid and uncommitted
   * text is not lost when navigation is attempted.
   * @return {boolean} Whether the active tasting differs from its original snapshot.
   */
  function tastingDirty() {
    if (!sessionActive() || !flavorSession.editing || flavorSession.committed) return false;
    const node = flavorNode();
    if (!node) return flavorSession.history.isDirty;
    try {
      const current = readTastingEditor();
      if (JSON.stringify(cloneTasting(current)) !== JSON.stringify(flavorSession.original)) return true;
      if (flavorSession.draft && flavorSession.external) return externalDirty(node.querySelector('[data-external-edit]'));
      return false;
    } catch {return true;}
  }

  /**
   * Checks whether external metadata inputs differ from their rendered baseline.
   * @param {?Element} fields Mounted external metadata editor.
   * @return {boolean} Whether any external field has changed.
   */
  function externalDirty(fields) {
    return Boolean(fields && [...fields.querySelectorAll('[data-external-field]')].some(control => {
      const input = /** @type {HTMLInputElement} */ (control);
      return input.value !== input.defaultValue;
    }));
  }

  /**
   * Updates the cached record only after the server has confirmed the write.
   * @param {!Object} session Active editing session.
   * @param {!Object} updated Confirmed tasting record.
   */
  function publishTasting(session, updated) {
    session.revision = updated.editRevision;
    const item = session.external ? state.collection?.externalTastings?.find(t => t.id === session.id) :
      state.collection?.bottlings?.find(b => b.id === session.bottlingId)?.tastings?.find(t => t.id === session.id);
    if (item) Object.assign(item, updated);
  }

  /**
   * Commits a new tasting once, retaining the existing atomic flight creation
   * endpoint. The original navigation target wins when a guarded exit is pending.
   * @param {boolean=} leave True when called by the leave guard.
   * @return {Promise<boolean>} True after confirmed creation (even if refresh fails).
   */
  async function saveDraft(leave = false) {
    if (draftSavePending) return draftSavePending;
    const session = flavorSession;
    if (!session?.draft || session.committed || !commitTasting()) return false;
    const node = flavorNode();
    const date = node?.querySelector('[data-tasting-date]');
    if (!date?.reportValidity()) return false;
    let externalBottling;
    try {externalBottling = session.external ? readExternalFields(node) : null;}
    catch (error) {toast(error.message, true); return false;}
    if (session.external && !externalBottling) return false;
    const flightId = state.flightId;
    const auth = state.auth;
    const save = withDisabledEditor(node, async () => {
      const data = {...session.history.value,
        ...(session.external ? {bottling: externalBottling} : flightId ? {bottlingId: session.bottlingId} : {})};
      let response;
      try {
        response = await request(flightId ? `/api/tasting-flights/${encodeURIComponent(flightId)}/tastings` :
          (session.external ? '/api/external-tastings' : `/api/bottlings/${encodeURIComponent(session.bottlingId)}/tastings`),
          {method: 'POST', body: JSON.stringify(data)});
      } catch (error) {toast(error.message, true); return false;}
      session.committed = true;
      session.created = flightId ? response.record : response;
      try {await refresh('collection');}
      catch {toast(t('ui.errors.savedButRefreshFailed'), true);}
      return true;
    });
    draftSavePending = save;
    let saved;
    try {saved = await save;}
    finally {if (draftSavePending === save) draftSavePending = null;}
    if (saved && state.auth === auth && session === flavorSession && sessionActive() && !leave && !editGuard?.isLeaving()) {
      navigate(editPage(session.external), session.external ? session.created.id : session.bottlingId,
        {tastingId: session.external ? null : session.created.id, flightId, replace: true});
    }
    return saved;
  }

  /**
   * Disables editor controls during a single asynchronous save, restoring only
   * previously enabled controls on completion.
   * @param {!Element} node Mounted tasting detail.
   * @param {() => Promise<boolean>} task Mutation and publication callback.
   * @return {Promise<boolean>} Result of the mutation.
   */
  async function withDisabledEditor(node, task) {
    const page = node.closest('.tasting-child-page');
    const controls = [.../** @type {NodeListOf<HTMLButtonElement|HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>} */ (page.querySelectorAll('button, input, textarea, select'))];
    const enabled = controls.filter(control => !control.disabled);
    enabled.forEach(control => {control.disabled = true;});
    page.setAttribute('aria-busy', 'true');
    try {return await task();}
    finally {
      page.removeAttribute('aria-busy');
      enabled.forEach(control => {if (control.isConnected) control.disabled = false;});
      updateTastingButtons();
    }
  }

  /** Records date/title changes in the same local history as sensory values. */
  function persistMeta() {commitTasting();}

  /** Opens a fresh edit session with the revision of the displayed record. */
  async function startEditing() {
    if (!flavorSession || flavorSession.draft) return;
    if (externalEdit && !(await cancelExternalEdit())) return;
    const {value, existing} = createTastingEditorViewModel(state);
    flavorSession.history = createTastingHistory(value);
    flavorSession.original = cloneTasting(value);
    flavorSession.revision = existing?.editRevision;
    flavorSession.editing = true;
    editor(true);
    flavorNode()?.querySelector('[data-tasting-date]')?.focus?.();
  }

  /**
   * Saves the complete local history snapshot with the original revision.
   * @return {Promise<boolean>} True only on a confirmed save or unchanged exit.
   */
  async function finishEditing() {
    if (draftSavePending) return draftSavePending;
    const session = flavorSession;
    if (!session?.editing || session.draft || !commitTasting()) return false;
    const node = flavorNode();
    if (!node.querySelector('[data-tasting-date]')?.reportValidity()) return false;
    if (!tastingDirty()) {discardTasting(); return true;}
    const auth = state.auth;
    const task = withDisabledEditor(node, async () => {
      let updated;
      try {
        updated = await request(session.external ? `/api/external-tastings/${encodeURIComponent(session.id)}` :
          `/api/bottlings/${encodeURIComponent(session.bottlingId)}/tastings/${encodeURIComponent(session.id)}`,
        {method: 'PATCH', body: JSON.stringify(session.history.value), headers: editCondition(session.revision)});
      } catch (error) {toast(error.message, true); return false;}
      if (state.auth !== auth || session !== flavorSession || !sessionActive()) return true;
      publishTasting(session, updated);
      session.original = cloneTasting(updated);
      session.history = createTastingHistory(updated);
      session.editing = false;
      try {editor(true); flavorNode()?.querySelector('[data-act="tasting-edit-start"]')?.focus?.();}
      catch {toast(t('ui.errors.savedButRefreshFailed'), true);}
      return true;
    });
    draftSavePending = task;
    try {return await task;}
    finally {if (draftSavePending === task) draftSavePending = null;}
  }

  /** Restores the original saved tasting; no server write is made. */
  function discardTasting() {
    if (!flavorSession) return;
    if (flavorSession.draft) {flavorSession = null; return;}
    flavorSession.editing = false;
    flavorSession.history = createTastingHistory(flavorSession.original);
    editor(true);
  }

  /**
   * Provides the active tasting or external metadata editor to the navigation guard.
   * @return {import('../ui/edit-guard.js').EditParticipant|null} Current editor, if any.
   */
  function activeEditor() {
    if (!sessionActive()) return null;
    if (externalEdit) return externalParticipant();
    if (!draftSavePending && (!flavorSession.editing || flavorSession.committed)) return null;
    return {isDirty: tastingDirty,
      /**
       * Exposes the current POST or PATCH so navigation does not race it.
       * @return {Promise<boolean>|null} In-flight save.
       */
      pending: () => draftSavePending,
      save: flavorSession.draft ? () => saveDraft(true) : finishEditing, discard: discardTasting};
  }

  /**
   * Requests cancellation with the common save/discard/continue dialog.
   * @return {Promise<boolean>} True if the editor was left.
   */
  async function cancelEditing() {
    const session = flavorSession;
    if (!session?.editing) return true;
    const participant = activeEditor();
    if (editGuard && !(await editGuard.authorize(participant))) return false;
    if (session.draft) {
      const {flightBack, external, bottling} = createTastingEditorViewModel(state);
      flavorSession = null;
      navigate(flightBack ? 'tasting-flight' : external ? 'tastings-home' : 'tastings', flightBack ? state.flightId : external ? null : bottling.id);
    } else if (session.editing) discardTasting();
    return true;
  }

  /**
   * Renders external edit in the current view.
   *
   * @param {boolean} editing Whether the external tasting fields should be editable.
   */
  async function showExternalEdit(editing) {
    if (!flavorSession?.external || flavorSession.draft) return;
    if (editing && flavorSession.editing) {
      if (editGuard && !(await editGuard.authorize(activeEditor()))) return;
      if (flavorSession.editing) discardTasting();
    }
    const panel = flavorNode()?.querySelector('.tasting-bottling-info');
    const read = panel?.querySelector('[data-external-read]');
    const form = panel?.querySelector('[data-external-edit]');
    if (!read || !form) return;
    read.hidden = editing;
    form.hidden = !editing;
    if (editing) externalEdit = {revision: flavorSession.revision};
    else externalEdit = null;
    if (editing) form.querySelector('[data-external-field="name"]')?.focus?.();
  }

  /**
   * Restores saved external-bottling fields and exits their edit mode.
   */
  function discardExternalEdit() {
    const record = standalone().find(item => item.id === flavorSession?.id);
    const panel = flavorNode()?.querySelector('.tasting-bottling-info');
    if (record && panel) {
      for (const key of ['name', 'subtitle', 'distillery', 'bottler', 'ageYears', 'abv',
        'releaseYear']) {
        const input = panel.querySelector(`[data-external-field="${key}"]`);
        if (input) input.value = String(record.bottling?.[key] ?? '');
      }
    }
    void showExternalEdit(false);
  }

  /**
   * Provides the independently edited external metadata to the shared guard.
   * @return {import('../ui/edit-guard.js').EditParticipant} External metadata participant.
   */
  function externalParticipant() {
    return {
      /**
       * Compares external fields with their original controls.
       * @return {boolean} Whether any standalone metadata changed.
       */
      isDirty: () => externalDirty(flavorNode()?.querySelector('[data-external-edit]')),
      /**
       * Exposes an existing external metadata save to prevent duplicate writes.
       * @return {Promise<boolean>|null} In-flight external metadata save.
       */
      pending: () => externalSavePending,
      save: persistExternalDetails,
      discard: discardExternalEdit,
    };
  }

  /**
   * Cancels standalone metadata editing only after its leave decision.
   * @return {Promise<boolean>} Whether the editor was closed.
   */
  async function cancelExternalEdit() {
    if (!externalEdit) return true;
    if (editGuard && !(await editGuard.authorize(externalParticipant()))) return false;
    if (externalEdit) discardExternalEdit();
    return true;
  }

  /**
   * Saves standalone metadata with its own captured revision and leaves the
   * sensory draft untouched.
   * @return {Promise<boolean>} True on a confirmed save or unchanged exit.
   */
  async function persistExternalDetails() {
    if (externalSavePending) return externalSavePending;
    const session = flavorSession;
    if (!session?.external || session.draft || !externalEdit) return false;
    const node = flavorNode();
    let fields;
    try {fields = readExternalFields(node);}
    catch (error) {toast(error.message, true); return false;}
    if (!fields) return false;
    if (!externalDirty(node.querySelector('[data-external-edit]'))) {discardExternalEdit(); return true;}
    const revision = externalEdit.revision;
    const auth = state.auth;
    const task = withDisabledEditor(node, async () => {
      let updated;
      try {
        updated = await request(`/api/external-tastings/${encodeURIComponent(session.id)}`,
          {method: 'PATCH', body: JSON.stringify({bottling: fields}), headers: editCondition(revision)});
      } catch (error) {toast(error.message, true); return false;}
      if (state.auth !== auth || session !== flavorSession || !sessionActive()) return true;
      publishTasting(session, updated);
      externalEdit = null;
      try {editor(true);}
      catch {toast(t('ui.errors.savedButRefreshFailed'), true);}
      return true;
    });
    externalSavePending = task;
    try {return await task;}
    finally {if (externalSavePending === task) externalSavePending = null;}
  }

  /**
   * Renders assign dialog for tastings.
   */
  async function showAssignDialog() {
    const session = flavorSession;
    if (!session?.external || session.draft) return;
    const participant = activeEditor();
    if (participant && editGuard && !(await editGuard.authorize(participant))) return;
    if (externalEdit) discardExternalEdit();
    if (session.editing) discardTasting();
    const owned = [...(state.collection?.bottlings || [])].sort((a, b) => (a.fullName ?? a.name).localeCompare(b.fullName ?? b.name));
    if (!owned.length) {
      toast(t('tastings.assignNoBottlings'), true);
      return;
    }
    const options = composeMarkup(owned.map(b =>
      renderTemplate('optionsOption', {
        id: b.id,
        name: b.fullName ?? b.name,
      })));
    showModal(
      t('tastings.assignToCollection'),
      renderTemplate('showAssignDialogP', {
        assignExplanation: t('tastings.assignExplanation'),
        chooseBottling: t('tastings.chooseBottling'),
        options: options,
        closeModalButton: actionButton({
          icon: closeIcon,
          label: t('common.actions.cancel'),
          action: 'close-modal',
        }),
        tastingExternalAssignConfirmButton: actionButton({
          icon: successIcon,
          label: t('tastings.assignToCollection'),
          action: 'tasting-external-assign-confirm',
          variant: 'primary',
        }),
      }),
      false
    );
  }

  /**
   * Validates the selected collection bottling and assigns the external tasting to it.
   * @return {!Promise<*>} Completion of assigning the external tasting and refreshing the collection.
   */
  async function assignExternalToBottling() {
    const session = flavorSession;
    if (!session?.external || session.draft) return;
    const select = /** @type {HTMLSelectElement} */ (document.querySelector('[data-tasting-assign-target]'));
    if (!select?.checkValidity()) {select?.reportValidity(); return;}
    const bottlingId = select.value;
    if (!(state.collection?.bottlings || []).some(b => b.id === bottlingId)) return;
    if (session !== flavorSession || session.editing || externalEdit) return;
    const confirmButton = /** @type {HTMLButtonElement} */ (document.querySelector('[data-act="tasting-external-assign-confirm"]'));
    if (confirmButton) confirmButton.disabled = true;
    try {
      const result = await request(
        `/api/external-tastings/${encodeURIComponent(session.id)}/assign`,
        {
          method: 'POST', body: JSON.stringify({bottlingId}),
        }
      );
      closeModal();
      // Refresh while on the overview, so the removed external URL cannot
      // redirect.
      state.page = 'tastings-home';
      await refresh('collection');
      navigate('tasting', result.bottlingId, {tastingId: result.tastingId, replace: true});
    } catch (error) {
      toast(error.message, true);
      if (confirmButton?.isConnected) confirmButton.disabled = false;
    }
  }

  /** Discards the local edit session when navigating to an index or flight. */
  function resetEditor() {flavorSession = null; externalEdit = null;}
  return {editor, saveDraft, persistMeta, commitTasting, chooseRating, previewRating, chooseColor, chooseCustomHex, commitCustomPreview, previewCustomColor, previewCustomFromPointer, nudgeCustomColor, resetCustomPreview, clearFlavor, showAssignDialog, assignExternalToBottling, startEditing, finishEditing, cancelEditing, activeEditor, showExternalEdit, cancelExternalEdit, persistExternalDetails, stepFlavor, subject, resetEditor};
}
