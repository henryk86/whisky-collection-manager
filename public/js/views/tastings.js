import {bindFlightSorting} from '../features/flight-order.js';
import {createTastingEditorController} from './tasting-editor-controller.js';
import {createTastingFlightController} from './tasting-flight-controller.js';
import {createTastingPresentation} from './tasting-presentation.js';
import {createTastingIndexViewModel, createTastingListViewModel} from './models/tastings.js';
import {composeMarkup} from '../ui/render-plan.js';

import {actionButton} from '../ui/buttons.js';

import {sectionHeader, pageHeader} from '../ui/headers.js';
import {t} from '../i18n/index.js';


import {newBottlingIcon} from '../ui/action-icons.js';

import {loadTemplates} from '../ui/templates.js';

const renderTemplate = await loadTemplates('tastings/tastings.html');

/**
 * Tasting list and single-record editor; no migration of earlier bottling
 * notes.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Tasting and flight rendering, editor and navigation operations.
 */
export function createTastingsView({
  state,
  root,
  selectors,
  shell,
  navigate,
  refresh,
  showModal,
  closeModal,
  confirm: confirmModal, mountContent, mountAppend, editGuard, registerEditor
}) {
  let createChoiceOpen = false;

  const presentation = createTastingPresentation({state, selectors});
  const {backLink, pageTitle, bottlingInfo, tastingRow} = presentation;
  const editorController = createTastingEditorController({
    state, shell, navigate, refresh, showModal, closeModal, presentation, editGuard,
    /** Closes the flight member chooser before editing a tasting. */
    closeAddChooser: () => {flightController.closeAddChooser();},
  });
  const flightController = createTastingFlightController({
    state, selectors, shell, navigate, refresh, showModal, closeModal, confirmModal, presentation,
    resetEditor: editorController.resetEditor, mountContent, mountAppend, editGuard, registerEditor,
  });
  const {editor, saveDraft, persistMeta, commitTasting, chooseRating, previewRating, chooseColor, chooseCustomHex, commitCustomPreview, previewCustomColor, previewCustomFromPointer, nudgeCustomColor, resetCustomPreview, clearFlavor, showAssignDialog, assignExternalToBottling, startEditing, finishEditing, cancelEditing, activeEditor, showExternalEdit, cancelExternalEdit, persistExternalDetails, stepFlavor, subject, resetEditor} = editorController;
  const {homeFlights, flight, startFlight, openPlannedFlight, showFlightPlanningHelp, generateFlightPlan, invalidateFlightPlan, resetFlightCaskSelection, createPlannedFlight, changePlannedMember, transitionPlannedFlight, createFlight, saveFlight, deleteFlight, moveFlightMember, reorderFlightMember, attachFlightMember, detachFlightMember, toggleFlightEdit, toggleFlightAdd} = flightController;
  if (root) bindFlightSorting(root, (from, to, after) => reorderFlightMember(from, to, after));

  /**
   * Orders the home records using the configured comparison.
   */
  function home() {
    // Returning to an index ends any prior edit session. Reopening is always
    // read-only.
    resetEditor();
    const {owned, entries} = createTastingIndexViewModel(state);
    shell(renderTemplate('analyticsPage3', {
      pageHeader: pageHeader({
        title: t('tastings.homeTitle'),
        eyebrow: t('tastings.homeEyebrow'),
        intro: t('tastings.homeIntro'),
        className: 'analytics-page-heading',
      }),
      homeFlights: homeFlights(),
      sectionHeader: sectionHeader({
        title: t('tastings.entries'),
        layout: 'tasting-panel-heading',
        className: 'ds-heading-actions-stack-mobile',
        actionsBare: true,
        actions:
          actionButton({action: 'tastings-start-choice', variant: 'primary', icon: newBottlingIcon, label: t('tastings.add'), wrapLabel: true}),
      }),
      tastingCreateChooser: createChoiceOpen ?
        renderTemplate('tastingCreateChooser', {
          chooseBottling: t('tastings.chooseBottling'),
          owned: composeMarkup(owned.map(b =>
            renderTemplate('homeOption', {
              id: b.id,
              name: b.fullName ?? b.name,
            }))),
          tastingsStartExternalButton: actionButton({
            icon: newBottlingIcon,
            label: t('tastings.outsideCollection'),
            action: 'tastings-start-external',
          }),
          tastingsStartOwnedButton: actionButton({icon: newBottlingIcon, action: 'tastings-start-owned', label: t('tastings.fromCollection'), disabled: !(owned.length)}),
        }) : '',
      warehouseBottleList: entries.length ?
        renderTemplate('warehouseBottleList3', {
          entries: composeMarkup(entries.map(item => tastingRow({...item, home: true}))),
        }) :
        renderTemplate('hint8', {emptyHome: t('tastings.emptyHome'), }),
    }));
  }

  /**
   * Toggles the tasting creation chooser and refreshes the tasting overview.
   */
  function toggleCreateChoice() {createChoiceOpen = !createChoiceOpen; home();}

  /**
   * Renders the selected bottling's tasting list after resetting the editor session.
   */
  function list() {
    resetEditor();
    const bottling = subject();
    if (!bottling) {navigate('tastings-home', null, {replace: true}); return;}
    const {tastings} = createTastingListViewModel(bottling);
    shell(renderTemplate('analyticsPage4', {
      backLink: backLink('tastings-back-home', 'tastings.backHome'),
      pageTitle: pageTitle(t('tastings.overviewTitle'), t('tastings.overviewIntro')),
      bottlingInfo: bottlingInfo(bottling),
      sectionHeader: sectionHeader({
        title: t('tastings.entriesCount', {count: tastings.length}),
        layout: 'tasting-panel-heading',
        className: 'ds-heading-actions-stack-mobile',
        actionsBare: true,
        actions:
          actionButton({action: 'tastings-new', variant: 'primary', icon: newBottlingIcon, label: t('tastings.add'), wrapLabel: true}),
      }),
      warehouseBottleList: tastings.length ?
        renderTemplate('warehouseBottleList4', {
          tastings: composeMarkup(tastings.map(record => tastingRow({record, b: bottling}))),
        }) :
        renderTemplate('hint9', {none: t('tastings.none'), }),
    }));
  }
  return {
    home,
    list,
    editor,
    flight,
    startFlight,
    startPlannedFlight: openPlannedFlight,
    showFlightPlanningHelp,
    generateFlightPlan,
    invalidateFlightPlan,
    resetFlightCaskSelection,
    createPlannedFlight,
    changePlannedMember,
    transitionPlannedFlight,
    createFlight,
    saveFlight,
    deleteFlight,
    moveFlightMember,
    reorderFlightMember,
    attachFlightMember,
    detachFlightMember,
    toggleFlightEdit,
    toggleFlightAdd,
    saveDraft,
    persistMeta,
    toggleCreateChoice,
    commitFlavor: commitTasting,
    chooseRating,
    previewRating,
    chooseColor,
    chooseCustomHex,
    commitCustomPreview,
    previewCustomColor,
    previewCustomFromPointer,
    nudgeCustomColor,
    resetCustomPreview,
    clearFlavor,
    showAssignDialog,
    assignExternalToBottling,
    startEditing,
    finishEditing,
    cancelEditing,
    /**
     * Returns the active sensory, external metadata or flight editor.
     * @return {import('../ui/edit-guard.js').EditParticipant|null} Current page participant.
     */
    activeEditor: () => activeEditor() || flightController.activeEditor(),
    /** Releases both page editor types on authorized navigation. */
    resetEditor: () => {resetEditor(); flightController.resetFlightEditor();},
    /**
     * Enables editing of the external bottling associated with the active tasting.
     * @return {*} No return value; enables editing of the external bottling fields.
     */
    startExternalEdit: () => showExternalEdit(true),
    cancelExternalEdit,
    persistExternalDetails,
    /**
     * Restores the preceding flavor-history snapshot.
     * @return {*} No return value; requests the preceding tasting history snapshot.
     */
    undoFlavor: () => stepFlavor(-1),
    /**
     * Restores the following flavor-history snapshot.
     * @return {*} No return value; requests the following tasting history snapshot.
     */
    redoFlavor: () => stepFlavor(1),
  };
}
