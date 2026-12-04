/**
 * 엑셀(.xlsx) 만들기 — 라이브러리 없이 ZIP + 최소 XML (2026-12-04 v=101)
 *
 * 모아 어드민의 ‘📊 엑셀 다운로드’가 쓴다. 서버에 파일을 만들지 않고 브라우저에서
 * 표 데이터를 그대로 .xlsx 로 묶는다(내려받는 사람의 필터가 그대로 반영된다).
 *  - ZIP 은 ‘무압축(store)’ 방식만 쓴다 — CompressionStream 없이도 모든 브라우저에서 된다.
 *  - 숫자 칸은 숫자로 넣어 엑셀에서 합계·정렬이 바로 된다.
 *  - 한글은 inlineStr(UTF-8)로 넣어 글자가 깨지지 않는다.
 * 서버(Node)에서도 require 로 쓸 수 있게 UMD 로 내보낸다(생성 결과 검증용).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MoaXlsx = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? (0xEDB88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i += 1) c = (CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8)) >>> 0;
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function xmlEscape(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      // 엑셀이 거부하는 제어문자는 지운다(탭·줄바꿈은 살린다).
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  }

  function columnName(index) {
    let name = "";
    let n = index + 1;
    while (n > 0) {
      const mod = (n - 1) % 26;
      name = String.fromCharCode(65 + mod) + name;
      n = Math.floor((n - 1) / 26);
    }
    return name;
  }

  function cellXml(value, ref) {
    if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
    const text = xmlEscape(value);
    if (!text) return "";
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
  }

  function sheetXml(rows, widths) {
    const body = rows.map((row, r) => {
      const cells = row.map((value, c) => cellXml(value, columnName(c) + (r + 1))).join("");
      return `<row r="${r + 1}">${cells}</row>`;
    }).join("");
    const cols = Array.isArray(widths) && widths.length
      ? `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>`
      : "";
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + `${cols}<sheetData>${body}</sheetData></worksheet>`;
  }

  const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + '</Types>';

  const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
    + '</Relationships>';

  const WORKBOOK_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + '</Relationships>';

  const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<fonts count="1"><font><sz val="11"/><name val="맑은 고딕"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border/></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="0"/></cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>';

  function workbookXml(sheetNames) {
    const sheets = sheetNames.map((name, index) => `<sheet name="${xmlEscape(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("");
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<sheets>${sheets}</sheets></workbook>`;
  }

  /* ZIP(무압축) — 로컬 헤더 + 중앙 디렉터리 + 끝 기록. */
  function zipFiles(files) {
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const push = (arr) => { parts.push(arr); };
    const u16 = (n) => new Uint8Array([n & 0xFF, (n >>> 8) & 0xFF]);
    const u32 = (n) => new Uint8Array([n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF]);
    // 2026-12-04 17:30 (DOS 시각) — 고정해 두면 같은 데이터는 같은 파일이 된다.
    const dosTime = (17 << 11) | (30 << 5);
    const dosDate = ((2026 - 1980) << 9) | (12 << 5) | 4;

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const data = file.data;
      const crc = crc32(data);
      const header = new Uint8Array([
        ...u32(0x04034B50), ...u16(20), ...u16(0), ...u16(0), ...u16(dosTime), ...u16(dosDate),
        ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length), ...u16(0)
      ]);
      push(header);
      push(nameBytes);
      push(data);
      central.push({ nameBytes, crc, size: data.length, offset });
      offset += header.length + nameBytes.length + data.length;
    }

    const centralStart = offset;
    let centralSize = 0;
    for (const entry of central) {
      const record = new Uint8Array([
        ...u32(0x02014B50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(dosTime), ...u16(dosDate),
        ...u32(entry.crc), ...u32(entry.size), ...u32(entry.size), ...u16(entry.nameBytes.length),
        ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(entry.offset)
      ]);
      push(record);
      push(entry.nameBytes);
      centralSize += record.length + entry.nameBytes.length;
    }
    const end = new Uint8Array([
      ...u32(0x06054B50), ...u16(0), ...u16(0), ...u16(central.length), ...u16(central.length),
      ...u32(centralSize), ...u32(centralStart), ...u16(0)
    ]);
    push(end);

    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let cursor = 0;
    for (const part of parts) { out.set(part, cursor); cursor += part.length; }
    return out;
  }

  /**
   * 표를 .xlsx 바이트로 만든다.
   * @param {Array<{name: string, rows: Array<Array<string|number>>, widths?: number[]}>} sheets
   * @returns {Uint8Array}
   */
  function build(sheets) {
    const list = Array.isArray(sheets) && sheets.length ? sheets : [{ name: "Sheet1", rows: [] }];
    const encoder = new TextEncoder();
    const files = [
      { name: "[Content_Types].xml", data: encoder.encode(CONTENT_TYPES) },
      { name: "_rels/.rels", data: encoder.encode(ROOT_RELS) },
      { name: "xl/workbook.xml", data: encoder.encode(workbookXml(list.map((sheet, index) => sheet.name || `Sheet${index + 1}`))) },
      { name: "xl/_rels/workbook.xml.rels", data: encoder.encode(WORKBOOK_RELS) },
      { name: "xl/styles.xml", data: encoder.encode(STYLES) },
      { name: "xl/worksheets/sheet1.xml", data: encoder.encode(sheetXml(list[0].rows || [], list[0].widths)) }
    ];
    return zipFiles(files);
  }

  /** 브라우저 다운로드용 Blob. */
  function toBlob(bytes) {
    const type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    if (typeof Blob === "undefined") return bytes;
    return new Blob([bytes], { type });
  }

  return { build, toBlob, crc32, columnName, sheetXml, zipFiles };
});
