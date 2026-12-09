import {TextPdf, renderGlyph, wrapReportText} from '../insurance/pdf.js';
import {resourceUrl} from '../../ui/resource-url.js';
import {t} from '../../i18n/index.js';
import {MM, PAGE_WIDTH, RADIUS, HEADER_RULE, FOOTER_RULE, PRINT, layoutFlightSheet} from './layout.js';
import {FLAVOR_AXES} from '../../../../shared/flavor-profile.js';
import {QR_SIZE, drawFlightQr} from './qr.js';
import {NOTES_WIDTH, NOTES_HEADER_RULE, NOTES_FOOTER_RULE, layoutNotePages} from './notes-layout.js';

/** @typedef {import('./model.js').FlightSheet} FlightSheet */
/** @typedef {import('./layout.js').TextLine} TextLine */

/**
 * Creates the standard print-font measurement used by the native PDF writer.
 * @param {CanvasRenderingContext2D} context Browser text measuring context.
 * @return {import('./layout.js').Measure} Text width in PDF points.
 */
function fontMeasurement(context) {
  return (text, size, serif) => {
    context.font = `${size}px ${serif ? 'Times New Roman, serif' : 'Arial, sans-serif'}`;
    return context.measureText(text).width;
  };
}

/**
 * Places one selectable line using the same measurement and Unicode fallback
 * as the existing WCM insurance PDF renderer.
 * @param {TextPdf} pdf Native PDF writer.
 * @param {TextLine} line Positioned text.
 * @param {import('./layout.js').Measure} measure Font measurement.
 */
function drawText(pdf, line, measure) {
  pdf.text(line.text, line.x, line.y, line.size, false, value => measure(value, line.size, line.serif), (value, bold) => renderGlyph(value, bold, line.serif, false, t('tastingFlights.sheetFailed')), line.serif, line.color);
}

/**
 * Draws the real simplified app icon in the print accent, on white. The
 * original same-origin asset is reused rather than a second logo definition.
 * @param {TextPdf} pdf Native PDF writer.
 * @return {Promise<number>} Registered footer image resource.
 */
async function registerBrandIcon(pdf) {
  const response = await fetch(resourceUrl('/assets/app-icon.svg'), {credentials: 'same-origin'});
  if (!response.ok) throw Error(t('tastingFlights.sheetFailed'));
  const url = URL.createObjectURL(await response.blob());
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const context = canvas.getContext('2d');
  if (!context) throw Error(t('tastingFlights.sheetFailed'));
  context.drawImage(image, 0, 0, 160, 160);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = PRINT.kicker;
  context.fillRect(0, 0, 160, 160);
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 160, 160);
  /** @type {Blob} */
  const jpeg = await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error(t('tastingFlights.sheetFailed'))), 'image/jpeg', 0.95));
  return pdf.registerImage(jpeg, 160, 160);
}

/**
 * Fits a potentially long flight name in the approved header while preserving
 * a separate date column and the circle geometry.
 * @param {FlightSheet} model Localized flight snapshot.
 * @param {import('./layout.js').Measure} measure Font measurement.
 * @param {number=} pageWidth Page width in points.
 * @param {boolean=} includeQr Reserve the landscape header QR and label.
 * @return {TextLine[]|null} Header text, or null if it cannot be printed safely.
 */
function headerLines(model, measure, pageWidth = PAGE_WIDTH, includeQr = false) {
  const left = 10 * MM, right = pageWidth - left - (includeQr ? QR_SIZE + 7 : 0);
  const dateX = right - measure(model.date, 12, false);
  const label = includeQr ? t('tastingFlights.sheetQrFlight') : '';
  const labelX = right - measure(label, 8, false);
  for (const size of [22, 20, 18, 16, 14, 12]) {
    const lines = wrapReportText(model.title, Math.min(dateX, labelX) - left - 20, text => measure(text, size, true));
    const height = size * 1.14 * lines.length;
    if (height > 39 || lines.length > 3) continue;
    const baseline = 42.5 - (lines.length - 1) * size * 1.14;
    const result = [...lines.map((text, i) => ({text, x: left, y: baseline + i * size * 1.14, size, serif: true, color: PRINT.navy})), {text: model.date, x: dateX, y: includeQr ? 33.5 : 41, size: 12, serif: false, color: PRINT.muted}];
    if (includeQr) result.push({text: label, x: labelX, y: 45.5, size: 8, serif: false, color: PRINT.muted});
    return result;
  }
  return null;
}

/**
 * Builds a searchable vector A4 landscape tasting sheet, followed optionally
 * by blank A4 portrait worksheets. No stored personal notes, rating data,
 * photographs, external requests or print dialog.
 * @param {FlightSheet} model Persisted flight snapshot with localized sample data.
 * @param {number=} notesDensity Fixed note layout slots per page; zero for glass sheet only.
 * @param {import('./qr.js').FlightSheetLinks|null=} links Optional ordinary flight and sample links; null omits all QR codes.
 * @return {Promise<Blob>} Complete PDF ready for a native download.
 */
export async function buildFlightSheet(model, notesDensity = 0, links = null) {
  if (links && links.sampleUrls.length !== model.samples.length) throw Error(t('tastingFlights.sheetFailed'));
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw Error(t('tastingFlights.sheetFailed'));
  const measure = fontMeasurement(context);
  const layout = layoutFlightSheet(model.samples, measure);
  const header = headerLines(model, measure, PAGE_WIDTH, Boolean(links));
  if (!layout || !header) throw Error(t('tastingFlights.sheetTooLong'));
  const notes = layoutNotePages(model.samples, notesDensity, measure, {
    axes: FLAVOR_AXES.map(axis => t(`flavor.axis.${axis}`)),
    categories: [t('forms.bottling.nose'), t('forms.bottling.palate'), t('forms.bottling.finish')],
    rating: t('tasting.rating'), comment: t('tasting.ratingComment'),
  }, Boolean(links));
  const noteHeader = notes?.length ? headerLines(model, measure, NOTES_WIDTH) : null;
  if (!notes || (notes.length && !noteHeader)) throw Error(t('tastingFlights.sheetNotesTooLong'));
  const pdf = new TextPdf('landscape');
  const left = 10 * MM, right = PAGE_WIDTH - left;
  pdf.rect(left, HEADER_RULE - 0.375, right - left, 0.75, PRINT.gold);
  pdf.rect(left, FOOTER_RULE - 0.225, right - left, 0.45, PRINT.goldLight);
  for (const line of header) drawText(pdf, line, measure);
  if (links) drawFlightQr(pdf, links.flightUrl, right - QR_SIZE, 17.5);
  for (const glass of layout.glasses) {
    const {x, y} = glass.center;
    pdf.circle(x, y, RADIUS, PRINT.gold, 1.05);
    pdf.circle(x, y, RADIUS - 1.6 * MM, PRINT.goldLight, 0.48);
    const {left, top, right, bottom} = glass.mask;
    pdf.rect(left, top, right - left, bottom - top, '#ffffff');
    drawText(pdf, glass.number, measure);
    for (const line of glass.lines) drawText(pdf, line, measure);
  }
  for (const line of layout.list) drawText(pdf, line, measure);
  const brandIcon = await registerBrandIcon(pdf);
  pdf.placeImage(brandIcon, 27, 565.5, 18, 18);
  drawText(pdf, {text: model.brand, x: 49, y: 578.3, size: 8.4, serif: false, color: PRINT.navy}, measure);
  drawText(pdf, {text: model.count, x: right - measure(model.count, 8.4, false), y: 578.3, size: 8.4, serif: false, color: PRINT.muted}, measure);
  pdf.addPage();
  if (notes.length) {
    pdf.setPointPage('portrait');
    const noteRight = NOTES_WIDTH - left;
    for (const page of notes) {
      pdf.rect(left, NOTES_HEADER_RULE - 0.375, noteRight - left, 0.75, PRINT.gold);
      pdf.rect(left, NOTES_FOOTER_RULE - 0.225, noteRight - left, 0.45, PRINT.goldLight);
      for (const line of noteHeader) drawText(pdf, line, measure);
      drawText(pdf, {text: t('tasting.notes'), x: left, y: 20.8 * MM, size: 11, serif: false, color: PRINT.muted}, measure);
      for (const stroke of [...page.dividers, ...page.blocks.flatMap(block => block.strokes)]) pdf.line(stroke.x1, stroke.y1, stroke.x2, stroke.y2, stroke.color, stroke.width);
      for (const block of page.blocks) {
        for (const line of block.texts) drawText(pdf, line, measure);
        if (links && block.qrBounds) drawFlightQr(pdf, links.sampleUrls[block.sampleIndex], block.qrBounds.left, block.qrBounds.top);
      }
      pdf.placeImage(brandIcon, 9 * MM, 287.5 * MM, 7 * MM, 7 * MM);
      drawText(pdf, {text: model.brand, x: 17.5 * MM, y: 292.4 * MM, size: 8.4, serif: false, color: PRINT.navy}, measure);
      const count = t('tastingFlights.sheetCount', {count: page.blocks.length});
      drawText(pdf, {text: count, x: noteRight - measure(count, 8.4, false), y: 292.4 * MM, size: 8.4, serif: false, color: PRINT.muted}, measure);
      pdf.addPage();
    }
  }
  return pdf.finish();
}
