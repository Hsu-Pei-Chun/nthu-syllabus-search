// 上傳頁：在瀏覽器裡先檢查使用者選的檔案（不連網），確認種類與學期都對了才上傳。
// 匯入時（src/build-index.ts）用的是同一套解析程式，所以這裡通過的檔案匯入時也讀得懂。
import { isXlsx, readFirstSheet, trimBlankRows } from './xlsx.ts';
import { parseBriefRows } from './brief.ts';
import { isOfferingSheet, parseOfferingRows } from './offerings.ts';
import { decodeHtml, parseSyllabusIndex } from './parse.ts';
import { semesterLabel, semesterOf } from './semester.ts';

export type UploadKind = 'briefs' | 'syllabus' | 'offerings';

/** 存進 repo 的檔名（每學期每種一個，新上傳的直接取代舊的） */
export type UploadFile = 'briefs.xlsx' | 'offerings.xlsx' | 'syllabus-pdf.htm.gz' | 'syllabus-txt.htm.gz';

export type CheckResult =
  | { ok: false; error: string }
  | {
      ok: true;
      file: UploadFile;
      /** 選定學期的筆數 */
      count: number;
      /** 檔案裡其他學期的筆數（會略過） */
      others: number;
      /** 課綱 HTML 的種類 */
      syllabusType?: 'pdf' | 'txt';
      summary: string;
      /** 實際要上傳的內容：空白列很多的 Excel 會先拿掉空白列，其他檔案就是原檔 */
      bytes: Uint8Array;
      /** 拿掉的空白列數 */
      blankRows: number;
    };

const KIND_NAME: Record<UploadKind, string> = { briefs: '課程簡述與 TAG', syllabus: '課程大綱', offerings: '課程資料' };
const n = (x: number) => x.toLocaleString('en-US');

/** 依內容判斷是哪一種檔案（不管使用者選了哪張卡片），用來提示「放錯卡片」 */
function detect(bytes: Uint8Array): { kind: UploadKind; rows?: string[][]; trimmed?: ReturnType<typeof trimBlankRows> } | null {
  if (isXlsx(bytes)) {
    const trimmed = trimBlankRows(bytes);
    const rows = readFirstSheet(trimmed.bytes);
    return { kind: isOfferingSheet(rows) ? 'offerings' : 'briefs', rows, trimmed };
  }
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 4096));
  if (/<(!doctype|html|head|body|table|meta)\b/i.test(head)) return { kind: 'syllabus' };
  return null;
}

export function checkUpload(kind: UploadKind, bytes: Uint8Array, semester: string): CheckResult {
  const label = semesterLabel(semester);
  let found: ReturnType<typeof detect>;
  try { found = detect(bytes); } catch (e) {
    return { ok: false, error: `讀不到檔案內容（${e instanceof Error ? e.message : e}）。請確認是 Excel（.xlsx）或 HTML 檔。` };
  }
  if (!found) return { ok: false, error: kind === 'syllabus' ? '這不是 HTML 檔。請上傳課程大綱總表的 .htm／.html 檔。' : '這不是 Excel（.xlsx）檔。舊版 .xls 請先用 Excel 另存為 .xlsx。' };
  if (found.kind !== kind) {
    return { ok: false, error: `這個檔案看起來是「${KIND_NAME[found.kind]}」，請改用「${KIND_NAME[found.kind]}」那一欄上傳。` };
  }
  try {
    if (kind === 'syllabus') {
      const entries = parseSyllabusIndex(decodeHtml(bytes), 'https://www.ccxp.nthu.edu.tw/');
      if (entries.length === 0) return { ok: false, error: '這個 HTML 檔裡找不到任何課綱。請確認是校方的課程大綱總表（PDF 檔或文字檔）。' };
      const id = semesterOf(entries.map(e => e.code));
      if (id !== semester) return { ok: false, error: `這是 ${semesterLabel(id)} 的課綱總表，不是 ${label}。請改選正確的學期，或換成 ${label} 的檔案。` };
      const text = entries.filter(e => e.text !== undefined).length;
      const type = entries.length - text >= text ? 'pdf' : 'txt';
      const mine = entries.filter(e => e.code.startsWith(semester)).length;
      return {
        ok: true, file: type === 'pdf' ? 'syllabus-pdf.htm.gz' : 'syllabus-txt.htm.gz', count: mine, others: entries.length - mine, syllabusType: type,
        summary: `${label}的${type === 'pdf' ? ' PDF 檔' : '文字檔'}課綱總表，共 ${n(mine)} 門。`, bytes, blankRows: 0,
      };
    }
    const rows = found.rows!;
    const codes = kind === 'offerings' ? parseOfferingRows(rows).offerings.map(o => o.code) : parseBriefRows(rows).map(b => b.code);
    if (codes.length === 0) return { ok: false, error: 'Excel 裡沒有任何課程。' };
    const mine = codes.filter(c => c.startsWith(semester)).length;
    if (mine === 0) {
      const id = semesterOf(codes);
      return { ok: false, error: `Excel 裡沒有 ${label}（科號 ${semester} 開頭）的課程，多數是 ${semesterLabel(id)}。請改選正確的學期，或換成 ${label} 的檔案。` };
    }
    return {
      ok: true, file: kind === 'offerings' ? 'offerings.xlsx' : 'briefs.xlsx', count: mine, others: codes.length - mine,
      summary: `${label}的${KIND_NAME[kind]}，共 ${n(mine)} ${kind === 'offerings' ? '門次' : '門'}。`, ...found.trimmed!,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 新檔比現有資料少兩成以上：多半是只列了異動的課，或檔案不完整。上傳會整份取代，所以要使用者先確認。
 * 平常的加開、停開只差幾門到幾十門，不會觸發。
 */
export const isBigDrop = (count: number, existing: number) => count < existing * 0.8;

/** 下一個學期代碼：上 → 下 → 暑 → 下一學年上 */
export function nextSemester(id: string): string {
  const y = Number(id.slice(0, 3)), t = id.slice(3);
  return t === '10' ? `${y}20` : t === '20' ? `${y}30` : `${y + 1}10`;
}
