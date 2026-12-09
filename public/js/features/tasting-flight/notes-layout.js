import {FLAVOR_AXES} from '../../../../shared/flavor-profile.js';
import {wrapReportText} from '../insurance/pdf.js';
import {MM, PRINT, textBounds} from './layout.js';
import {notePageGroups} from './notes-options.js';
import {QR_SIZE} from './qr.js';

// A4 portrait. Dimensions in millimeters, font sizes/strokes in points.
export const NOTES_WIDTH = 210 * MM;
export const NOTES_HEADER_RULE = 24.5 * MM;
export const NOTES_FOOTER_RULE = 286 * MM;
const TOP = 29, BOTTOM = 282.5, GAP = 4.5;
export const NOTE_CLEARANCE = 4 * MM;
const LINE = '#c8c8c2', GRID = '#b3b6b8';

/** @typedef {import('./layout.js').TextLine} TextLine */
/** @typedef {import('./layout.js').Measure} Measure */
/** @typedef {import('./model.js').FlightSample} FlightSample */
/** @typedef {{x1: number, y1: number, x2: number, y2: number, color: string, width: number}} Stroke */
/** @typedef {{texts: TextLine[], strokes: Stroke[]}} Drawing */
/** @typedef {{axes: string[], categories: string[], rating: string, comment: string}} NoteLabels */
/** @typedef {{sampleIndex: number, bounds: import('./layout.js').Bounds, radarRadius: number, radarBounds: import('./layout.js').Bounds, writingRows: number, firstWritingTop: number, lastWritingLine: number, ratingTop: number, qrBounds?: import('./layout.js').Bounds, texts: TextLine[], strokes: Stroke[]}} NoteBlock */
/** @typedef {{blocks: NoteBlock[], dividers: Stroke[]}} NotePage */

/**
 * Appends a measured text line, using millimeter coordinates from the top.
 * @param {Drawing} drawing Output drawing.
 * @param {Measure} measure Print font measurement.
 * @param {number} x Anchor x in mm.
 * @param {number} y Baseline in mm.
 * @param {string} text Plain text.
 * @param {number} size Font size in points.
 * @param {boolean} serif Use the title face.
 * @param {string} color Print color.
 * @param {'left'|'center'|'right'=} align Horizontal anchor.
 */
function text(drawing, measure, x, y, text, size, serif, color, align = 'left') {
  const width = measure(text, size, serif);
  drawing.texts.push({text, x: x * MM - (align === 'center' ? width / 2 : align === 'right' ? width : 0), y: y * MM, size, serif, color});
}

/**
 * Appends one ruled writing line or radar segment.
 * @param {Stroke[]} strokes Output lines.
 * @param {number} x1 Start x in mm.
 * @param {number} y1 Start y in mm.
 * @param {number} x2 End x in mm.
 * @param {number} y2 End y in mm.
 * @param {string=} color Stroke color.
 * @param {number=} width Stroke width in points.
 */
function line(strokes, x1, y1, x2, y2, color = LINE, width = 0.45) {
  strokes.push({x1: x1 * MM, y1: y1 * MM, x2: x2 * MM, y2: y2 * MM, color, width});
}

/**
 * Draws the same clockwise axes as the WCM editor, with five grid rings and
 * explicit scale labels. No scores, filled polygon or stored tasting data.
 * @param {Drawing} drawing Output geometry.
 * @param {Measure} measure Print font measurement.
 * @param {number} cx Radar center x in mm.
 * @param {number} cy Radar center y in mm.
 * @param {number} radius Radar radius in mm.
 * @param {number} size Axis label size in points.
 * @param {string[]} labels Localized labels in FLAVOR_AXES order.
 * @return {import('./layout.js').Bounds} Bounds including the surrounding axis labels.
 */
function radar(drawing, measure, cx, cy, radius, size, labels) {
  /**
   * Calculates a point on the fixed clockwise scale, starting at the top.
   * @param {number} index Axis index.
   * @param {number} score Value from zero to ten.
   * @return {{x: number, y: number}} Point in mm.
   */
  const point = (index, score) => {
    const angle = index * 2 * Math.PI / FLAVOR_AXES.length;
    return {x: cx + Math.sin(angle) * radius * score / 10, y: cy - Math.cos(angle) * radius * score / 10};
  };
  const firstText = drawing.texts.length;
  for (const score of [2, 4, 6, 8, 10]) {
    for (let i = 0; i < FLAVOR_AXES.length; i++) {
      const a = point(i, score), b = point((i + 1) % FLAVOR_AXES.length, score);
      line(drawing.strokes, a.x, a.y, b.x, b.y, score === 10 ? PRINT.gold : GRID, score === 10 ? 0.7 : 0.38);
    }
  }
  for (const [i, label] of labels.entries()) {
    const a = point(i, 10);
    line(drawing.strokes, cx, cy, a.x, a.y, GRID, 0.4);
    const angle = i * 2 * Math.PI / FLAVOR_AXES.length;
    const side = Math.sin(angle);
    const anchor = side > 0.3 ? 'left' : side < -0.3 ? 'right' : 'center';
    text(drawing, measure, cx + side * (radius + 2.3), cy - Math.cos(angle) * (radius + 2.3) + (i === 0 ? -0.8 : i === FLAVOR_AXES.length / 2 ? 2.5 : 0.85), label, size, false, PRINT.muted, anchor);
  }
  for (const score of [0, 2, 4, 6, 8, 10]) {
    text(drawing, measure, cx + 1.15, cy - radius * score / 10 + 0.9, String(score), size < 8 ? 6.1 : 7, false, PRINT.muted);
  }
  const boxes = drawing.texts.slice(firstText).map(value => textBounds(value, measure));
  return {
    left: Math.min((cx - radius) * MM, ...boxes.map(b => b.left)),
    right: Math.max((cx + radius) * MM, ...boxes.map(b => b.right)),
    top: Math.min((cy - radius) * MM, ...boxes.map(b => b.top)),
    bottom: Math.max((cy + radius) * MM, ...boxes.map(b => b.bottom)),
  };
}

/**
 * Wraps the entire identity with a shared left axis. The first line carries the
 * original flight number. Optional subtitles are omitted rather than reserved.
 * @param {Drawing} drawing Output text.
 * @param {Measure} measure Print font measurement.
 * @param {FlightSample} sample Original sample.
 * @param {number} index Zero-based serving position.
 * @param {number} x Card left in mm.
 * @param {number} y Card top in mm.
 * @param {number} w Card width in mm.
 * @param {number} size Title font in points.
 * @param {number} subtitleSize Subtitle font in points.
 * @return {number} Bottom of the identity in mm.
 */
function identity(drawing, measure, sample, index, x, y, w, size, subtitleSize) {
  const offset = size >= 13 ? 9 : 7.8;
  const left = x + offset;
  const width = (w - offset) * MM;
  const baseline = y + size / MM;
  text(drawing, measure, x, baseline, String(index + 1).padStart(2, '0'), size, true, PRINT.kicker);
  const title = wrapReportText(sample.title, width, value => measure(value, size, true));
  const pitch = size / MM * 1.14;
  for (const [i, value] of title.entries()) text(drawing, measure, left, baseline + i * pitch, value, size, true, PRINT.navy);
  let bottom = baseline + (title.length - 1) * pitch + size / MM * 0.24;
  if (sample.subtitle) {
    bottom += 0.8;
    for (const value of wrapReportText(sample.subtitle, width, value => measure(value, subtitleSize, false))) {
      text(drawing, measure, left, bottom + subtitleSize / MM, value, subtitleSize, false, PRINT.muted);
      bottom += subtitleSize / MM * 1.24;
    }
  }
  return bottom;
}

/**
 * Adds category labels and writing rules at a consistent handwriting pitch.
 * @param {Drawing} drawing Output drawing.
 * @param {Measure} measure Font measurement.
 * @param {number} x Column left in mm.
 * @param {number} y First rule in mm.
 * @param {number} w Column width in mm.
 * @param {number} rows Lines per category.
 * @param {number} pitch Writing line spacing in mm.
 * @param {number} size Label font in points.
 * @param {string[]} categories Localized categories.
 * @param {number} gap Extra category separation in mm.
 * @return {number} Next available baseline in mm.
 */
function writing(drawing, measure, x, y, w, rows, pitch, size, categories, gap) {
  const labelWidth = Math.max(size >= 9 ? 22 : 19, ...categories.map(label => measure(label, size, false) / MM + 2));
  for (const label of categories) {
    text(drawing, measure, x, y - 1, label, size, false, PRINT.muted);
    for (let i = 0; i < rows; i++) line(drawing.strokes, x + labelWidth, y + i * pitch, x + w, y + i * pitch, LINE, 0.5);
    y += rows * pitch + gap;
  }
  return y;
}

/**
 * Adds a blank numeric score field and its maximum.
 * @param {Drawing} drawing Output drawing.
 * @param {Measure} measure Print font measurement.
 * @param {number} x Column left in mm.
 * @param {number} y Writing baseline in mm.
 * @param {number} w Column width in mm.
 * @param {number} size Label font in points.
 * @param {string} label Localized rating label.
 */
function rating(drawing, measure, x, y, w, size, label) {
  const suffixWidth = measure('/ 100', size, false) / MM;
  const right = x + w - suffixWidth - 3;
  const left = Math.max(x + measure(label, size, false) / MM + 3, right - (w < 70 ? 14 : 21));
  text(drawing, measure, x, y - 1, label, size, false, PRINT.muted);
  line(drawing.strokes, left, y, right, y, LINE, 0.55);
  text(drawing, measure, x + w - 1, y - 1, '/ 100', size, false, PRINT.muted, 'right');
}

/**
 * Checks all text and drawing geometry against a card's actual available area.
 * @param {NoteBlock} block Layout with exact content bounds.
 * @param {Measure} measure Print font measurement.
 * @return {boolean} Whether the card fits without clipping.
 */
function fits(block, measure) {
  const b = block.bounds;
  return block.texts.every(value => {
    const box = textBounds(value, measure);
    return box.left >= b.left - 0.01 && box.right <= b.right + 0.01 && box.top >= b.top - 0.01 && box.bottom <= b.bottom + 0.01;
  }) && block.strokes.every(s => [s.x1, s.x2].every(x => x >= b.left - 0.01 && x <= b.right + 0.01) && [s.y1, s.y2].every(y => y >= b.top - 0.01 && y <= b.bottom + 0.01));
}

/**
 * Builds one card in the approved wide or compact form. For unusually long
 * names, reflow the heading first; smaller type is a last resort and the
 * radar and handwriting space stay at the approved sizes.
 * @param {FlightSample} sample Original release identity.
 * @param {number} index Original serving position.
 * @param {number} x Card left in mm.
 * @param {number} y Card top in mm.
 * @param {number} w Card width in mm.
 * @param {number} h Card height in mm.
 * @param {number} density Selected page density.
 * @param {boolean} compact Whether the card is half width.
 * @param {Measure} measure Print font measurement.
 * @param {NoteLabels} labels Localized labels.
 * @param {boolean} includeQr Reserve the top-right heading area for the QR code.
 * @return {NoteBlock|null} Complete card or a safe overflow failure.
 */
function blockLayout(sample, index, x, y, w, h, density, compact, measure, labels, includeQr) {
  const mode = density;
  const preferredRadius = {1: 29.5, 2: 26, 3: 20, 4: 23, 6: 15.8}[mode];
  const rows = {1: 6, 2: 4, 3: 2, 4: 2, 6: 1}[mode];
  const startSize = {1: 16, 2: 14.5, 3: 14.5, 4: includeQr ? 12 : 13, 6: 11.6}[mode];
  const sizes = [startSize, ...[13, 12, 11, 10.5].filter(size => size < startSize)];
  // Preserve handwriting space and measured clearance. The densest layouts
  // may need a slightly smaller radar for multi-line identities.
  const radii = compact ? [preferredRadius, preferredRadius - 0.6, preferredRadius - 1.2, preferredRadius - 1.8] : [preferredRadius];
  for (const size of sizes) {
    for (const radius of radii) {
      /** @type {NoteBlock} */
      const block = {sampleIndex: index, bounds: {left: x * MM, top: y * MM, right: (x + w) * MM, bottom: (y + h) * MM}, radarRadius: radius * MM, radarBounds: null, writingRows: rows, firstWritingTop: 0, lastWritingLine: 0, ratingTop: 0, texts: [], strokes: []};
      const headingWidth = includeQr ? w - QR_SIZE / MM - 2 : w;
      const bottom = identity(block, measure, sample, index, x, y, headingWidth, size, size >= 13 || (mode === 4 && includeQr) ? 9.4 : 8.2);
      if (includeQr) {
        // Align the visible QR modules approximately with the cap height of
        // the sample number; the quiet zone extends slightly above the ink.
        const top = y * MM + Math.max(0, size * 0.338 - MM);
        block.qrBounds = {left: block.bounds.right - QR_SIZE, top, right: block.bounds.right, bottom: top + QR_SIZE};
      }
      if (compact) {
        const top = Math.max(y + (mode === 4 ? 17 : 13), bottom + 3.2);
        const cy = top + radius + 4.5;
        block.radarBounds = radar(block, measure, x + w / 2, cy, radius, mode === 4 ? 8 : 7.3, labels.axes);
        const labelSize = 8.4;
        const pitch = mode === 4 ? 6 : 5.2;
        const first = (block.radarBounds.bottom + NOTE_CLEARANCE + labelSize) / MM + 1;
        const yy = writing(block, measure, x, first, w, rows, pitch, labelSize, labels.categories, 0);
        block.firstWritingTop = (first - 1) * MM - labelSize;
        block.lastWritingLine = (yy - pitch) * MM;
        const scoreY = (block.lastWritingLine + NOTE_CLEARANCE + labelSize) / MM + 1;
        block.ratingTop = (scoreY - 1) * MM - labelSize;
        rating(block, measure, x, scoreY, w, labelSize, labels.rating);
      } else {
        const top = Math.max(y + 17, bottom + 3);
        const chartX = mode === 1 ? 154 : mode === 2 ? 157 : 159;
        const chartY = top + (mode === 1 ? 40 : mode === 2 ? 36 : 25.5);
        block.radarBounds = radar(block, measure, chartX, chartY, radius, mode < 3 ? 8.5 : 7.7, labels.axes);
        const noteWidth = Math.min(mode === 1 ? 96 : mode === 2 ? 100 : 112, (block.radarBounds.left - NOTE_CLEARANCE) / MM - x);
        const pitch = mode === 1 ? 7 : mode === 2 ? 6.7 : 6.3;
        const first = top + 7;
        const yy = writing(block, measure, x, first, noteWidth, rows, pitch, 9.3, labels.categories, 2);
        block.firstWritingTop = (first - 1) * MM - 9.3;
        block.lastWritingLine = (yy - pitch - 2) * MM;
        const scoreY = (block.lastWritingLine + NOTE_CLEARANCE + 9) / MM + 1;
        block.ratingTop = (scoreY - 1) * MM - 9;
        rating(block, measure, x, scoreY, noteWidth, 9, labels.rating);
        if (mode === 1) {
          const commentY = Math.max(scoreY + 10, (block.radarBounds.bottom + NOTE_CLEARANCE + 10) / MM);
          text(block, measure, x, commentY, labels.comment, 10, false, PRINT.muted);
          for (let rule = commentY + 8; rule < y + h - 2; rule += 7) line(block.strokes, x, rule, x + w, rule, LINE, 0.5);
        }
      }
      if (block.qrBounds) {
        const qr = block.qrBounds;
        if (block.texts.some(value => {
          const box = textBounds(value, measure);
          return box.left < qr.right && box.right > qr.left && box.top < qr.bottom && box.bottom > qr.top;
        }) || block.strokes.some(stroke =>
          Math.min(stroke.x1, stroke.x2) < qr.right && Math.max(stroke.x1, stroke.x2) > qr.left &&
          Math.min(stroke.y1, stroke.y2) < qr.bottom && Math.max(stroke.y1, stroke.y2) > qr.top)) continue;
      }
      if (block.radarBounds.bottom + NOTE_CLEARANCE <= block.bounds.bottom + 0.01 && fits(block, measure)) return block;
    }
  }
  return null;
}

/**
 * Paginates handwritten tasting sheets using the same chosen layout on every
 * page. Unoccupied slots stay blank; a final partial row does not expand.
 * @param {FlightSample[]} samples Ordered flight identities.
 * @param {number} density Fixed number of slots per note sheet, zero for none.
 * @param {Measure} measure Print font measurement.
 * @param {NoteLabels} labels Localized annotation and axis labels.
 * @param {boolean=} includeQr Reserve a 12 mm QR area in each occupied slot.
 * @return {NotePage[]|null} Ordered note page layouts, or null on overflow.
 */
export function layoutNotePages(samples, density, measure, labels, includeQr = false) {
  if (labels.axes.length !== FLAVOR_AXES.length || labels.categories.length !== 3) throw new RangeError('Invalid note labels');
  const pages = [];
  for (const indices of notePageGroups(samples.length, density)) {
    const compact = density > 3;
    const columns = compact ? 2 : 1;
    const rows = density / columns;
    const height = (BOTTOM - TOP - (rows - 1) * GAP) / rows;
    const occupiedRows = Math.ceil(indices.length / columns);
    /** @type {NotePage} */
    const page = {blocks: [], dividers: []};
    for (let row = 0; row < occupiedRows; row++) {
      const y = TOP + row * (height + GAP);
      if (row) line(page.dividers, 10, y - GAP / 2, 200, y - GAP / 2, PRINT.goldLight, 0.45);
      const rowIndices = indices.slice(row * columns, (row + 1) * columns);
      if (rowIndices.length === 2) line(page.dividers, 105, y, 105, y + height, PRINT.goldLight, 0.45);
      for (const [col, index] of rowIndices.entries()) {
        const block = blockLayout(samples[index], index, 10 + col * 99, y, compact ? 91 : 190, height, density, compact, measure, labels, includeQr);
        if (!block) return null;
        page.blocks.push(block);
      }
    }
    pages.push(page);
  }
  return pages;
}
