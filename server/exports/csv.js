/**
 * UTF-8 BOM + semicolons keep exported data readable in German spreadsheet
 * and English spreadsheet programs.
 *
 * @param {!Array<*>} rows Rows being processed.
 * @param {ReturnType<typeof import('./localization.js').exportLocalization>} locale Export formatters.
 * @return {string} BOM-prefixed semicolon-delimited CSV with CRLF row endings.
 */
export function csv(rows, locale) {
  /**
   * Quotes a CSV cell and neutralizes formula-like user strings while preserving numeric values.
   *
   * @param {*} value Value to process.
   * @return {string} Quoted and escaped CSV cell with formula-like text neutralized.
   */
  const safeCell = value => {
    // A spreadsheet must not execute user-provided strings as formulas.
    // Actual numeric values (including negatives) remain unchanged.
    const raw = typeof value === 'number' && Number.isFinite(value) ? locale.number(value) : typeof value === 'boolean' ? locale.t(value ? 'common.choices.yes' : 'common.choices.no') : typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value ?? '');
    return '"' + raw.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + rows.map(row => row.map(safeCell).join(';')).join('\r\n') + '\r\n';
}
