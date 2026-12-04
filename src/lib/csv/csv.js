/**
 * Small RFC 4180 CSV reader/writer.
 *
 * Reading supports: quoted fields, escaped quotes (""), commas and line breaks
 * inside quotes, CRLF / LF / CR line endings and a UTF-8 byte order mark.
 */

export class CsvError extends Error {
  constructor(code, line) {
    super(code);
    this.code = code;
    this.line = line;
  }
}

/** @returns {{ fields: string[], line: number }[]} rows with their starting line number */
export function parseCSV(text) {
  if (typeof text !== "string") throw new CsvError("notText", 0);
  let s = text;
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);

  const rows = [];
  let field = "";
  let fields = [];
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;
  let quoteStartLine = 1;
  let fieldStarted = false; // used to tell `""` (empty quoted) from nothing

  const endField = () => {
    fields.push(field);
    field = "";
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    // Skip completely empty lines
    if (!(fields.length === 1 && fields[0] === "")) rows.push({ fields, line: rowLine });
    fields = [];
  };

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (c === "\n" || (c === "\r" && s[i + 1] !== "\n")) line++;
        field += c;
      }
      continue;
    }
    if (c === '"') {
      if (!fieldStarted && field === "") {
        inQuotes = true;
        fieldStarted = true;
        quoteStartLine = line;
      } else {
        field += c; // stray quote inside an unquoted field: keep it literally
      }
    } else if (c === ",") {
      endField();
    } else if (c === "\r" || c === "\n") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else {
      field += c;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new CsvError("unterminatedQuote", quoteStartLine);
  if (field !== "" || fields.length > 0 || fieldStarted) endRow();
  return rows;
}

/** Characters that make spreadsheet apps treat a cell as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Escapes one value for CSV output.
 * Text values that would start a spreadsheet formula are prefixed with an
 * apostrophe (OWASP recommendation against CSV/formula injection).
 * Finite numbers are written as-is.
 */
export function csvCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let s = String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s) || /^\s|\s$/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Builds a CSV document (CRLF line endings, UTF-8 BOM for spreadsheet apps). */
export function toCSV(header, rows, { bom = true } = {}) {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(","));
  return (bom ? "﻿" : "") + lines.join("\r\n") + "\r\n";
}
