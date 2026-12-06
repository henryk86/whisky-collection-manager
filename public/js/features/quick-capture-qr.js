import {encodeQr} from '../vendor/qrcode/encoder.mjs';

/**
 * Constructs the same-origin phone link with the pairing code in the fragment,
 * never in the HTTP request URL.
 * @param {string} code Pairing code from the current producer session.
 * @param {string=} base Application document URL.
 * @return {string} Serialized pairing URL.
 */
export function capturePairingUrl(code, base = document.baseURI) {
  const url = new URL('/?view=quick-capture', base);
  url.hash = `wcm-capture=${code}`;
  return url.href;
}

/**
 * Renders an opaque, high-contrast QR symbol with the standard four-module
 * quiet zone. Pixel-aligned modules remain readable in both application themes.
 * @param {string} url ASCII pairing URL.
 * @return {string} Locally generated PNG data URL.
 */
export function captureQrImage(url) {
  const matrix = encodeQr(url);
  const quiet = 4;
  const scale = Math.max(4, Math.floor(400 / (matrix.length + 2 * quiet)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = (matrix.length + 2 * quiet) * scale;
  const context = canvas.getContext('2d');
  if (!context) throw Error('QR canvas unavailable');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
  }));
  return canvas.toDataURL('image/png');
}
