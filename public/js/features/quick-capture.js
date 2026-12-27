import {markPhoto} from './photo-work-state.js';
import {newCreationId} from '../domain/creation-id.js';
import {request, sessionRevision} from '../api.js';
import {t, currentLanguage} from '../i18n/index.js';
import {formatDateTime} from '../ui/format.js';
import {loadTemplates} from '../ui/templates.js';
import {composeMarkup} from '../ui/render-plan.js';
import {panel, detailGrid, detailField, actionToolbar, emptyState, loadingState} from '../ui/content.js';
import {pageHeader, headingTitle} from '../ui/headers.js';
import {actionButton} from '../ui/buttons.js';
import {inventoryScanIcon, smartphoneIcon, pairedDeviceIcon, arrowRightIcon, closeIcon, bottleTagIcon, copyIcon, laptopIcon, logoutIcon, resetIcon, settingsIcon, successIcon} from '../ui/action-icons.js';
import {textInput} from '../ui/fields.js';
import {renderBottlePhotos} from '../ui/bottle-photos.js';
import {renderPhotoTiles} from '../ui/bottle-attachments.js';
import {toast} from '../ui/notifications.js';
import {isReferencePhoto} from '../../../shared/photo-images.js';
import {automatePhoto, uploadOriginalPhoto} from './photos.js';
import {attachPhotoSorting, movePhoto} from './photo-order.js';
import {runAction} from '../ui/action-result.js';
import {captureConnection, saveCaptureConnection, captureRequest, getCaptureDeviceName, saveCaptureDeviceName, captureDeviceInfo, captureDeviceLabel} from './quick-capture-client.js';
import {capturePairingUrl, captureQrImage} from './quick-capture-qr.js';
import {createCaptureProfiles} from './quick-capture-profiles.js';

const renderTemplate = await loadTemplates('collection/quick-capture.html');
const MAX_PENDING_PHOTOS = 12;

/** @typedef {import('./quick-capture-client.js').CaptureConnection} CaptureConnection */
/** @typedef {import('../../../shared/types.js').Photo} Photo */
/** @typedef {{cutout?: boolean, adjustments?: boolean, maxSide?: number|null, displayMaxSide?: number}} PhotoPreferences */
/** @typedef {{bottleId: string, creationId: string, file: File, preferences: PhotoPreferences}} Upload */

/**
 * Owns a dedicated capture view. The receiver follows the server's FIFO head, never a guessed latest release.
 * @param {!Object} options Application shell, navigation, shared confirmation and resource refresh.
 * @return {!Object} Page renderer and delegated workflow handlers.
 */
export function createQuickCaptureView({state, shell, navigate, modal, refresh, captureHeader}) {
  /** @type {CaptureConnection|null} */
  let connection = null;
  /** @type {import('../../../shared/types.js').CaptureSnapshot|null} */
  let snapshot = null;
  let message = '';
  let unreachable = false;
  let mounted = false;
  let busy = false;
  /** @type {import('../../../shared/types.js').CaptureManagementSession[]} */
  let managedSessions = [];
  let managementModal = null;
  let managementBusy = false;
  let pairingLinkUsed = false;
  /** @type {boolean|null} */
  let mobileOverride = null;
  let qrUrl = '';
  let qrImage = '';
  let generation = 0;
  let abort = new AbortController();
  /** @type {Upload[]} */
  let uploads = [];
  /** @type {Upload[]} */
  let failures = [];
  let uploadTask = null;
  let automationTask = Promise.resolve();
  let processing = 0;
  let automationFailures = 0;
  /** @type {Set<string>} */
  const pendingPhotoIds = new Set();
  // Locally appended photos and mutations may precede the next authoritative queue read.
  let photoSnapshotCurrent = false;
  let epoch = sessionRevision();
  const entryProfiles = createCaptureProfiles({state, modal, redraw});

  // Reconcile cross-tab pairing changes when no local photo or mutation still owns the old credential.
  window.addEventListener('storage', () => {
    if (active(generation) && !busy && !uploadTask && !uploads.length && !failures.length && !processing &&
      captureConnection(state.auth)?.token !== connection?.token) render();
  });

  /**
   * Checks that deferred work still belongs to the mounted session and browser credential.
   * @param {number} version Captured view generation.
   * @return {boolean} Whether a view response may be applied.
   */
  function active(version) {return mounted && state.page === 'quick-capture' && generation === version && epoch === sessionRevision();}

  /** Redraws only the active view. The shell reconciles the unchanged photo controls in place. */
  function redraw() {if (active(generation)) paint();}

  /**
   * Renders the same bottle row for pending and completed photo assignments.
   * @param {import('../../../shared/types.js').CaptureItem} item Physical bottle in the capture session.
   * @return {import('../ui/render-plan.js').RenderPlan} Bottle identity and detail action.
   */
  function queueItem(item) {
    return renderTemplate('queueItem', {
      id: item.bottleId,
      name: item.name,
      number: item.inventoryNumber ? renderTemplate('queueNumber', {number: item.inventoryNumber}) : '',
      action: actionButton({
        icon: arrowRightIcon, label: t('quickCapture.openDetail'), action: 'open', size: 'small',
        data: {id: item.bottlingId, 'bottle-id': item.bottleId},
      }),
    });
  }

  /**
   * Builds a bounded list of queued physical bottles.
   * @return {import('../ui/render-plan.js').RenderPlan} Queue summary and names.
   */
  function queuePanel() {
    const items = snapshot?.items || [];
    return panel({content: renderTemplate('summary', {
      summary: t('quickCapture.summary', {done: snapshot?.completed || 0, pending: items.length}),
      items: composeMarkup(items.map(queueItem)),
      completedList: snapshot?.completed ? renderTemplate('completedList', {
        count: snapshot.completed,
        items: composeMarkup((snapshot.completedItems || []).map(queueItem)),
      }) : '',
    })});
  }

  /**
   * Renders the active bottle and the existing file/camera controls, with a non-modal progress line.
   * @return {import('../ui/render-plan.js').RenderPlan} Mobile capture panel or waiting state.
   */
  function receiverPanel() {
    const current = snapshot?.active;
    if (!current) return panel({content: emptyState({title: t('quickCapture.waiting'), description: t('quickCapture.waitingHint'), variant: 'collection'})});
    const bottle = current.bottle;
    const photos = bottle.photos || [];
    const sortingDisabled = busy || Boolean(uploadTask || uploads.length);
    const gallery = renderBottlePhotos(bottle.id, renderPhotoTiles(bottle.id, photos, {
      inventoryNumber: bottle.inventoryNumber || '',
      capture: {sortingDisabled, actionsDisabled: sortingDisabled || !photoSnapshotCurrent || unreachable, pending: pendingPhotoIds},
    }), busy || uploads.length + failures.length + processing >= MAX_PENDING_PHOTOS);
    return panel({content: renderTemplate('active', {
      id: bottle.id, heading: headingTitle({title: current.name, subtitle: current.subtitle || ''}),
      facts: detailGrid(composeMarkup([
        detailField({label: t('forms.bottle.inventoryNumber'), value: bottle.inventoryNumber || '–'}),
        detailField({label: t('detail.fields.storageLocation'), value: current.storage || t('warehouse.bottles.unassignedLabel')}),
      ]), {columns: 2, tag: 'dl'}),
      gallery,
      status: t('quickCapture.photoStatus', {saved: photos.filter(photo => !isReferencePhoto(photo)).length, pending: uploads.length, processing, failed: failures.length, automationFailed: automationFailures}),
      actions: actionToolbar(composeMarkup([
        actionButton({icon: successIcon, label: t('quickCapture.finish'), action: 'quick-capture-finish', variant: 'primary', disabled: busy || Boolean(uploads.length || failures.length || uploadTask)}),
        failures.length ? actionButton({icon: resetIcon, label: t('quickCapture.retryPhotos'), action: 'quick-capture-retry', disabled: busy || Boolean(uploadTask)}) : '',
        failures.length ? actionButton({icon: closeIcon, label: t('quickCapture.discardPhotos'), action: 'quick-capture-discard', disabled: busy || Boolean(uploadTask)}) : '',
        actionButton({icon: arrowRightIcon, label: t('quickCapture.openDetail'), action: 'quick-capture-detail', disabled: busy || Boolean(uploadTask || failures.length)}),
      ])),
    })});
  }

  /**
   * Generates one QR image per pairing URL, not once per status poll.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Pairing instructions with an optional QR symbol.
   */
  function pairingQr() {
    if (!connection?.code) return '';
    const url = capturePairingUrl(connection.code);
    if (qrUrl !== url) {
      qrUrl = url;
      try {qrImage = captureQrImage(url);}
      catch {qrImage = '';}
    }
    return renderTemplate('qr', {
      image: qrImage ? renderTemplate('qrImage', {src: qrImage}) : renderTemplate('notice', {message: t('quickCapture.qrUnavailable')}),
      codeField: detailGrid(detailField({label: t('quickCapture.code'), value: connection.code}), {columns: 2, tag: 'dl'}),
      copy: actionButton({icon: copyIcon, label: t('quickCapture.copyLink'), action: 'quick-capture-copy'}),
    });
  }

  /**
   * Renders the optional device name using the shared form control.
   * @return {import('../ui/render-plan.js').RenderPlan} Device name field.
   */
  function deviceNameField() {
    return textInput(t('quickCapture.deviceName'), 'captureDeviceName', getCaptureDeviceName(), {
      maxlength: 80, placeholder: t('quickCapture.deviceNamePlaceholder'), disabled: busy, full: true,
    });
  }

  /**
   * Reads the current editable label before any reconciliation or asynchronous work.
   * @return {string} Optional custom device name.
   */
  function editedDeviceName() {
    return /** @type {HTMLInputElement|null} */ (document.querySelector('[name="captureDeviceName"]'))?.value ?? getCaptureDeviceName();
  }

  /**
   * Presents pairing separately from recent receiver activity.
   * @return {import('../ui/render-plan.js').RenderPlan|string} Device identity and availability.
   */
  function pairedDevice() {
    const device = snapshot?.device;
    if (!device) return '';
    const type = captureDeviceLabel(device.type);
    const age = device.ageSeconds;
    const unit = age >= 86400 ? 'day' : age >= 3600 ? 'hour' : age >= 60 ? 'minute' : 'second';
    const divisor = {day: 86400, hour: 3600, minute: 60, second: 1}[unit];
    const relative = age == null ? '' : new Intl.RelativeTimeFormat(currentLanguage(), {numeric: 'auto'}).format(-Math.floor(age / divisor), /** @type {Intl.RelativeTimeFormatUnit} */ (unit));
    return renderTemplate('deviceStatus', {
      name: device.name || type,
      icon: smartphoneIcon,
      statusIcon: pairedDeviceIcon,
      availability: device.online && !unreachable ? 'online' : 'offline',
      activity: t(device.online && !unreachable ? 'quickCapture.deviceOnline' : 'quickCapture.deviceOffline'),
      details: [device.name ? type : '', device.browser, relative ? t('quickCapture.lastActive', {time: relative}) : t('quickCapture.lastActiveUnknown')].filter(Boolean).join(' · '),
      disconnect: actionButton({icon: closeIcon, label: t('quickCapture.disconnectShort'), ariaLabel: t('quickCapture.disconnect'), action: 'quick-capture-disconnect-receiver', disabled: busy}),
    });
  }

  /**
   * Resolves the preferred setup role without classifying a narrow desktop window as a phone.
   * @return {boolean} Whether the receiver setup is preferred.
   */
  function mobileSetup() {
    if (mobileOverride !== null) return mobileOverride;
    const {type} = captureDeviceInfo();
    return type === 'unknown' ? matchMedia('(hover: none) and (pointer: coarse)').matches : type !== 'computer';
  }

  /** Switches the setup role explicitly on devices with ambiguous browser information. */
  function switchRole() {
    if (connection || busy) return;
    mobileOverride = !mobileSetup();
    render();
  }

  /** Renders the common setup, producer or receiver state without introducing another modal system. */
  function paint() {
    let body;
    const mobile = mobileSetup();
    if (!connection && !mobile) body = renderTemplate('workspace', {
      profile: entryProfiles.controls(),
      session: renderTemplate('workspaceSession', {
        status: renderTemplate('connectionStatus', {message: t('quickCapture.notPaired')}),
        actions: actionToolbar(composeMarkup([
          actionButton({icon: smartphoneIcon, label: t('quickCapture.switchToPhone'), action: 'quick-capture-switch-role', disabled: busy}),
          actionButton({icon: settingsIcon, label: t('quickCapture.manageSessions'), action: 'quick-capture-manage', disabled: busy}),
        ])),
      }),
      entry: panel({content: entryProfiles.entryPanel() || renderTemplate('standardEntry', {
        hint: t('quickCapture.producerHintStart'),
        actions: actionToolbar(actionButton({icon: bottleTagIcon, label: t('quickCapture.goCollection'), action: 'goto-home', variant: 'primary'})),
      })}),
      pairing: panel({className: 'quick-capture-role quick-capture-laptop-setup', content: renderTemplate('laptopSetup', {
        start: actionToolbar(actionButton({icon: laptopIcon, label: t('quickCapture.start'), action: 'quick-capture-start', variant: 'primary', disabled: busy})),
      })}),
      queue: '',
    });
    else if (!connection) body = renderTemplate('pair', {
      switchRole: actionToolbar(actionButton({icon: laptopIcon, label: t('quickCapture.switchToLaptop'), action: 'quick-capture-switch-role', disabled: busy})),
      laptop: '',
      phone: panel({className: 'quick-capture-role quick-capture-phone-setup', content: renderTemplate('phoneSetup', {
        deviceName: deviceNameField(),
        scan: actionToolbar(actionButton({label: t('quickCapture.scanPairing'), action: 'quick-capture-scan', icon: inventoryScanIcon, variant: 'primary', disabled: busy})),
        codeField: textInput(t('quickCapture.code'), 'captureCode', '', {required: true, maxlength: 19, full: true}),
        join: actionToolbar(actionButton({icon: pairedDeviceIcon, label: t('quickCapture.join'), type: 'submit', variant: 'primary', disabled: busy})),
      })}),
    });
    else if (connection.role === 'producer') body = renderTemplate('workspace', {
      profile: entryProfiles.controls(),
      session: renderTemplate('workspaceSession', {
        status: snapshot?.paired ? pairedDevice() : renderTemplate('connectionStatus', {message: t('quickCapture.notPaired')}),
        actions: actionToolbar(composeMarkup([
          actionButton({icon: settingsIcon, label: t('quickCapture.manageSessions'), action: 'quick-capture-manage', disabled: busy}),
          actionButton({icon: logoutIcon, label: t('quickCapture.end'), action: 'quick-capture-end', disabled: busy}),
        ])),
      }),
      entry: panel({content: entryProfiles.entryPanel() || renderTemplate('standardEntry', {
        hint: t(snapshot?.paired ? 'quickCapture.producerHint' : 'quickCapture.producerHintPair'),
        actions: actionToolbar(actionButton({icon: bottleTagIcon, label: t('quickCapture.goCollection'), action: 'goto-home', variant: 'primary'})),
      })}),
      pairing: snapshot?.paired ? '' : panel({content: pairingQr()}),
      queue: queuePanel(),
    });
    else body = composeMarkup(receiverPanel(), queuePanel(), panel({content: renderTemplate('receiverDevice', {
      deviceName: deviceNameField(),
      save: actionToolbar(actionButton({icon: successIcon, label: t('quickCapture.saveDeviceName'), action: 'quick-capture-save-device', disabled: busy || Boolean(uploadTask || uploads.length || failures.length)})),
    })}), actionToolbar(actionButton({icon: closeIcon, label: t('quickCapture.disconnect'), action: 'quick-capture-end', disabled: busy || Boolean(uploadTask || uploads.length || failures.length || processing)})));
    shell(renderTemplate('page', {
      heading: pageHeader({
        title: t('quickCapture.title'),
        eyebrow: t('quickCapture.eyebrow'),
        intro: t('quickCapture.intro'),
      }),
      body: composeMarkup(message ? panel({content: renderTemplate('notice', {message})}) : '', body, connection?.role !== 'receiver' ? '' : actionToolbar(actionButton({icon: settingsIcon, label: t('quickCapture.manageSessions'), action: 'quick-capture-manage', disabled: busy || Boolean(uploadTask || uploads.length || failures.length || processing)}))),
    }));
    entryProfiles.bindEvents();
    entryProfiles.bindCamera();
    const list = /** @type {HTMLElement|null} */ (document.querySelector('.quick-capture-active [data-photo-list]'));
    if (list) {
      const bottleId = list.dataset.photoList;
      attachPhotoSorting(task => saveCapturePhotoOrder(bottleId, task), list);
    }
  }

  /**
   * Checks that an asynchronous management response still belongs to the visible dialog.
   * @return {boolean} Whether the management dialog may be updated.
   */
  function managementActive() {
    return active(generation) && Boolean(managementModal) && state.modal === managementModal;
  }

  /**
   * Renders account-scoped session metadata with existing detail and action components.
   * @return {import('../ui/render-plan.js').RenderPlan} Management dialog body.
   */
  function managementContent() {
    return renderTemplate('management', {
      sessions: managedSessions.length ? composeMarkup(managedSessions.map(session => panel({content: renderTemplate('managementSession', {
        id: session.id,
        title: session.current ? t('quickCapture.currentSession') : t('quickCapture.session'),
        facts: detailGrid(composeMarkup([
          detailField({label: t('quickCapture.sessionOwner'), value: session.owner || t('quickCapture.guestOwner')}),
          detailField({label: t('quickCapture.laptop'), value: t(session.producerOnline ? 'quickCapture.deviceOnline' : 'quickCapture.deviceOffline')}),
          detailField({label: t('quickCapture.phone'), value: session.device ? [session.device.name || captureDeviceLabel(session.device.type), t(session.device.online ? 'quickCapture.deviceOnline' : 'quickCapture.deviceOffline')].join(' · ') : t('quickCapture.notPaired')}),
          detailField({label: t('quickCapture.sessionExpires'), value: formatDateTime(session.expires, undefined, false)}),
          detailField({label: t('quickCapture.sessionQueue'), value: t('quickCapture.summary', {done: session.completed, pending: session.pending})}),
        ]), {columns: 2, tag: 'dl'}),
        actions: actionToolbar(actionButton({icon: logoutIcon, label: t('quickCapture.end'), action: 'quick-capture-manage-end', variant: 'destructive', data: {id: session.id}, disabled: managementBusy})),
      })}))) : emptyState({description: t('quickCapture.noSessions')}),
    });
  }

  /**
   * Refreshes the visible management list without exposing pairing credentials in markup.
   * @return {Promise<void>} Completion of the guarded list request.
   */
  async function loadManagement() {
    const origin = managementModal;
    try {
      const result = await (connection ? captureRequest(connection, '/sessions') : request('/api/quick-capture/sessions', {cache: 'no-store'}));
      if (!managementActive() || managementModal !== origin) return;
      managedSessions = result;
      managementBusy = false;
      modal.updateContent(managementContent());
    } catch (error) {
      if (managementActive() && managementModal === origin) {
        managementBusy = false;
        modal.updateContent(emptyState({description: error.message}));
      }
    }
  }

  /**
   * Opens the shared session management dialog for the current account or guest scope.
   * @return {Promise<void>} Completion of the initial list request.
   */
  async function manageSessions() {
    if (busy || uploadTask || uploads.length || failures.length || processing) return;
    managedSessions = []; managementBusy = true;
    modal.showModal(t('quickCapture.manageSessions'), loadingState(t('quickCapture.loadingSessions')), true);
    managementModal = state.modal;
    await loadManagement();
  }

  /**
   * Explicitly terminates a selected session after a shared destructive confirmation.
   * @param {string} id Public management identifier.
   * @return {Promise<void>} Completion of closure and refresh.
   */
  async function endManagedSession(id) {
    if (!managementActive() || managementBusy) return;
    const selected = managedSessions.find(session => session.id === id);
    if (!selected) return;
    const origin = managementModal, current = connection, version = generation;
    if (!await modal.confirm(t('quickCapture.end'), t('quickCapture.managementEndConfirm'), t('quickCapture.end'))) return;
    if (!managementActive() || managementModal !== origin || managementBusy) return;
    if (selected.current && (busy || uploadTask || uploads.length || failures.length || processing)) return;
    managementBusy = true;
    modal.updateContent(managementContent());
    try {
      await request(`/api/quick-capture/sessions/${encodeURIComponent(id)}`, {method: 'DELETE'});
      if (selected.current && active(version) && current === connection) {
        saveCaptureConnection(state.auth, null); connection = null; snapshot = null; message = ''; qrUrl = ''; qrImage = '';
        redraw(); captureHeader.refresh();
      }
      if (managementActive() && managementModal === origin) await loadManagement();
    } catch (error) {
      if (managementActive() && managementModal === origin) {
        toast(error.message, true);
        managementBusy = false;
        modal.updateContent(managementContent());
      }
    }
  }

  /**
   * Consumes the shell's single queue poll. Never replaces an active upload or unconfirmed photos.
   * @param {import('./quick-capture-header.js').CapturePollResult} result Current queue or polling failure.
   */
  function receivePoll({token, snapshot: queue, error}) {
    if (!active(generation) || busy || uploadTask) return;
    if (connection?.token !== token) {
      if (uploads.length || failures.length || processing || captureConnection(state.auth)?.token !== token) return;
      render();
      if (connection?.token !== token || busy) return;
    }
    if (error) {
      unreachable = true; message = error.message;
      if (error.status === 404 && !failures.length) {
        saveCaptureConnection(state.auth, null); connection = null; snapshot = null; qrUrl = ''; qrImage = '';
      }
      redraw(); return;
    }
    // The receiver's peer heartbeat belongs to the header; it must not redraw unchanged photo controls.
    const next = queue?.role === 'receiver' ? {...queue, device: null} : queue;
    if (failures.length && snapshot?.active?.bottle?.id !== next?.active?.bottle?.id) {
      photoSnapshotCurrent = false; message = t('quickCapture.queueChanged'); redraw(); return;
    }
    const changed = !photoSnapshotCurrent || unreachable || message || JSON.stringify(snapshot) !== JSON.stringify(next);
    photoSnapshotCurrent = true;
    if (changed) {
      snapshot = next; unreachable = false; message = ''; redraw();
    }
  }

  /** Mounts or reconciles the page and resumes its existing device pairing. */
  function render() {
    const stored = captureConnection(state.auth);
    if (!mounted || epoch !== sessionRevision() || stored?.token !== connection?.token) {
      if (epoch !== sessionRevision()) reset();
      generation++; mounted = true; connection = stored; snapshot = null; message = ''; unreachable = false; photoSnapshotCurrent = false;
      epoch = sessionRevision();
    }
    paint();
    if (!mobileSetup() && connection?.role !== 'receiver') void entryProfiles.load();
    const linkCode = /^#wcm-capture=([a-f0-9]{16})$/i.exec(location.hash)?.[1];
    if (linkCode && (!connection || connection.role === 'receiver') && !pairingLinkUsed && !busy && !uploadTask && !uploads.length && !failures.length && !processing) {
      pairingLinkUsed = true;
      void connect(linkCode);
    }
  }

  /** Stops accepting queue updates on route departure. Committed originals may continue optional image processing. */
  function stop() {
    if (!mounted) return;
    mounted = false; generation++; busy = false; photoSnapshotCurrent = false;
    managementModal = null; managedSessions = []; managementBusy = false;
    entryProfiles.stopCamera();
    entryProfiles.unbindEvents();
  }

  /** Cancels all deferred work and removes private in-memory data on authentication transitions. */
  function reset() {
    stop(); abort.abort(); abort = new AbortController();
    connection = null; snapshot = null; message = ''; unreachable = false; busy = false; pairingLinkUsed = false; qrUrl = ''; qrImage = '';
    uploads = []; failures = []; uploadTask = null; automationTask = Promise.resolve(); processing = 0; automationFailures = 0;
    pendingPhotoIds.clear(); photoSnapshotCurrent = false;
    entryProfiles.reset();
    epoch = sessionRevision();
  }

  /**
   * Starts or joins the workflow, preserving the previous connection on failed pairing.
   * @param {string=} code Explicit pairing code; omitted for a producer.
   * @return {Promise<void>} Completion of the server handshake.
   */
  async function connect(code) {
    if (busy || (connection && (code === undefined || connection.role !== 'receiver' || uploadTask || uploads.length || failures.length || processing))) return;
    const version = generation;
    const body = code === undefined ? {} : {code, name: saveCaptureDeviceName(editedDeviceName()), ...captureDeviceInfo()};
    busy = true; message = ''; redraw();
    try {
      const result = await request(`/api/quick-capture/${code === undefined ? 'start' : 'join'}`, {method: 'POST', body: JSON.stringify(body)});
      if (!active(version)) return;
      connection = code === undefined ? {role: 'producer', token: result.token, code: result.code} : {role: 'receiver', token: result.token};
      saveCaptureConnection(state.auth, connection);
      snapshot = null;
      if (code !== undefined && /^#wcm-capture=/i.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
    } catch (error) {if (active(version)) message = error.message;}
    finally {if (active(version)) {busy = false; redraw();}}
  }

  /**
   * Pairs the phone using the entered code; whitespace and display separators are ignored.
   * @param {HTMLFormElement} form Submitted pairing form.
   * @return {Promise<void>} Pairing completion.
   */
  function join(form) {return connect(String(new FormData(form).get('captureCode') || '').replace(/[\s-]/g, ''));}

  /**
   * Changes the receiver label in both the current session and browser preferences.
   * @return {Promise<void>} Completion of the guarded device update.
   */
  async function saveDeviceName() {
    if (busy || uploadTask || uploads.length || failures.length || connection?.role !== 'receiver') return;
    const name = saveCaptureDeviceName(editedDeviceName()), version = ++generation;
    busy = true; message = ''; redraw();
    try {
      const next = await captureRequest(connection, '/receiver', 'PATCH', {name, ...captureDeviceInfo()});
      if (active(version)) {snapshot = next; toast(t('quickCapture.deviceNameSaved'));}
    } catch (error) {if (active(version)) message = error.message;}
    finally {if (active(version)) {busy = false; redraw(); captureHeader.refresh();}}
  }

  /**
   * Lets the producer revoke the current receiver while retaining the queue.
   * @return {Promise<void>} Completion of the confirmed disconnection.
   */
  async function disconnectReceiver() {
    if (busy || connection?.role !== 'producer' || !snapshot?.paired) return;
    const current = connection, version = generation;
    if (!await modal.confirm(t('quickCapture.disconnect'), t('quickCapture.disconnectReceiverConfirm'), t('quickCapture.disconnect'))) return;
    if (!active(version) || current !== connection || busy || !snapshot?.paired) return;
    const nextVersion = ++generation;
    busy = true; message = ''; redraw();
    try {
      await captureRequest(current, '/receiver', 'DELETE');
      if (active(nextVersion)) snapshot = {...snapshot, paired: false, device: null};
    } catch (error) {if (active(nextVersion)) message = error.message;}
    finally {if (active(nextVersion)) {busy = false; redraw(); captureHeader.refresh();}}
  }

  /**
   * Copies a pairing link using a fragment, never a device credential or server-visible query parameter.
   * @return {Promise<void>} Clipboard operation.
   */
  async function copyLink() {
    if (!connection?.code) return;
    try {
      await navigator.clipboard.writeText(capturePairingUrl(connection.code));
      toast(t('quickCapture.copied'));
    } catch {toast(t('quickCapture.copyUnavailable'), true);}
  }

  /**
   * Ends a producer session or disconnects only this receiver. Existing collection records remain untouched.
   * @return {Promise<void>} Completion of closure or server-confirmed disconnect.
   */
  async function end() {
    if (!connection || busy || uploadTask || failures.length || uploads.length || processing) return;
    const current = connection, previousVersion = generation;
    if (current.role === 'producer' && !await modal.confirm(t('quickCapture.end'), t('quickCapture.endConfirm'), t('quickCapture.end'))) return;
    if (!active(previousVersion) || current !== connection || busy || uploadTask || failures.length || uploads.length || processing) return;
    const version = ++generation;
    busy = true; redraw();
    try {
      try {await captureRequest(current, current.role === 'producer' ? '' : '/receiver', 'DELETE');}
      catch (error) {if (error.status !== 404) throw error;}
      if (!active(version)) return;
      saveCaptureConnection(state.auth, null); connection = null; snapshot = null; message = ''; qrUrl = ''; qrImage = '';
    } catch (error) {if (active(version)) message = error.message;}
    finally {if (active(version)) {busy = false; redraw();}}
  }

  /**
   * Schedules reversible automation after the original is confirmed, independently of further captures.
   * @param {Upload} job Captured physical bottle and preferences.
   * @param {Photo} photo Confirmed original.
   * @param {AbortSignal} signal Session lifetime.
   */
  function scheduleAutomation(job, photo, signal) {
    if (!job.preferences.cutout && !job.preferences.adjustments) return;
    processing++;
    pendingPhotoIds.add(photo.id);
    automationTask = automationTask.then(async () => {
      if (signal.aborted) return;
      try {await automatePhoto(job.bottleId, photo, job.preferences, () => {}, signal);}
      catch {
        if (!signal.aborted) {
          automationFailures++;
          markPhoto(state.auth, job.bottleId, photo.id, 'failed', job.preferences.cutout ? 'cutout' : 'adjustment');
        }
      }
      finally {
        if (!signal.aborted) {
          processing--; pendingPhotoIds.delete(photo.id);
          if (snapshot?.active?.bottle?.id === job.bottleId) photoSnapshotCurrent = false;
          redraw(); captureHeader.refresh(); void refresh('collection').catch(() => {});
        }
      }
    });
  }

  /**
   * Serializes original uploads; each job captures its bottle ID before any asynchronous work.
   * @return {Promise<boolean>} True when all selected originals were confirmed.
   */
  async function drainUploads() {
    const signal = abort.signal;
    while (uploads.length && !signal.aborted) {
      const job = uploads[0];
      try {
        const photo = await uploadOriginalPhoto(job.bottleId, job.file, job.preferences, () => {}, signal, job.creationId);
        if (signal.aborted) return false;
        if (snapshot?.active?.bottle?.id === job.bottleId) {
          photoSnapshotCurrent = false;
          const photos = snapshot.active.bottle.photos || [];
          if (!photos.some(item => item.id === photo.id)) snapshot.active.bottle.photos = [...photos, photo];
        }
        scheduleAutomation(job, photo, signal);
      } catch (error) {
        if (signal.aborted) return false;
        failures.push(job); message = error.message;
      }
      uploads.shift(); redraw();
    }
    if (!signal.aborted) await refresh('collection').catch(() => {});
    return !signal.aborted && failures.length === 0;
  }

  /** Starts one upload worker and publishes its real completion to the edit guard. */
  function startUploads() {
    if (uploadTask || !uploads.length) return;
    const signal = abort.signal;
    uploadTask = drainUploads().finally(() => {
      if (signal.aborted) return;
      uploadTask = null; redraw(); captureHeader.refresh();
    });
    redraw();
  }

  /**
   * Accepts additional camera or file captures without waiting for image processing.
   * @param {Event} event Existing photo input change event.
   */
  function handleUploadChange(event) {
    const input = /** @type {HTMLInputElement} */ (event.target);
    const current = snapshot?.active;
    const files = [...(input.files || [])]; input.value = '';
    if (!files.length) return;
    if (busy || !current || connection?.role !== 'receiver' || input.dataset.bottlePhotos !== current.bottle.id) {toast(t('quickCapture.queueChanged'), true); return;}
    if (uploads.length + failures.length + processing + files.length > MAX_PENDING_PHOTOS) {toast(t('quickCapture.photoLimit'), true); return;}
    const settings = current.settings;
    const preferences = {...settings?.photoAutomation, maxSide: settings?.photoMaxSide, displayMaxSide: settings?.photoDisplayMaxSide};
    uploads.push(...files.map(file => ({bottleId: current.bottle.id, creationId: newCreationId(), file, preferences})));
    startUploads();
  }

  /**
   * Retries retained files only after explicit confirmation; an uncertain POST may already have committed.
   * @return {Promise<void>} Completion of retry approval.
   */
  async function retryPhotos() {
    if (busy || !failures.length || uploadTask || !await modal.confirm(t('quickCapture.retryPhotos'), t('quickCapture.retryConfirm'), t('quickCapture.retryPhotos'))) return;
    if (busy || uploadTask) return;
    uploads.push(...failures); failures = []; message = ''; startUploads();
  }

  /**
   * Discards only local unconfirmed files, not any already stored original.
   * @return {Promise<void>} Completion of discard approval.
   */
  async function discardPhotos() {
    if (busy || !failures.length || uploadTask || !await modal.confirm(t('quickCapture.discardPhotos'), t('quickCapture.discardConfirm'), t('quickCapture.discardPhotos'))) return;
    if (busy || uploadTask) return;
    failures = []; message = ''; redraw(); captureHeader.refresh();
  }

  /**
   * Completes the exact observed bottle after every selected original has been confirmed.
   * Optional automation may still run for earlier bottles.
   * @return {Promise<void>} Completion of the guarded queue mutation.
   */
  async function finish() {
    const bottleId = snapshot?.active?.bottle?.id;
    if (!bottleId || busy || uploadTask || uploads.length || failures.length) return;
    const current = snapshot.active;
    if (!(current.bottle.photos || []).some(photo => !isReferencePhoto(photo)) &&
      !await modal.confirm(t('quickCapture.finish'), t('quickCapture.finishEmpty'), t('quickCapture.finish'))) return;
    if (busy || uploadTask || failures.length || snapshot?.active?.bottle?.id !== bottleId || !mounted) return;
    const version = ++generation;
    busy = true; redraw();
    try {
      const next = await captureRequest(connection, '/complete', 'POST', {bottleId});
      if (active(version)) {snapshot = next; message = '';}
    } catch (error) {if (active(version)) message = error.message;}
    finally {if (active(version)) {busy = false; redraw(); captureHeader.refresh();}}
  }

  /**
   * Returns only the receiver's currently displayed physical bottle, including its deletion validator.
   * @param {string} bottleId Exact displayed bottle.
   * @return {import('../../../shared/types.js').Bottle|undefined} Current bottle, if still owned by this view.
   */
  function photoBottle(bottleId) {
    if (!active(generation) || connection?.role !== 'receiver') return undefined;
    const bottle = snapshot?.active?.bottle;
    return bottle?.id === bottleId ? bottle : undefined;
  }

  /**
   * Reads the current capture projection's configured derivative size limit.
   * @return {number|undefined} Maximum display edge in pixels.
   */
  function photoDisplayMaxSide() {return snapshot?.active?.settings?.photoDisplayMaxSide;}

  /**
   * Prevents edits or deletion from competing with an unconfirmed upload or automation of this photo.
   * @param {string} bottleId Exact displayed bottle.
   * @param {string} photoId Stored photo identifier.
   * @return {boolean} Whether the photo can be edited or deleted now.
   */
  function canMutatePhoto(bottleId, photoId) {
    return Boolean(photoSnapshotCurrent && !unreachable && !busy && !uploadTask && !uploads.length && !pendingPhotoIds.has(photoId) &&
      photoBottle(bottleId)?.photos?.some(photo => photo.id === photoId));
  }

  /**
   * Runs the existing editor or deletion API against the exact displayed photo. An obsolete queue read
   * must not re-enable actions until the single header poll has confirmed the new photo metadata.
   * @param {string} bottleId Exact displayed bottle.
   * @param {string} photoId Stored photo identifier.
   * @param {Function} task Existing editor or deletion mutation.
   * @param {boolean=} deleting Whether the successful mutation removes the photo from the gallery.
   * @return {Promise<Object>} Shared persisted action outcome.
   */
  async function mutatePhoto(bottleId, photoId, task, deleting = false) {
    if (!canMutatePhoto(bottleId, photoId)) {
      const error = new Error(t('errors.api.resourceChanged'));
      toast(error.message, true);
      return {ok: false, error};
    }
    const version = ++generation;
    busy = true; photoSnapshotCurrent = false; redraw();
    try {
      return await runAction(async () => {
        const result = await task();
        if (deleting && active(version) && snapshot?.active?.bottle?.id === bottleId) {
          snapshot.active.bottle.photos = snapshot.active.bottle.photos.filter(photo => photo.id !== photoId);
        }
        return result;
      }, () => refresh('collection'), error => toast(error.message, true),
        () => toast(t('ui.errors.savedButRefreshFailed'), true));
    } finally {
      if (active(version)) {busy = false; redraw(); captureHeader.refresh();}
    }
  }

  /**
   * Serializes a shared photo-order mutation against captures and queue completion.
   * Publishes the confirmed order immediately and cancels any older queue poll.
   * @param {string} bottleId Exact displayed physical bottle.
   * @param {() => Promise<Photo[]>} task Shared photo-order API mutation.
   * @return {Promise<{ok: boolean}>} Whether the order was committed.
   */
  async function saveCapturePhotoOrder(bottleId, task) {
    if (!active(generation) || connection?.role !== 'receiver' || busy || uploadTask || uploads.length || snapshot?.active?.bottle?.id !== bottleId) return {ok: false};
    const version = ++generation;
    busy = true; redraw();
    try {
      return await runAction(async () => {
        const photos = await task();
        if (active(version) && snapshot?.active?.bottle?.id === bottleId) {
          snapshot.active.bottle.photos = photos;
          photoSnapshotCurrent = false;
          message = '';
        }
        return photos;
      }, () => refresh('collection'), error => {
        if (active(version)) message = error.message;
        toast(error.message, true);
      }, () => toast(t('ui.errors.savedButRefreshFailed'), true));
    } finally {
      if (active(version)) {
        busy = false; redraw(); captureHeader.refresh();
      }
    }
  }

  /**
   * Uses the shared accessible arrow-button path for the active capture gallery.
   * @param {string} bottleId Physical bottle identifier.
   * @param {string} photoId Photo being moved.
   * @param {number} step Relative offset in the current gallery.
   * @return {Promise<void>} Completion of the guarded sort operation.
   */
  function moveCapturePhoto(bottleId, photoId, step) {
    return movePhoto(bottleId, photoId, step, task => saveCapturePhotoOrder(bottleId, task));
  }

  /** Opens the normal detail page for additional bottle information. */
  function openDetail() {
    const item = snapshot?.items?.[0];
    if (item && !busy && !uploadTask && !failures.length) navigate('detail', item.bottlingId, {highlightBottleId: item.bottleId});
  }

  /**
   * Connects unsaved photo files to the existing navigation/edit guard.
   * @return {import('../ui/edit-guard.js').EditParticipant} Current local file queue participant.
   */
  function activeEditor() {
    return {
      /**
       * Reports unconfirmed files retained by the receiver.
       * @return {boolean} Whether the upload queue is dirty.
       */
      isDirty: () => Boolean(uploads.length || failures.length) || entryProfiles.activeEditor().isDirty(),
      /**
       * Exposes the current upload worker to the leave guard.
       * @return {Promise<boolean>|null} Active worker.
       */
      pending: () => uploadTask || entryProfiles.activeEditor().pending(),
      /** Discards only local failed files after the shared guard permits departure. */
      discard: () => {failures = []; entryProfiles.activeEditor().discard();},
    };
  }

  return {render, stop, reset, receivePoll, connect, join, switchRole, manageSessions, endManagedSession, saveDeviceName, disconnectReceiver, copyLink, end, handleUploadChange, retryPhotos, discardPhotos, finish, openDetail, activeEditor, photoBottle, photoDisplayMaxSide, canMutatePhoto, mutatePhoto, movePhoto: moveCapturePhoto, entryProfiles};
}
