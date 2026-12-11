import {closeIcon, searchIcon} from '../../ui/action-icons.js';
import {resourceUrl} from '../../ui/resource-url.js';
import {actionButton} from '../../ui/buttons.js';
import {t} from '../../i18n/index.js';
import {query} from '../../ui/dom.js';
import {textInput} from '../../ui/fields.js';
import {supportedFormats, cameraConfig} from './config.js';
import {scanPairingImage} from './pairing-image.js';
import {loadTemplates} from '../../ui/templates.js';
import {captureCodeFromUrl} from '../quick-capture-client.js';

const renderTemplate = await loadTemplates('scanner/controller.html');

/**
 * Camera lifecycle only. Inventory lookup lives in resolve-code.js.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {{scanCode: (assign?: boolean, onPairing?: ((code: string) => Promise<void>)|null) => Promise<void>, scanImage: (file: File|undefined) => Promise<void>, stopScan: () => Promise<void>}} Scanner lifecycle operations.
 */
export function createScanner({state, showModal, resolveCode}) {
  let scannerSequence = 0;
  /** @type {((code: string) => Promise<void>)|null} */
  let pairingHandler = null;
  /**
   * Displays the current scanner status and its visual severity.
   *
   * @param {string} message Status shown in the scanner dialog.
   * @param {string=} kind Visual status category for the scanner message.
   */
  function scanStatus(message, kind = 'info') {
    const element = /** @type {HTMLElement} */ (query('#scan-error'));
    if (element) {
      element.textContent = message;
      element.dataset.status = kind;
    }
  }

  /**
   * Translates common camera failures and preserves the original message for other errors.
   *
   * @param {*} err Error to handle or propagate.
   * @return {string} Camera or decoder error message.
   */
  function scanError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return t("scanner.camera.permissionDenied");
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return t("scanner.camera.notFound");
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return t("scanner.camera.inUse");
    }
    return err?.message || String(err) || t("scanner.errors.unknownScannerError");
  }
  /** @type {Promise<NonNullable<Window['Html5Qrcode']>>|null} */
  let scannerLibraryPromise = null;
  /**
   * Loads scanner library for controller.
   *
   * @return {Promise<NonNullable<Window['Html5Qrcode']>>} Loaded scanner constructor.
   */
  function loadScannerLibrary() {
    if (window.Html5Qrcode) {
      return Promise.resolve(window.Html5Qrcode);
    }
    if (!scannerLibraryPromise) {
      scannerLibraryPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = resourceUrl('/vendor/html5-qrcode.min.js');
        script.async = true;
        script.onload = () => window.Html5Qrcode ? resolve(window.Html5Qrcode) : reject(Error(t('scanner.errors.libraryMissing')));
        script.onerror = () => reject(Error(t('scanner.errors.libraryMissing')));
        document.head.append(script);
      }).catch(err => {
        scannerLibraryPromise = null;
        throw err;
      });
    }
    return scannerLibraryPromise;
  }

  /**
   * Invalidates in-flight scans, stops camera tracks and releases the decoder.
   * @return {Promise<void>} Completion of the scanner operation.
   */
  async function stopScan() {
    scannerSequence++;
    const scanner = state.scanner;
    state.scanner = null;
    if (scanner?.timer) {
      clearTimeout(scanner.timer);
    }
    scanner?.stream?.getTracks().forEach(t => t.stop());
    if (scanner?.engine) {
      try {
        await scanner.engine.stop();
      }
      catch {
      }
      try {
        await scanner.engine.clear();
      }
      catch {
      }
    }
  }

  /**
   * Opens the camera dialog, starts decoding and preserves the bottle form when assigning a shelf.
   *
   * @param {boolean=} assign Whether to assign the scanned bottle to a warehouse shelf.
   * @param {((code: string) => Promise<void>)|null=} onPairing Optional receiver of a validated pairing code.
   * @return {Promise<void>} Completion of the scanner operation.
   */
  async function scanCode(assign = false, onPairing = null) {
    const previousModal = assign ? state.modal : null;
    const previousValues = assign && query('#bottle-form') ? Object.fromEntries(new FormData(/** @type {HTMLFormElement} */(query('#bottle-form'))).entries()) : null;
    state.scanReturn = assign ? {
      modal: previousModal, values: previousValues,
    } : null;
    await stopScan();
    const sequence = scannerSequence;
    pairingHandler = onPairing;
    const closeModalButton = actionButton({icon: closeIcon, label: t("common.actions.close"), action: 'close-modal'});
    const camera = renderTemplate('camera');
    const codeImage = renderTemplate('codeImage');
    showModal(
      t(onPairing ? "quickCapture.scanPairing" : "forms.bottle.scanLabel"),
      onPairing ? renderTemplate('pairingHint', {camera, codeImage, closeModalButton}) : renderTemplate('hint', {
        camera,
        codeImage,
        manualCodeField: textInput(t("scanner.input.manualInventoryNumber"), 'manualCode', '', {full: true, }),
        closeModalButton,
        submitCodeButton: actionButton({icon: searchIcon, action: 'submit-code', variant: 'primary', label: t('scanner.actions.findAndApplyCode'), data: {'assign': assign ? '1' : '0'}}),
      })
    );
    if (!window.isSecureContext) {
      scanStatus(t("scanner.camera.requiresHttps"), 'error');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      scanStatus(t("scanner.camera.unsupportedBrowser"), 'error');
      return;
    }
    try {
      const Html5Qrcode = await loadScannerLibrary();
      if (sequence !== scannerSequence || !query('#scan-reader')) {
        return;
      }
      const engine = new Html5Qrcode('scan-reader', {
        formatsToSupport: supportedFormats(window.Html5QrcodeSupportedFormats, Boolean(onPairing)),
        useBarCodeDetectorIfSupported: false,
        verbose: false,
      }, false);
      const scanner = {
        engine, timer: null,
      };
      state.scanner = scanner;
      let handled = false;
      /**
       * Accepts the first valid decode, stops the camera and resolves the inventory code.
       *
       * @param {string} value Decoded barcode or QR text.
       * @param {WcmScannerResult} result Decoder metadata, including the format name.
       * @return {Promise<void>} Completion of the scanner operation.
       */
      const decoded = async (value, result) => {
        if (handled || state.scanner !== scanner) {
          return;
        }
        const code = String(value ?? '').trim();
        const pairingCode = onPairing ? captureCodeFromUrl(code) : null;
        if (onPairing && !pairingCode) {
          scanStatus(t('quickCapture.invalidPairingQr'), 'error');
          return;
        }
        handled = true;
        const format = result?.result?.format?.formatName || t("scanner.input.barcodeOrQr");
        scanStatus(onPairing ? t('quickCapture.pairingQrDetected') : t('scanner.status.detectedFormat', {format, code}), 'success');
        const field = /** @type {HTMLInputElement} */ (query('[name=manualCode]'));
        if (field) {
          field.value = code;
        }
        try {
          navigator.vibrate?.(80);
        }
        catch {
        }
        const modal = state.modal;
        await stopScan();
        if (state.modal !== modal) return;
        if (onPairing && pairingCode) await onPairing(pairingCode);
        else if (code) await resolveCode(code, assign);
      };
      await engine.start({
        facingMode: 'environment',
      }, cameraConfig(Boolean(onPairing)), decoded, () => {
      });
      if (sequence !== scannerSequence || state.scanner !== scanner) {
        await engine.stop().catch(() => {
        });
        return;
      }
      scanStatus(t("scanner.camera.captureHint"), 'info');
      scanner.timer = setTimeout(() => {
        if (state.scanner === scanner && !handled) {
          scanStatus(t("scanner.camera.noCodeDetectedHint"), 'warning');
        }
      }, 6500);
    }
    catch (err) {
      if (sequence !== scannerSequence) {
        return;
      }
      scanStatus(t('scanner.errors.unavailable', {error: scanError(err)}), 'error');
      stopScan();
    }
  }

  /**
   * Decodes an uploaded image and resolves its inventory code without using the camera.
   *
   * @param {File|undefined} file Uploaded barcode or QR image.
   * @return {Promise<void>} Completion of the scanner operation.
   */
  async function scanImage(file) {
    if (!file) {
      return;
    }
    const assign = !!state.scanReturn;
    const onPairing = pairingHandler;
    const modal = state.modal;
    const initialSequence = scannerSequence;
    try {
      const Html5Qrcode = await loadScannerLibrary();
      if (initialSequence !== scannerSequence || state.modal !== modal || !query('#scan-reader')) return;
      const sequence = scannerSequence + 1;
      await stopScan();
      if (sequence !== scannerSequence || state.modal !== modal) return;
      scanStatus(t("scanner.status.analyzingImage"));
      const engine = new Html5Qrcode('scan-reader', {
        formatsToSupport: supportedFormats(window.Html5QrcodeSupportedFormats, Boolean(onPairing)),
        useBarCodeDetectorIfSupported: false,
      }, false);
      state.scanner = {engine, };
      const value = onPairing ? await scanPairingImage(engine, file, true,
        () => sequence === scannerSequence && state.modal === modal) : await engine.scanFile(file, true);
      if (value === undefined || sequence !== scannerSequence || state.modal !== modal) return;
      const pairingCode = onPairing ? captureCodeFromUrl(value) : null;
      if (onPairing && !pairingCode) {
        await stopScan();
        if (state.modal === modal) scanStatus(t('quickCapture.invalidPairingQr'), 'error');
        return;
      }
      const field = /** @type {HTMLInputElement} */ (query('[name=manualCode]'));
      if (field) {
        field.value = value;
      }
      scanStatus(onPairing ? t('quickCapture.pairingQrDetected') : t('scanner.status.detected', {code: value}), 'success');
      await stopScan();
      if (state.modal !== modal) return;
      if (onPairing && pairingCode) await onPairing(pairingCode);
      else await resolveCode(value, assign);
    }
    catch (err) {
      if (state.modal === modal) scanStatus(t('scanner.errors.imageUnreadable', {error: scanError(err)}), 'error');
    }
  }
  return {
    scanCode, scanImage, stopScan,
  };
}
