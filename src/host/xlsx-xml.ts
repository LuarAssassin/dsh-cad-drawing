import type { Buffer } from "node:buffer";
import { buildZipArchive } from "./zip-writer.ts";

export function stripXmlInvalidChars(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff)
    ) {
      out += ch;
    }
  }
  return out;
}

export function guardFormulaText(text: string): string {
  return /^[=+\-@]/u.test(text.trimStart()) ? `'${text}` : text;
}

export function formatScalarText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v === "number" && Number.isFinite(v))) {
      return value
        .map((n) => (Number.isInteger(n) ? String(n) : n.toFixed(4)))
        .join(" / ");
    }
    return JSON.stringify(value);
  }
  return JSON.stringify(value);
}

function escapeXml(text: string): string {
  return stripXmlInvalidChars(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function excelColName(index: number): string {
  let n = index + 1;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

function visualWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += (ch.codePointAt(0) ?? 0) > 0x7f ? 2 : 1;
  }
  return width;
}

function buildWorksheetXml(
  columns: readonly string[],
  rows: ReadonlyArray<Record<string, unknown>>,
): string {
  const widths = columns.map((col) => Math.max(10, visualWidth(col) + 4));
  const headerCells = columns.map((col, colIdx) => {
    const ref = `${excelColName(colIdx)}1`;
    return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${escapeXml(guardFormulaText(col))}</t></is></c>`;
  });
  const rowXml: string[] = [`<row r="1">${headerCells.join("")}</row>`];

  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const record = rows[rowIdx] ?? {};
    const excelRow = rowIdx + 2;
    const cells: string[] = [];
    for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
      const key = columns[colIdx]!;
      const raw = record[key];
      if (raw === null || raw === undefined) continue;
      const ref = `${excelColName(colIdx)}${excelRow}`;
      if (typeof raw === "number" && Number.isFinite(raw)) {
        const clean = Object.is(raw, -0) ? 0 : raw;
        const styleId = Number.isInteger(clean) ? 2 : 3;
        const text = String(clean);
        widths[colIdx] = Math.max(widths[colIdx]!, text.length + 4);
        cells.push(`<c r="${ref}" s="${styleId}"><v>${text}</v></c>`);
      } else if (typeof raw === "boolean") {
        cells.push(`<c r="${ref}" t="b"><v>${raw ? 1 : 0}</v></c>`);
      } else {
        const text = guardFormulaText(formatScalarText(raw));
        widths[colIdx] = Math.max(
          widths[colIdx]!,
          Math.min(60, visualWidth(text) + 4),
        );
        cells.push(
          `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`,
        );
      }
    }
    rowXml.push(`<row r="${excelRow}">${cells.join("")}</row>`);
  }

  const colsXml = widths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${Math.min(60, w)}" customWidth="1"/>`,
    )
    .join("");

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    `<cols>${colsXml}</cols>`,
    `<sheetData>${rowXml.join("")}</sheetData>`,
    "</worksheet>",
  ].join("");
}

export function buildXlsxBuffer(
  sheetNames: readonly string[],
  resolvedSheets: ReadonlyArray<{
    columns: readonly string[];
    records: ReadonlyArray<Record<string, unknown>>;
  }>,
): Buffer {
  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00##"/></numFmts>',
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>',
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14443E"/></patternFill></fill></fills>',
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="4">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>',
    '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    "</cellXfs>",
    "</styleSheet>",
  ].join("");

  const contentOverrides = sheetNames
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");
  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    contentOverrides,
    "</Types>",
  ].join("");

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    "</Relationships>",
  ].join("");

  const workbookSheets = sheetNames
    .map(
      (name, i) =>
        `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join("");
  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    `<sheets>${workbookSheets}</sheets>`,
    "</workbook>",
  ].join("");

  const wbRels = sheetNames
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .concat([
      `<Relationship Id="rId${sheetNames.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    ])
    .join("");
  const wbRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    wbRels,
    "</Relationships>",
  ].join("");

  return buildZipArchive([
    { name: "[Content_Types].xml", data: contentTypesXml },
    { name: "_rels/.rels", data: rootRelsXml },
    { name: "xl/workbook.xml", data: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", data: wbRelsXml },
    { name: "xl/styles.xml", data: stylesXml },
    ...resolvedSheets.map((sheet, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: buildWorksheetXml(sheet.columns, sheet.records),
    })),
  ]);
}
