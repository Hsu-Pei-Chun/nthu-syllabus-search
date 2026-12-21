// 測試用：做一個最小的 .xlsx
import { strToU8, zipSync } from 'fflate';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 做一個最小的 .xlsx：rows 內的字串一律放 sharedStrings；null 表示空儲存格（不輸出） */
export function makeXlsx(rows: (string | null)[][], opts: { sheetFile?: string; extraSi?: string } = {}): Uint8Array {
  const shared: string[] = [];
  const sheetFile = opts.sheetFile ?? 'sheet1.xml';
  const col = (i: number) => String.fromCharCode(65 + i);
  const sheetRows = rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => {
    if (v === null) return '';
    shared.push(v);
    return `<c r="${col(ci)}${ri + 1}" t="s"><v>${shared.length - 1}</v></c>`;
  }).join('') + '</row>').join('');
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="簡述" sheetId="1" r:id="rId3"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships><Relationship Id="rId3" Type="ws" Target="worksheets/${sheetFile}"/></Relationships>`),
    'xl/sharedStrings.xml': strToU8('<sst>' + shared.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('') + (opts.extraSi ?? '') + '</sst>'),
    [`xl/worksheets/${sheetFile}`]: strToU8(`<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`),
  });
}

