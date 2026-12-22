import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { makeXlsx } from './helpers/xlsx.ts';
import { readFirstSheet, trimBlankRows } from '../src/xlsx.ts';
import { checkUpload, isBigDrop } from '../src/upload-check.ts';

const header = ['C_KEY', '課程名稱', '教師', '開課系所全名'];
const rows = [header, ['11510AAA 100100', '甲', '王', '人工智慧學系'], ['11510AAA 200200', '乙', '李', '人工智慧學系']];
const SHEET = 'xl/worksheets/sheet1.xml';

/** 在有資料的列之間與之後插入只有格式的空白列 */
function withBlankRows(count: number, blank = (r: number) => `<row r="${r}" s="1"><c r="A${r}" s="1"/><c r="B${r}" s="1"></c></row>`) {
  const files = unzipSync(makeXlsx(rows));
  const tail = Array.from({ length: count }, (_, i) => blank(i + 4)).join('');
  files[SHEET] = strToU8(strFromU8(files[SHEET]).replace('</sheetData>', `${tail}<row r="${count + 4}"><c r="A${count + 4}" t="inlineStr"><is><t>11510AAA 300300</t></is></c></row></sheetData><rowBreaks count="0"/>`));
  return zipSync(files);
}

describe('Excel 的空白列', () => {
  it('空白列很多時重新打包成小檔，有資料的列與列號不變', () => {
    // 約 13 MB，會跨過好幾個分段
    const big = withBlankRows(150_000);
    const t = trimBlankRows(big);
    expect(t.blankRows).toBe(150_000);
    expect(t.bytes.length).toBeLessThan(5000);
    const xml = strFromU8(unzipSync(t.bytes)[SHEET]);
    expect(xml.match(/<row /g)).toHaveLength(4);
    expect(xml).toContain('<row r="150004">');
    expect(xml.endsWith('</sheetData><rowBreaks count="0"/></worksheet>')).toBe(true);
    expect(readFirstSheet(t.bytes)).toEqual(readFirstSheet(big));
    expect(readFirstSheet(t.bytes)[2][1]).toBe('乙');
    expect(trimBlankRows(big).bytes).toEqual(t.bytes);
  });

  it('自我封閉的空白列也略過，不會吃掉下一列', () => {
    const t = trimBlankRows(withBlankRows(2000, r => `<row r="${r}" ht="15"/>`));
    expect(t.blankRows).toBe(2000);
    expect(readFirstSheet(t.bytes)[2003]).toEqual(['11510AAA 300300']);
  });

  it('空白列不多時原檔不動；只有公式的列不算空白', () => {
    const few = withBlankRows(10);
    expect(trimBlankRows(few)).toEqual({ bytes: few, blankRows: 0 });
    const formulas = withBlankRows(1500, r => `<row r="${r}"><c r="A${r}" t="str"><f>B1</f><v></v></c></row>`);
    expect(trimBlankRows(formulas).blankRows).toBe(0);
  });

  it('checkUpload 回報略過的列數，並回傳拿掉空白列後的內容', () => {
    const r = checkUpload('offerings', withBlankRows(5000), '11510');
    expect(r).toMatchObject({ ok: true, count: 3, blankRows: 5000, file: 'offerings.xlsx' });
    expect(r.ok && r.bytes.length).toBeLessThan(5000);
  });
});

it('門數少兩成以上才警告；還沒有資料的學期不警告', () => {
  expect(isBigDrop(20, 3043)).toBe(true);
  expect(isBigDrop(2947, 2954)).toBe(false);
  expect(isBigDrop(80, 100)).toBe(false);
  expect(isBigDrop(79, 100)).toBe(true);
  expect(isBigDrop(20, 0)).toBe(false);
});
