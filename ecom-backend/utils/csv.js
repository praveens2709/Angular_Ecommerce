/** CSV helpers for the admin exports: Excel-friendly, formula-safe and streamed row by row. */

/** Quote a value for CSV. Text that a spreadsheet could run as a formula gets a leading apostrophe. */
const csvCell = (value) => {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const csvLine = (cells) => `${cells.map(csvCell).join(',')}\r\n`;

/**
 * Streams `rows` (any async/sync iterable of arrays) as a download. Waits for the socket to drain,
 * and stops reading if the browser goes away.
 */
const sendCsv = async (res, filename, header, rows) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  let closed = false;
  res.on('close', () => {
    closed = true;
  });
  // The BOM makes Excel read the file as UTF-8 (₹, accents)
  res.write(`﻿${csvLine(header)}`);
  for await (const row of rows) {
    if (closed) break;
    if (!res.write(csvLine(row))) await new Promise((resolve) => res.once('drain', resolve).once('close', resolve));
  }
  res.end();
};

module.exports = { csvCell, csvLine, sendCsv };
