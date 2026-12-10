import {wrapReportText} from '../insurance/pdf.js';

// A4 landscape in PDF points. Fixed light print equivalents of the WCM tokens.
export const MM = 72 / 25.4;
export const PAGE_WIDTH = 297 * MM;
export const PAGE_HEIGHT = 210 * MM;
export const RADIUS = 29 * MM;
export const CLEARANCE = 10 * MM;
export const HEADER_RULE = 20 * MM;
export const FOOTER_RULE = 199 * MM;
export const PRINT = Object.freeze({navy: '#092039', gold: '#bd9862', goldLight: '#dfc7a6', kicker: '#855f30', muted: '#5f6872'});
const OUTER_STROKE = 1.05;
const NUMBER_SIZE = 16.5;
const NUMBER_BASELINE = 5.4;
const NUMBER_MASK_WIDTH = 26.1;
const NUMBER_MASK_HEIGHT = 20;
const NUMBER_MASK_TOP = 8;

/** @typedef {{x: number, y: number}} Center */
/** @typedef {{left: number, top: number, right: number, bottom: number}} Bounds */
/** @typedef {(text: string, size: number, serif: boolean) => number} Measure */
/** @typedef {{text: string, x: number, y: number, size: number, serif: boolean, color: string}} TextLine */
/** @typedef {import('./model.js').FlightSample} FlightSample */
/** @typedef {{center: Center, number: TextLine, mask: Bounds, lines: TextLine[]}} Glass */
/** @typedef {{glasses: Glass[], list: TextLine[], listBounds: Bounds, available: {top: number, bottom: number}}} SheetLayout */

/**
 * Reproduces the approved one- through six-position arcs, with 58 mm rings
 * and a constant 68.5 mm chord between adjacent glass centers.
 * @param {number} count Number of samples, from one to six.
 * @return {Center[]} Glass centers ordered left to right, in PDF points.
 */
export function glassCenters(count) {
  if (!Number.isInteger(count) || count < 1 || count > 6) throw new RangeError('Invalid flight size');
  if (count < 3) return Array.from({length: count}, (_, i) => ({x: (148.5 + (i - (count - 1) / 2) * 68.5) * MM, y: 82 * MM}));
  const step = (count <= 4 ? 24 : count === 5 ? 34 : 36) * Math.PI / 180;
  const arcRadius = 68.5 * MM / (2 * Math.sin(step / 2));
  const top = [0, 0, 0, 69, 65, 57, 55][count] * MM;
  const highest = Math.cos(count % 2 ? 0 : step / 2);
  return Array.from({length: count}, (_, i) => {
    const angle = (i - (count - 1) / 2) * step;
    return {x: PAGE_WIDTH / 2 + arcRadius * Math.sin(angle), y: top + arcRadius * (highest - Math.cos(angle))};
  });
}

/**
 * Returns a conservative text box in the standard PDF fonts, using approved
 * line metrics with padding for font substitution and Unicode glyphs.
 * @param {TextLine} line Text and baseline.
 * @param {Measure} measure Width measurement for the same print face.
 * @return {Bounds} Box relative to the page origin.
 */
export function textBounds(line, measure) {
  const ascent = line.serif ? 0.90 : 1.0;
  return {left: line.x, top: line.y - line.size * ascent, right: line.x + measure(line.text, line.size, line.serif), bottom: line.y + line.size * 0.24};
}

/**
 * Combines the nonempty list of text boxes into its enclosing rectangle.
 * @param {TextLine[]} lines Nonempty text layout.
 * @param {Measure} measure Text width measurement.
 * @return {Bounds} Enclosing bounds.
 */
function boundsOf(lines, measure) {
  const boxes = lines.map(line => textBounds(line, measure));
  return {left: Math.min(...boxes.map(b => b.left)), top: Math.min(...boxes.map(b => b.top)), right: Math.max(...boxes.map(b => b.right)), bottom: Math.max(...boxes.map(b => b.bottom))};
}

/**
 * Wraps only nonempty text and balances two-line titles without removing words.
 * @param {string} text Original text.
 * @param {number} width Available width in points.
 * @param {(text: string) => number} measure Width in the chosen font.
 * @param {boolean=} balance Whether to balance a two-line heading.
 * @return {string[]} Wrapped text with no empty optional lines.
 */
function wrap(text, width, measure, balance = false) {
  if (!text.trim()) return [];
  const lines = wrapReportText(text, width, measure);
  if (!balance || lines.length !== 2) return lines;
  const words = text.trim().split(/\s+/u);
  let best = lines;
  let score = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const aw = measure(a), bw = measure(b);
    if (aw > width || bw > width) continue;
    const next = Math.abs(aw - bw) + (words.length - i === 1 ? 120 : 0) + (a.endsWith('/') || /^[/-]/u.test(b) ? 35 : 0) - (a.endsWith(' -') ? 25 : 0);
    if (next < score) {best = [a, b]; score = next;}
  }
  return best;
}

/**
 * Centers the distillery, release name and optional metadata as one unit.
 * Long text wraps; exceptionally dense blocks can use a smaller font.
 * @param {FlightSample} sample Already localized sample identity and metadata.
 * @param {Center} center Glass center.
 * @param {Measure} measure Text width measurement.
 * @return {TextLine[]|null} Lines contained in the inner ring, or null if too long.
 */
function glassText(sample, center, measure) {
  for (const scale of [1, 0.96, 0.92, 0.88, 0.84, 0.8, 0.76, 0.72]) {
    const blocks = [
      {text: sample.distillery || '', size: 10.5, lead: 11.97, color: PRINT.kicker, serif: false, gap: 5},
      {text: sample.circleTitle || sample.title, size: 15, lead: 16.2, color: PRINT.navy, serif: true, gap: 7},
      {text: sample.cask, size: 10.5, lead: 11.97, color: PRINT.navy, serif: false, gap: 4},
      {text: sample.facts, size: 9.5, lead: 10.83, color: PRINT.muted, serif: false, gap: 3},
      {text: sample.years, size: 9, lead: 10.26, color: PRINT.muted, serif: false, gap: 0},
    ].filter(b => b.text.trim()).map(b => ({...b, size: b.size * scale, lead: b.lead * scale, gap: b.gap * scale}));
    for (const width of [132, 124, 116, 108]) {
      const lines = [];
      let y = 0;
      for (const block of blocks) {
        const wrapped = wrap(block.text, width, text => measure(text, block.size, block.serif), block.serif);
        for (const [j, text] of wrapped.entries()) lines.push({text, x: center.x - measure(text, block.size, block.serif) / 2, y: y + block.size + j * block.lead, size: block.size, serif: block.serif, color: block.color});
        y += block.size * 1.24 + (wrapped.length - 1) * block.lead + block.gap;
      }
      const box = boundsOf(lines, measure);
      const offset = center.y - (box.top + box.bottom) / 2;
      for (const line of lines) line.y += offset;
      if (lines.every(line => {
        const b = textBounds(line, measure);
        return [b.left, b.right].every(x => [b.top, b.bottom].every(y => Math.hypot(x - center.x, y - center.y) <= RADIUS - 9));
      })) return lines;
    }
  }
  return null;
}

/**
 * Determines the available continuous vertical interval below the glass arc
 * for a list of the given horizontal footprint. Ring labels also reserve room.
 * @param {Bounds} box Horizontal text bounds before vertical positioning.
 * @param {Glass[]} glasses Glass centers and number masks.
 * @return {{top: number, bottom: number}} Safe content interval, in points.
 */
function listInterval(box, glasses) {
  let top = HEADER_RULE + CLEARANCE;
  for (const {center, mask} of glasses) {
    const dx = Math.max(box.left - center.x, center.x - box.right, 0);
    const radius = RADIUS + OUTER_STROKE / 2 + CLEARANCE;
    if (dx < radius) top = Math.max(top, center.y + Math.sqrt(radius ** 2 - dx ** 2));
    const labelDx = Math.max(box.left - mask.right, mask.left - box.right, 0);
    if (labelDx < CLEARANCE) top = Math.max(top, mask.bottom + Math.sqrt(CLEARANCE ** 2 - labelDx ** 2));
  }
  return {top, bottom: FOOTER_RULE - CLEARANCE - 0.225};
}

/**
 * Sets the common left-aligned text and number axes, using the reference
 * typographic sizes and spacing at scale one.
 * @param {FlightSample[]} samples Ordered sample identities.
 * @param {Measure} measure Width measurement.
 * @param {number} width Candidate wrapping width.
 * @param {number} scale Font and leading scale for unusually long names.
 * @return {TextLine[]} List lines, before centering in the available interval.
 */
function listLines(samples, measure, width, scale) {
  const size = 13.5 * scale, subSize = 9.5 * scale;
  const titleLead = 16.3 * scale, subLead = 12.4 * scale;
  const rows = samples.map(sample => ({
    title: wrap(sample.title, width, text => measure(text, size, true), true),
    subtitle: wrap(sample.subtitle, width, text => measure(text, subSize, false)),
  }));
  const maxWidth = Math.max(...rows.flatMap(row => [...row.title.map(text => measure(text, size, true)), ...row.subtitle.map(text => measure(text, subSize, false))]));
  const numberWidth = measure('06', size, true), gutter = 11.5;
  const x = (PAGE_WIDTH - numberWidth - gutter - maxWidth) / 2;
  const textX = x + numberWidth + gutter;
  let y = 0;
  const lines = [];
  for (const [i, row] of rows.entries()) {
    const number = String(i + 1).padStart(2, '0');
    const baseline = y + size * 0.90;
    lines.push({text: number, x: x + numberWidth - measure(number, size, true), y: baseline, size, serif: true, color: PRINT.kicker});
    for (const [j, text] of row.title.entries()) lines.push({text, x: textX, y: baseline + j * titleLead, size, serif: true, color: PRINT.navy});
    y += row.title.length * titleLead;
    if (row.subtitle.length) {
      y += 4;
      for (const [j, text] of row.subtitle.entries()) lines.push({text, x: textX, y: y + subSize + j * subLead, size: subSize, serif: false, color: PRINT.muted});
      y += row.subtitle.length * subLead;
    }
    y += 7.5;
  }
  return lines;
}

/**
 * Computes the approved numbered double rings and a vertically centered list.
 * Wider wrapping and bounded font reduction are attempted only when the
 * preferred layout does not fit. Never truncate names or silently overlap.
 * @param {FlightSample[]} samples One to six ordered samples.
 * @param {Measure} measure Actual print font width measurement.
 * @return {SheetLayout|null} Collision-free layout, or null if the text cannot fit on one sheet.
 */
export function layoutFlightSheet(samples, measure) {
  const centers = glassCenters(samples.length);
  const glasses = centers.map((center, i) => {
    const text = String(i + 1).padStart(2, '0');
    const baseline = center.y + RADIUS + NUMBER_BASELINE;
    const number = {text, x: center.x - measure(text, NUMBER_SIZE, true) / 2, y: baseline, size: NUMBER_SIZE, serif: true, color: PRINT.kicker};
    const mask = {left: center.x - NUMBER_MASK_WIDTH / 2, right: center.x + NUMBER_MASK_WIDTH / 2, top: center.y + RADIUS - NUMBER_MASK_TOP, bottom: center.y + RADIUS - NUMBER_MASK_TOP + NUMBER_MASK_HEIGHT};
    return {center, number, mask, lines: glassText(samples[i], center, measure)};
  });
  if (glasses.some(glass => glass.lines === null)) return null;
  for (const scale of [1, 0.95, 0.9, 0.85, 0.8]) {
    for (const width of [216, 240, 264, 288, 312]) {
      const list = listLines(samples, measure, width, scale);
      const box = boundsOf(list, measure);
      const available = listInterval(box, glasses);
      if (available.bottom - available.top < box.bottom - box.top) continue;
      const offset = (available.top + available.bottom - box.top - box.bottom) / 2;
      for (const line of list) line.y += offset;
      return {glasses, list, listBounds: boundsOf(list, measure), available};
    }
  }
  return null;
}
