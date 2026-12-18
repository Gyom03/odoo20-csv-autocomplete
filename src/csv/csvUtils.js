/**
 * RFC 4180 CSV parser, serializer, and cursor-position analyzer for raw text editing.
 */

'use strict';

/**
 * Parse a single CSV line into an array of unescaped cell strings.
 * @param {string} line
 * @returns {string[]}
 */
function parseCsvLine(line) {
  const cells = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

/**
 * Parse full CSV text into headers and data rows (handles quoted multiline cells).
 * @param {string} text
 * @returns {{ headers: string[], rows: string[][] }}
 */
function parseCsv(text) {
  const normalized = (text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) {
    return { headers: [], rows: [] };
  }

  const records = [];
  let row = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < normalized.length && normalized[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current);
      current = '';
    } else if (ch === '\n') {
      row.push(current);
      records.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }

  // Push final record unless text ended with a trailing '\n'
  if (current.length > 0 || row.length > 0) {
    row.push(current);
    records.push(row);
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0];
  const colCount = headers.length;
  const rows = records.slice(1).map((r) => {
    const padded = r.slice(0, colCount);
    while (padded.length < colCount) padded.push('');
    return padded;
  });

  return { headers, rows };
}

/**
 * Escape a single CSV cell per RFC 4180.
 * @param {string} value
 * @returns {string}
 */
function formatCsvCell(value) {
  const str = value == null ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serialize headers and rows back to CSV text.
 * @param {string[]} headers
 * @param {string[][]} rows
 * @returns {string}
 */
function serializeCsv(headers, rows) {
  const lines = [];
  if (headers.length > 0) {
    lines.push(headers.map(formatCsvCell).join(','));
  }
  for (const r of rows) {
    const padded = headers.map((_, idx) => formatCsvCell(r[idx] || ''));
    lines.push(padded.join(','));
  }
  return lines.join('\n') + (lines.length > 0 ? '\n' : '');
}

/**
 * Analyze cursor position in raw CSV text (for plain-text `.csv` completion).
 * @param {string} text
 * @param {number} offset
 */
function analyzeCsvCursor(text, offset) {
  const parsed = parseCsv(text);
  if (parsed.headers.length === 0) {
    return null;
  }

  // Find line boundaries around offset
  const lineStart = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  let lineEnd = text.indexOf('\n', offset);
  if (lineEnd === -1) lineEnd = text.length;
  if (lineEnd > lineStart && text[lineEnd - 1] === '\r') {
    lineEnd--;
  }

  // Skip header line (line 0)
  if (lineStart === 0) {
    return {
      isHeader: true,
      headers: parsed.headers,
      colIndex: 0,
      columnName: '',
      rowValues: {},
      prefix: '',
      replaceStart: offset,
      replaceEnd: offset,
      existingRows: [],
    };
  }

  const lineText = text.slice(lineStart, lineEnd);
  const relOffset = offset - lineStart;

  // Walk current line up to relOffset to find colIndex and cell boundaries
  let colIndex = 0;
  let cellStartRel = 0;
  let inQuotes = false;
  for (let i = 0; i < relOffset; i++) {
    const ch = lineText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < relOffset && lineText[i + 1] === '"') {
          i++;
        } else {
          inQuotes = false;
        }
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      colIndex++;
      cellStartRel = i + 1;
    }
  }

  const columnName = parsed.headers[colIndex] || '';
  const rowCells = parseCsvLine(lineText);
  const rowValues = Object.create(null);
  parsed.headers.forEach((h, idx) => {
    rowValues[h] = rowCells[idx] || '';
  });

  const rawCellBefore = lineText.slice(cellStartRel, relOffset);
  const hasOpeningQuote = rawCellBefore.startsWith('"');
  const prefix = hasOpeningQuote ? rawCellBefore.slice(1) : rawCellBefore;
  const replaceStart = lineStart + cellStartRel + (hasOpeningQuote ? 1 : 0);

  const existingRows = parsed.rows.map((r) => {
    const obj = Object.create(null);
    parsed.headers.forEach((h, idx) => {
      obj[h] = r[idx] || '';
    });
    return obj;
  });

  return {
    isHeader: false,
    headers: parsed.headers,
    colIndex,
    columnName,
    rowValues,
    prefix,
    inQuotes: hasOpeningQuote,
    replaceStart,
    replaceEnd: offset,
    existingRows,
  };
}

module.exports = {
  parseCsvLine,
  parseCsv,
  formatCsvCell,
  serializeCsv,
  analyzeCsvCursor,
};
