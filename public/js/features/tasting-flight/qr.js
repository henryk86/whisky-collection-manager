import {flightEntries} from '../../../../shared/tasting-flights.js';
import {routeUrl} from '../../navigation/routes.js';
import {encodeQr} from '../../vendor/qrcode/encoder.mjs';
import {MM} from './layout.js';

export const QR_SIZE = 12 * MM;
const QUIET_MODULES = 4;

/** @typedef {{flightUrl: string, sampleUrls: string[]}} FlightSheetLinks */
/** @typedef {import('../../../../shared/types.js').Collection} Collection */
/** @typedef {import('../../../../shared/types.js').TastingFlight} TastingFlight */

/**
 * Builds ordinary absolute WCM links, in exactly the printed serving order.
 * Planned releases without a uniquely associated saved tasting link back to
 * the flight. No temporary edit IDs, credentials, or pairing tokens are used.
 * @param {Collection} collection Current inventory and recorded tastings.
 * @param {TastingFlight} flight Persisted flight being exported.
 * @param {string} base Current application document URL.
 * @return {FlightSheetLinks} Flight and per-sample HTTP(S) destinations.
 */
export function flightSheetLinks(collection, flight, base) {
  const origin = new URL(base).origin;
  const flightUrl = new URL(routeUrl('tasting-flight', flight.id), origin).href;
  const refs = flightEntries(collection, flight);
  const planned = flight.planItems || [];
  const ordered = planned.length ? planned.map(item => {
    const matches = refs.filter(ref => ref.external === false && ref.bottling.id === item.bottlingId);
    return matches.length === 1 ? matches[0] : null;
  }) : refs;
  return {flightUrl, sampleUrls: ordered.map(ref => {
    if (!ref) return flightUrl;
    const path = ref.external === true ? routeUrl('external-tasting', ref.record.id, {flightId: flight.id}) :
      routeUrl('tasting', ref.bottling.id, {tastingId: ref.record.id, flightId: flight.id});
    return new URL(path, origin).href;
  })};
}

/**
 * Draws a true vector QR symbol including its opaque four-module quiet zone.
 * Black modules on white maximize contrast for printing and scanning.
 * Contiguous dark modules in each row share a rectangle; no raster resampling.
 * @param {import('../insurance/pdf.js').TextPdf} pdf Native PDF writer.
 * @param {string} url Absolute WCM destination.
 * @param {number} x Left edge of the complete symbol in PDF points.
 * @param {number} y Top edge of the complete symbol in PDF points.
 */
export function drawFlightQr(pdf, url, x, y) {
  const matrix = encodeQr(url);
  const moduleSize = QR_SIZE / (matrix.length + 2 * QUIET_MODULES);
  pdf.rect(x, y, QR_SIZE, QR_SIZE, '#ffffff');
  const rectangles = [];
  for (const [row, cells] of matrix.entries()) {
    for (let col = 0; col < cells.length;) {
      if (!cells[col]) {col++; continue;}
      let end = col + 1;
      while (end < cells.length && cells[end]) end++;
      rectangles.push({x: x + (col + QUIET_MODULES) * moduleSize, y: y + (row + QUIET_MODULES) * moduleSize, w: (end - col) * moduleSize, h: moduleSize});
      col = end;
    }
  }
  pdf.fillRectangles(rectangles, '#000000');
  pdf.link(url, x, y, QR_SIZE, QR_SIZE);
}
