import {crc32, deflateRawSync} from 'node:zlib';

const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRelations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';
const maxCellTextLength = 32767;

/**
 * Encodes a cell as literal SpreadsheetML text, including Excel's escape syntax.
 * @param {string} value Original cell text.
 * @param {string} truncatedSuffix Localized truncation indicator.
 * @return {string} XML-safe text with control characters and literal escape sequences preserved.
 */
function text(value, truncatedSuffix) {
  if (value.length > maxCellTextLength) {
    let end = maxCellTextLength - truncatedSuffix.length;
    // Do not split a UTF-16 surrogate pair at the truncation boundary.
    if (/[\ud800-\udbff]/.test(value[end - 1])) end--;
    value = value.slice(0, end) + truncatedSuffix;
  }
  return value.replace(/_x[\da-f]{4}_/gi, match => `_x005F_${match.slice(1)}`).replace(/[\x00-\x08\x0b\x0c\x0d\x0e-\x1f\ufffe\uffff]/g, character => `_x${character.charCodeAt(0).toString(16).padStart(4, '0')}_`).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Converts a zero-based column index to an Excel column name.
 * @param {number} index Column index.
 * @return {string} Column letters.
 */
function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}

/**
 * Encodes a worksheet cell with its real data type. User strings are never formulas.
 * @param {string|number|boolean|null|undefined} value Cell value from the collection list.
 * @param {string} address Cell coordinate.
 * @param {string} truncatedSuffix Localized truncation indicator.
 * @return {string} SpreadsheetML cell or empty markup for an absent value.
 */
function cell(value, address, truncatedSuffix) {
  if (value == null || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${address}"><v>${value}</v></c>`;
  if (typeof value === 'boolean') return `<c r="${address}" t="b"><v>${Number(value)}</v></c>`;
  return `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${text(String(value), truncatedSuffix)}</t></is></c>`;
}

/**
 * Packages the small Open XML document in a conventional compressed ZIP32 archive.
 * Unlike the media ZIP, this package has a fixed set of small XML parts and no files
 * from user-controlled paths. Explicit local and central sizes avoid ZIP64 compatibility issues.
 * @param {Record<string, string>} parts Fixed Open XML part names and contents.
 * @return {Buffer} Complete ZIP document.
 * @throws {RangeError} If the package exceeds ZIP32 limits.
 */
function packageWorkbook(parts) {
  const local = [], central = [];
  let offset = 0, centralSize = 0;
  for (const [path, content] of Object.entries(parts)) {
    const name = Buffer.from(path), raw = Buffer.from(content), compressed = deflateRawSync(raw);
    const checksum = crc32(raw);
    if (raw.length >= 0xffffffff || compressed.length >= 0xffffffff || offset >= 0xffffffff) throw new RangeError('Workbook exceeds ZIP32 limits');
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(raw.length, 22);
    header.writeUInt16LE(name.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    header.copy(directory, 6, 4, 28);
    directory.writeUInt32LE(offset, 42);
    local.push(header, name, compressed);
    central.push(directory, name);
    offset += header.length + name.length + compressed.length;
    centralSize += directory.length + name.length;
  }
  if (offset + centralSize >= 0xffffffff) throw new RangeError('Workbook exceeds ZIP32 limits');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(parts).length, 8);
  end.writeUInt16LE(Object.keys(parts).length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

/**
 * Creates a real XLSX workbook with one filterable sheet and frozen headers.
 * @param {Array<Array<string|number|boolean|null|undefined>>} rows Header followed by physical inventory rows.
 * @param {{sheetName: string, truncatedSuffix: string}} labels Localized worksheet name and truncation marker.
 * @return {Buffer} SpreadsheetML workbook, with text identifiers and numeric values preserved.
 * @throws {RangeError} If Excel's worksheet limits are exceeded.
 */
export function xlsx(rows, {sheetName, truncatedSuffix}) {
  if (!rows.length || rows.length > 1048576 || rows.some(row => row.length > 16384)) throw new RangeError('Workbook exceeds worksheet limits');
  const range = `A1:${columnName(rows[0].length - 1)}${rows.length}`;
  const sheet = rows.map((row, i) => `<row r="${i + 1}">${row.map((value, j) => cell(value, `${columnName(j)}${i + 1}`, truncatedSuffix)).join('')}</row>`).join('');
  return packageWorkbook({
    '[Content_Types].xml': `${declaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `${declaration}<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${officeRelations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${declaration}<workbook xmlns="${spreadsheet}" xmlns:r="${officeRelations}"><sheets><sheet name="${text(sheetName, truncatedSuffix).replace(/"/g, '&quot;')}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${declaration}<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${officeRelations}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${declaration}<worksheet xmlns="${spreadsheet}"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${sheet}</sheetData><autoFilter ref="${range}"/></worksheet>`,
  });
}
