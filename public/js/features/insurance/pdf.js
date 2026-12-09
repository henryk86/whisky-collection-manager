const encoder = new TextEncoder();

/**
 * Wraps paragraphs at word boundaries, splitting only words wider than a line.
 * @param {string} text Untrusted plain report text.
 * @param {number} width Available horizontal space in pixels.
 * @param {(text: string) => number} measure Measures text in the current font.
 * @return {string[]} Wrapped lines, without dropping characters from long words.
 */
export function wrapReportText(text, width, measure) {
  const lines = [];
  let line = '';
  for (const word of String(text).trim().split(/\s+/u)) {
    const combined = line ? `${line} ${word}` : word;
    if (measure(combined) <= width) {line = combined; continue;}
    if (line) {lines.push(line); line = '';}
    for (const char of word) {
      if (line && measure(line + char) > width) {lines.push(line); line = '';}
      line += char;
    }
  }
  lines.push(line);
  return lines;
}

// PDF Base-14 fonts use Windows-1252, not UTF-8. Explicitly map the extra characters.
const extra = '€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ';
/**
 * Returns the WinAnsi byte for a single representable character.
 * @param {string} character One Unicode grapheme.
 * @return {number|null} Byte or null for the Unicode fallback font.
 */
function ansi(character) {
  if (character.length !== 1) return null;
  const code = character.charCodeAt(0);
  if (code >= 32 && code <= 126 || code >= 160 && code <= 255) return code;
  const index = extra.indexOf(character);
  return character !== '\0' && index >= 0 ? index + 128 : null;
}

/**
 * Encodes bytes or UTF-16 code units as safe PDF hexadecimal strings.
 * @param {Array<number>|Uint8Array} values Values to encode.
 * @param {number=} digits Number of hex digits per value.
 * @return {string} Hexadecimal data without delimiters.
 */
function hex(values, digits = 2) {
  return Array.from(values, value => value.toString(16).padStart(digits, '0')).join('');
}

/**
 * Delimits an encoded PDF hexadecimal string (not markup).
 * @param {string} value Hexadecimal data.
 * @return {string} PDF hexadecimal string.
 */
function pdfHex(value) {return '<' + value + '>';}

/** @typedef {{width: number, height: number, left: number, bottom: number, advance: number, units: number, mask: Uint8Array}} Glyph */
/**
 * Converts a trusted hexadecimal palette entry into PDF RGB operands.
 * @param {string} color Six-digit hexadecimal color.
 * @return {string} Three normalized RGB components.
 */
function rgb(color) {
  if (!/^#[a-f\d]{6}$/i.test(color)) throw Error('Invalid PDF color');
  return [1, 3, 5].map(index => (parseInt(color.slice(index, index + 2), 16) / 255).toFixed(4)).join(' ');
}

const WIDTH = 1240;
const HEIGHT = 1754;
const SCALE = 595.28 / WIDTH;

/** Assembles A4 pages with native PDF text, JPEG photographs and Unicode fallback glyphs. */
export class TextPdf {
  /**
   * Reserves the PDF resources and selects the page coordinate system.
   * @param {'portrait'|'landscape'=} orientation Portrait uses the existing report pixel grid; landscape uses A4 points.
   */
  constructor(orientation = 'portrait') {
    this.height = orientation === 'landscape' ? 595.28 : HEIGHT;
    this.scale = orientation === 'landscape' ? 1 : SCALE;
    this.mediaBox = orientation === 'landscape' ? '841.89 595.28' : '595.28 841.89';
    /** @type {BlobPart[]} */
    this.parts = [];
    this.offsets = [0, 0, 0, 0, 0, 0, 0];
    this.pages = [];
    this.length = 0;
    this.commands = [];
    this.images = [];
    /** @type {number[]} */
    this.pageLinks = [];
    this.glyphFonts = new Map();
    this.pageFonts = new Map();
    this.write('%PDF-1.4\n');
  }

  /**
   * Appends PDF syntax or bytes, tracking the exact byte offset.
   * @param {string|Blob} data PDF syntax or binary stream.
   */
  write(data) {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    this.parts.push(bytes);
    this.length += bytes instanceof Blob ? bytes.size : bytes.byteLength;
  }

  /**
   * Starts an indirect PDF object at its recorded byte offset.
   * @param {number} id PDF object number.
   */
  start(id) {
    this.offsets[id] = this.length;
    this.write(`${id} 0 obj\n`);
  }

  /**
   * Writes a text stream and allocates a new indirect object number.
   * @param {string} content ASCII PDF commands or mapping data.
   * @return {number} Stream object number.
   */
  stream(content) {
    const id = this.offsets.length;
    this.start(id);
    this.write(`<< /Length ${encoder.encode(content).length} >>\nstream\n${content}\nendstream\nendobj\n`);
    return id;
  }

  /**
   * Registers a reusable Type 3 fallback glyph with an explicit Unicode mapping.
   * The browser supplies only a monochrome glyph mask, never a rasterized page.
   * @param {string} character Unicode grapheme, potentially outside WinAnsi.
   * @param {boolean} bold Font weight.
   * @param {(text: string, bold: boolean) => Glyph} render Local glyph renderer, with its em size in pixels.
   * @param {boolean=} serif Distinguish serif fallback glyphs.
   * @param {boolean=} italic Distinguish italic fallback glyphs.
   * @return {number} PDF font object number.
   */
  fallback(character, bold, render, serif = false, italic = false) {
    const key = `${serif}:${italic}:${bold}:${character}`;
    if (this.glyphFonts.has(key)) return this.glyphFonts.get(key);
    const {width, height, left, bottom, advance, units, mask} = render(character, bold);
    const right = left + width, top = bottom + height;
    const proc = this.stream(`${advance} 0 ${left} ${bottom} ${right} ${top} d1\nq ${width} 0 0 ${height} ${left} ${bottom} cm\nBI /W ${width} /H ${height} /IM true /BPC 1 /D [1 0] /F /AHx ID\n${hex(mask)}>\nEI\nQ`);
    const unicode = hex(Array.from({length: character.length}, (_, index) => character.charCodeAt(index)), 4);
    const cmap = this.stream(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /WCMUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<01> <01>\nendcodespacerange\n1 beginbfchar\n<01> ${pdfHex(unicode)}\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`);
    const id = this.offsets.length;
    this.start(id);
    this.write(`<< /Type /Font /Subtype /Type3 /FontBBox [${left} ${bottom} ${right} ${top}] /FontMatrix [${1 / units} 0 0 ${1 / units} 0 0] /CharProcs << /glyph ${proc} 0 R >> /Encoding << /Type /Encoding /Differences [1 /glyph] >> /FirstChar 1 /LastChar 1 /Widths [${advance}] /Resources << >> /ToUnicode ${cmap} 0 R >>\nendobj\n`);
    this.glyphFonts.set(key, id);
    return id;
  }

  /**
   * Adds selectable text at a top-origin baseline in the report's logical pixel coordinates.
   * @param {string} text Plain text, not PDF syntax.
   * @param {number} x Horizontal position.
   * @param {number} y Baseline from the top.
   * @param {number} size Font size in logical pixels.
   * @param {boolean} bold Font weight.
   * @param {(text: string) => number} measure Browser measurement for the selected font.
   * @param {(text: string, bold: boolean) => Glyph} render Unicode glyph fallback.
   * @param {boolean=} serif Use the standard serif font.
   * @param {string=} color Trusted six-digit print color.
   * @param {boolean=} italic Use the italic serif brand face.
   */
  text(text, x, y, size, bold, measure, render, serif = false, color = '#1e3245', italic = false) {
    const font = italic ? 6 : serif ? 5 : bold ? 4 : 3;
    let prefix = '', run = '', bytes = [];
    const segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
    for (const {segment} of segmenter.segment(text)) {
      const byte = ansi(segment);
      if (byte !== null) {run += segment; bytes.push(byte); continue;}
      if (bytes.length) {
        this.textRun(font, bytes, x + measure(prefix), y, size, color);
        prefix += run;
        run = ''; bytes = [];
      }
      const glyph = this.fallback(segment, bold, render, serif, italic);
      this.textRun(glyph, [1], x + measure(prefix), y, size, color);
      prefix += segment;
    }
    if (bytes.length) this.textRun(font, bytes, x + measure(prefix), y, size, color);
  }

  /**
   * Adds one encoded text run and records its page font resource.
   * @param {number} font PDF font object.
   * @param {number[]} bytes Encoded character bytes.
   * @param {number} x Horizontal position.
   * @param {number} y Top-origin baseline.
   * @param {number} size Logical pixel font size.
   * @param {string} color Trusted six-digit print color.
   */
  textRun(font, bytes, x, y, size, color) {
    const name = `F${font}`;
    this.pageFonts.set(name, font);
    this.commands.push(`q ${rgb(color)} rg BT /${name} ${size} Tf 1 0 0 1 ${x.toFixed(3)} ${(this.height - y).toFixed(3)} Tm ${pdfHex(hex(bytes))} Tj ET Q`);
  }

  /**
   * Adds a photo XObject at its original aspect ratio.
   * @param {Blob} jpeg Encoded RGB photograph thumbnail.
   * @param {number} width JPEG pixel width.
   * @param {number} height JPEG pixel height.
   * @param {number} x Horizontal position in logical pixels.
   * @param {number} y Top-origin position.
   * @param {number} w Display width.
   * @param {number} h Display height.
   */
  image(jpeg, width, height, x, y, w, h) {
    const id = this.registerImage(jpeg, width, height);
    this.placeImage(id, x, y, w, h);
  }

  /**
   * Registers JPEG bytes once for reuse on multiple pages.
   * @param {Blob} jpeg Encoded RGB image.
   * @param {number} width Pixel width.
   * @param {number} height Pixel height.
   * @return {number} PDF image object number.
   */
  registerImage(jpeg, width, height) {
    const id = this.offsets.length;
    this.start(id);
    this.write(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`);
    this.write(jpeg);
    this.write('\nendstream\nendobj\n');
    return id;
  }

  /**
   * Places a registered image on the current page.
   * @param {number} id PDF image object number.
   * @param {number} x Horizontal position.
   * @param {number} y Top-origin position.
   * @param {number} w Display width.
   * @param {number} h Display height.
   */
  placeImage(id, x, y, w, h) {
    const name = `Im${id}`;
    this.images.push(`/${name} ${id} 0 R`);
    this.commands.push(`q ${w} 0 0 ${h} ${x} ${this.height - y - h} cm /${name} Do Q`);
  }

  /**
   * Draws a square-cornered rectangle in top-origin coordinates.
   * @param {number} x Left edge.
   * @param {number} y Top edge.
   * @param {number} w Width.
   * @param {number} h Height.
   * @param {string=} fill Trusted fill color, or empty for none.
   * @param {string=} stroke Trusted border color, or empty for none.
   */
  rect(x, y, w, h, fill = '', stroke = '') {
    if (!fill && !stroke) return;
    this.commands.push(`q ${fill ? `${rgb(fill)} rg` : ''} ${stroke ? `${rgb(stroke)} RG 1.5 w` : ''} ${x} ${this.height - y - h} ${w} ${h} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'} Q`);
  }

  /**
   * Fills contiguous rectangles as one vector path, avoiding hairline seams
   * caused by antialiasing individually painted neighboring rectangles.
   * @param {{x: number, y: number, w: number, h: number}[]} rectangles Top-origin rectangles.
   * @param {string} color Trusted six-digit fill color.
   */
  fillRectangles(rectangles, color) {
    if (!rectangles.length) return;
    const path = rectangles.map(({x, y, w, h}) => [x, this.height - y - h, w, h].map(value => value.toFixed(5)).join(' ') + ' re').join(' ');
    this.commands.push(`q ${rgb(color)} rg ${path} f Q`);
  }

  /**
   * Adds a borderless clickable HTTP(S) URI annotation to the current page.
   * Coordinates use the same top-origin logical units as the drawing methods.
   * @param {string} url Absolute web URL (no active-content schemes).
   * @param {number} x Left edge.
   * @param {number} y Top edge.
   * @param {number} w Width.
   * @param {number} h Height.
   * @throws {Error} For non-HTTP(S) URLs.
   */
  link(url, x, y, w, h) {
    const target = new URL(url);
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) throw Error('Invalid PDF link');
    const rect = [x, this.height - y - h, x + w, this.height - y].map(value => (value * this.scale).toFixed(3));
    const id = this.offsets.length;
    this.start(id);
    this.write(`<< /Type /Annot /Subtype /Link /Rect [${rect.join(' ')}] /Border [0 0 0] /A << /S /URI /URI ${pdfHex(hex(encoder.encode(target.href)))} >> >>\nendobj\n`);
    this.pageLinks.push(id);
  }

  /**
   * Draws a native vector circle using four cubic Bezier segments.
   * @param {number} x Center x in logical page units.
   * @param {number} y Center y from the top.
   * @param {number} radius Circle radius.
   * @param {string} stroke Trusted six-digit print color.
   * @param {number} lineWidth Stroke width in logical page units.
   */
  circle(x, y, radius, stroke, lineWidth) {
    const cy = this.height - y;
    const k = radius * 0.5522847498307936;
    this.commands.push(`q ${rgb(stroke)} RG ${lineWidth} w ${x + radius} ${cy} m ${x + radius} ${cy + k} ${x + k} ${cy + radius} ${x} ${cy + radius} c ${x - k} ${cy + radius} ${x - radius} ${cy + k} ${x - radius} ${cy} c ${x - radius} ${cy - k} ${x - k} ${cy - radius} ${x} ${cy - radius} c ${x + k} ${cy - radius} ${x + radius} ${cy - k} ${x + radius} ${cy} c h S Q`);
  }

  /**
   * Selects exact A4 point coordinates for the next page, including a change
   * of orientation within one PDF. The legacy portrait report grid remains
   * unchanged unless the caller explicitly switches formats between pages.
   * @param {'portrait'|'landscape'} orientation Format of the next page.
   */
  setPointPage(orientation) {
    if (this.commands.length || this.images.length || this.pageFonts.size || this.pageLinks.length) throw Error('Finish the current PDF page before changing format');
    if (!['portrait', 'landscape'].includes(orientation)) throw new RangeError('Invalid PDF page orientation');
    this.height = orientation === 'landscape' ? 595.28 : 841.89;
    this.scale = 1;
    this.mediaBox = orientation === 'landscape' ? '841.89 595.28' : '595.28 841.89';
  }

  /**
   * Draws a native vector line in the current page's top-origin coordinates.
   * @param {number} x1 Start x.
   * @param {number} y1 Start y from the top.
   * @param {number} x2 End x.
   * @param {number} y2 End y from the top.
   * @param {string} color Trusted six-digit stroke color.
   * @param {number} width Stroke width in logical page units.
   */
  line(x1, y1, x2, y2, color, width) {
    this.commands.push(`q ${rgb(color)} RG ${width} w ${x1.toFixed(3)} ${(this.height - y1).toFixed(3)} m ${x2.toFixed(3)} ${(this.height - y2).toFixed(3)} l S Q`);
  }

  /** Publishes the current page and resets its per-page resources. */
  addPage() {
    const command = `q ${this.scale} 0 0 ${this.scale} 0 0 cm 0.13 g\n${this.commands.join('\n')}\nQ`;
    const stream = this.stream(command);
    const page = this.offsets.length;
    this.start(page);
    const fonts = Array.from(this.pageFonts, ([name, id]) => `/${name} ${id} 0 R`).join(' ');
    const annotations = this.pageLinks.length ? ` /Annots [${this.pageLinks.map(id => `${id} 0 R`).join(' ')}]` : '';
    this.write(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.mediaBox}] /Resources << /Font << ${fonts} >> /XObject << ${this.images.join(' ')} >> >> /Contents ${stream} 0 R${annotations} >>\nendobj\n`);
    this.pages.push(page);
    this.commands = []; this.images = []; this.pageLinks = []; this.pageFonts.clear();
  }

  /**
   * Moves already rendered trailing pages into the final reading order without re-rendering.
   * @param {number} position Number of pages to keep before the inserted pages.
   * @param {number} count Number of trailing pages to insert.
   */
  moveTrailingPages(position, count) {
    const start = this.pages.length - count;
    if (!Number.isInteger(position) || !Number.isInteger(count) || count < 0 || position < 0 || position > start) throw Error('Invalid PDF page order');
    this.pages = [...this.pages.slice(0, position), ...this.pages.slice(start), ...this.pages.slice(position, start)];
  }

  /**
   * Writes standard fonts, page tree and cross-reference table.
   * @return {Blob} PDF containing all added pages.
   */
  finish() {
    for (const [id, name] of [[3, 'Helvetica'], [4, 'Helvetica-Bold'], [5, 'Times-Roman'], [6, 'Times-Italic']]) {
      this.start(Number(id));
      this.write(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>\nendobj\n`);
    }
    this.start(1);
    this.write('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    this.start(2);
    this.write(`<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map(id => `${id} 0 R`).join(' ')}] >>\nendobj\n`);
    const xref = this.length;
    this.write(`xref\n0 ${this.offsets.length}\n0000000000 65535 f \n`);
    for (const offset of this.offsets.slice(1)) this.write(`${String(offset).padStart(10, '0')} 00000 n \n`);
    this.write(`trailer\n<< /Size ${this.offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(this.parts, {type: 'application/pdf'});
  }
}

/**
 * Renders a missing Base-14 grapheme as a reusable monochrome glyph mask.
 * The PDF maps that glyph back to the original Unicode sequence for text extraction.
 * @param {string} character Unicode grapheme.
 * @param {boolean} bold Font weight.
 * @param {boolean=} serif Use the corresponding serif font for fallback glyphs.
 * @param {boolean=} italic Use the italic serif brand face.
 * @param {string=} errorMessage Localized canvas failure message.
 * @return {{width: number, height: number, left: number, bottom: number, advance: number, units: number, mask: Uint8Array}} Glyph metrics and packed one-bit mask.
 */
export function renderGlyph(character, bold, serif = false, italic = false, errorMessage = 'PDF canvas unavailable') {
  const units = 96;
  const font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${units}px ${serif ? 'Times New Roman, serif' : 'Arial, sans-serif'}`;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw Error(errorMessage);
  ctx.font = font;
  const metrics = ctx.measureText(character);
  const left = Math.floor(-metrics.actualBoundingBoxLeft) - 2;
  const bottom = Math.floor(-metrics.actualBoundingBoxDescent) - 2;
  const top = Math.ceil(metrics.actualBoundingBoxAscent) + 2;
  const width = Math.max(1, Math.ceil(metrics.actualBoundingBoxRight) - left + 2);
  const height = Math.max(1, top - bottom);
  canvas.width = width; canvas.height = height;
  ctx.font = font;
  ctx.fillStyle = '#000';
  ctx.fillText(character, -left, top);
  const data = ctx.getImageData(0, 0, width, height).data;
  const stride = Math.ceil(width / 8);
  const mask = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] >= 128) mask[y * stride + (x >> 3)] |= 128 >> (x % 8);
    }
  }
  canvas.width = 1; canvas.height = 1;
  return {width, height, left, bottom, advance: metrics.width, units, mask};
}
