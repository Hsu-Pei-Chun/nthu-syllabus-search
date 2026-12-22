import { describe, it, expect, beforeEach } from 'vitest';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync, strToU8 } from 'fflate';
import { makeXlsx } from './helpers/xlsx.ts';
import {
  briefFile, importAny, importSemester, importUploads, offeringsFile, semesterFile, semestersFile, uploadSemester, uploadsManifest, writeOfferingCounts,
  type BriefFile, type OfferingsFile, type SemesterFile, type SemesterInfo, type UploadsFile,
} from '../src/build-index.ts';

// 上傳頁：使用者上傳當學期的新檔案，只取代該學期，其他學期不動

const pdfBlock = (code: string, name: string) =>
  `<td>科號&nbsp;Course Number：${code}</td><td>中文名稱&nbsp;Course Title：${name}</td>` +
  `<tr><td>課程大綱&nbsp;Syllabus：</td><td><a href="/pdf/${code}.pdf">觀看上傳之檔案</a></td></tr></table>`;
const txtBlock = (code: string, name: string, text: string) =>
  `<td>科號&nbsp;Course Number：${code}</td><td>中文名稱&nbsp;Course Title：${name}</td>` +
  `<tr><td>課程大綱&nbsp;Syllabus：</td></tr><tr><td>${text}</td></tr></table>`;
const page = (blocks: string[]) => `<html><head><base href="https://www.ccxp.nthu.edu.tw"></head><body>${blocks.join('\n')}</body></html>`;

/** 假的校方網站：URL 結尾 all.htm／txt.htm 回總表，/pdf/ 回 PDF（內容為「PDF:科號」） */
function site(pages: Record<string, string>) {
  const pdfRequests: string[] = [];
  const fetchImpl = (async (input: string | URL) => {
    const url = String(input);
    if (pages[url]) return new Response(pages[url], { headers: { 'content-type': 'text/html; charset=utf-8' } });
    const code = decodeURIComponent(url.split('/pdf/')[1]?.replace('.pdf', '') ?? '');
    pdfRequests.push(code);
    return new Response(strToU8(`%PDF-1.4 PDF:${code}`) as Uint8Array<ArrayBuffer>, { headers: { etag: `"${code}"` } });
  }) as typeof fetch;
  return { fetchImpl, pdfRequests };
}
const extract = async (bytes: Uint8Array) => ({ pages: 1, text: new TextDecoder().decode(bytes).replace('%PDF-1.4 ', '') });

const briefHeader = ['科號', '課名', '英文課名', '學分', '教師', '語言', 'TAG', '簡述'];
const offHeader = ['C_KEY', '課程名稱', 'C_NAME_EN', 'Credit', '授課語言', '教師', 'Program Level', '開課系所全名', '開課學院全名'];
const off = (code: string, name: string, teacher = '王老師', dept = '人工智慧學系') => [code, name, '', '3', '中文授課', teacher, '大學部', dept, '電資院'];

describe('上傳檔的學期', () => {
  it('由 uploads/<學期>/ 路徑判斷', () => {
    expect(uploadSemester('uploads/11520/briefs.xlsx')).toBe('11520');
    expect(uploadSemester('/repo/uploads/11510/syllabus-pdf.htm.gz')).toBe('11510');
    expect(uploadSemester('/tmp/11520_brief.xlsx')).toBeUndefined();
  });
});

describe('上傳檔只取代該學期', () => {
  let dataDir: string, root: string;
  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'nss-up-'));
    root = path.join(dataDir, 'uploads');
  });
  const put = async (rel: string, bytes: Uint8Array | string, meta?: object) => {
    const file = path.join(root, rel);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
    if (meta) await writeFile(file + '.meta.json', JSON.stringify(meta));
    return file;
  };
  const sem = async (id: string) => JSON.parse(await readFile(semesterFile(dataDir, id), 'utf8')) as SemesterFile;
  const briefs = async (id: string) => JSON.parse(await readFile(briefFile(dataDir, id), 'utf8')) as BriefFile;
  const list = async () => JSON.parse(await readFile(semestersFile(dataDir), 'utf8')) as SemesterInfo[];

  it('簡述 Excel：整份取代選定學期的簡述檔，Excel 裡其他學期的列略過，其他學期的簡述檔不動', async () => {
    await importAny({ url: await put('x/old.xlsx', makeXlsx([briefHeader,
      ['11510AAA 100100', '上學期課', '', '3', '王', '中', '舊上', ''],
      ['11520AAA 100100', '甲', '', '3', '王', '中', '舊甲', ''],
      ['11520AAA 200200', '乙', '', '3', '王', '中', '舊乙', ''],
    ])), dataDir });
    const logs: string[] = [];
    const file = await put('11520/briefs.xlsx', makeXlsx([briefHeader,
      ['11520AAA 100100', '甲', '', '3', '王', '中', '新甲', ''],
      ['11520AAA 300300', '丙', '', '3', '王', '中', '新丙', ''],
      ['11510AAA 100100', '上學期課', '', '3', '王', '中', '不該進來', ''],
    ]));
    const r = await importAny({ url: file, dataDir, log: m => logs.push(m) });
    expect(r.kind === 'briefs' && r.result.semesters).toEqual(['11520']);
    expect((await briefs('11520')).briefs.map(b => [b.code, b.tags])).toEqual([['11520AAA 100100', '新甲'], ['11520AAA 300300', '新丙']]);
    expect((await briefs('11510')).briefs.map(b => b.tags)).toEqual(['舊上']);
    expect((await list()).find(s => s.id === '11520')?.briefSource).toBe('uploads/11520/briefs.xlsx');
    expect(logs.join('\n')).toContain('略過不屬於 115 學年度第 2 學期 的 1 門');
  });

  it('簡述 Excel 裡沒有選定學期的課時報錯，不動任何檔案', async () => {
    const file = await put('11520/briefs.xlsx', makeXlsx([briefHeader, ['11510AAA 100100', '上', '', '3', '王', '中', 'x', '']]));
    await expect(importAny({ url: file, dataDir })).rejects.toThrow('沒有 115 學年度第 2 學期');
  });

  it('之後用網址匯入多學期的簡述檔時，已由上傳頁更新的學期不被覆蓋', async () => {
    await importAny({ url: await put('11520/briefs.xlsx', makeXlsx([briefHeader, ['11520AAA 100100', '甲', '', '3', '王', '中', '上傳的', '']])), dataDir });
    const rows = [briefHeader,
      ...Array.from({ length: 5 }, (_, i) => [`11510AAA ${100100 + i}`, '上', '', '3', '王', '中', '網址上', '']),
      ...Array.from({ length: 5 }, (_, i) => [`11520AAA ${100100 + i}`, '下', '', '3', '王', '中', '網址下', '']),
    ];
    const bytes = makeXlsx(rows);
    const fetchImpl = (async () => new Response(bytes as Uint8Array<ArrayBuffer>)) as unknown as typeof fetch;
    const r = await importAny({ url: 'https://school.example/115_tag_desc.xlsx', dataDir, fetchImpl });
    expect(r.kind === 'briefs' && r.result.semesters).toEqual(['11510']);
    expect((await briefs('11520')).briefs.map(b => b.tags)).toEqual(['上傳的']);
    expect((await briefs('11510')).briefs).toHaveLength(5);
  });

  it('課程 data Excel：只取代選定學期的開課資料，其他學期原樣保留', async () => {
    await importAny({ url: await put('x/all.xlsx', makeXlsx([offHeader,
      off('11510AAA 100100', '上學期課'), off('11520AAA 100100', '舊課名'), off('11520AAA 200200', '要被刪的課'),
    ])), dataDir });
    const file = await put('11520/offerings.xlsx', makeXlsx([offHeader,
      off('11520AAA 100100', '新課名', '李老師'), off('11520BBB 300300', '新開的課', '陳老師', '電機系'),
      off('11510AAA 100100', '不該進來'),
    ]));
    const r = await importAny({ url: file, dataDir });
    expect(r).toMatchObject({ kind: 'offerings', result: { count: 2, semesters: ['11520'] } });
    const o = JSON.parse(await readFile(offeringsFile(dataDir), 'utf8')) as OfferingsFile;
    expect(o.offerings.map(x => [x.code, x.name, x.teacher])).toEqual([
      ['11510AAA 100100', '上學期課', '王老師'], ['11520AAA 100100', '新課名', '李老師'], ['11520BBB 300300', '新開的課', '陳老師'],
    ]);
    expect(o.semesters).toEqual(['11520', '11510']);
    expect(Object.keys(o.depts).sort()).toEqual(['AAA', 'BBB']);
    expect(o.source).toBe('file:all.xlsx');
  });

  it('課綱 HTML（PDF 總表，gzip 壓縮）：取代此學期全部 PDF 課綱，文字檔課綱與舊網址的其他總表不受影響；舊網址從來源清單拿掉', async () => {
    const PDF = 'https://school.example/11520_pdf_all.htm', TXT = 'https://school.example/11520_txt.htm';
    const s = site({
      [PDF]: page([pdfBlock('11520AAA 100100', '甲'), pdfBlock('11520AAA 200200', '乙')]),
      [TXT]: page([txtBlock('11520AAA 500500', '文字課', '內容')]),
    });
    await importSemester({ url: PDF, dataDir, fetchImpl: s.fetchImpl, extract });
    await importSemester({ url: TXT, dataDir, fetchImpl: s.fetchImpl, extract });
    s.pdfRequests.length = 0;

    const file = await put('11520/syllabus-pdf.htm.gz', gzipSync(strToU8(page([pdfBlock('11520AAA 100100', '甲（改名）'), pdfBlock('11520AAA 300300', '丙')]))));
    const r = await importAny({ url: file, dataDir, fetchImpl: s.fetchImpl, extract });
    expect(r.kind === 'syllabi' && [r.result.updated, r.result.unchanged, r.result.removed]).toEqual([2, 0, 1]); // 假站不回 304，所以甲也算更新
    expect(s.pdfRequests).toEqual(['11520AAA 100100', '11520AAA 300300']); // 已不在新總表上的乙不再下載
    const f = await sem('11520');
    expect(f.docs.map(d => [d.code, d.name, d.source])).toEqual([
      ['11520AAA 100100', '甲（改名）', 'uploads/11520/syllabus-pdf.htm.gz'],
      ['11520AAA 300300', '丙', 'uploads/11520/syllabus-pdf.htm.gz'],
      ['11520AAA 500500', '文字課', TXT],
    ]);
    expect(f.sources).toEqual([TXT, 'uploads/11520/syllabus-pdf.htm.gz']);
  });

  it('課綱 HTML（文字檔總表）：只取代文字檔課綱；總表學期和選定學期不同時報錯', async () => {
    const PDF = 'https://school.example/11520_pdf_all.htm';
    const s = site({ [PDF]: page([pdfBlock('11520AAA 100100', '甲')]) });
    await importSemester({ url: PDF, dataDir, fetchImpl: s.fetchImpl, extract });
    await importAny({ url: await put('11520/syllabus-txt.htm', page([txtBlock('11520AAA 500500', '文字課', '舊')])), dataDir });
    await importAny({ url: await put('11520/syllabus-txt.htm', page([txtBlock('11520AAA 600600', '新文字課', '新')])), dataDir });
    expect((await sem('11520')).docs.map(d => d.code)).toEqual(['11520AAA 100100', '11520AAA 600600']);

    const wrong = await put('11520/syllabus-txt.htm', page([txtBlock('11510AAA 500500', '上學期', 'x')]));
    await expect(importAny({ url: wrong, dataDir })).rejects.toThrow('115 學年度第 1 學期 的課綱，不是 115 學年度第 2 學期');
  });

  it('importUploads：只匯入內容有變的上傳檔，記錄結果與原始檔名；失敗也記下來', async () => {
    await put('11520/briefs.xlsx', makeXlsx([briefHeader, ['11520AAA 100100', '甲', '', '3', '王', '中', 't', '']]), { name: '11520_tag_desc(1220).xlsx', uploadedAt: '2026-12-20T10:00:00Z' });
    await put('11520/offerings.xlsx', makeXlsx([offHeader, off('11510AAA 100100', '只有上學期')]));
    const r1 = await importUploads(dataDir, root, () => {}, () => new Date('2026-12-20T10:05:00Z'));
    expect(r1).toEqual({ imported: ['uploads/11520/briefs.xlsx'], failed: ['uploads/11520/offerings.xlsx'] });
    const { files: m, history } = JSON.parse(await readFile(uploadsManifest(dataDir), 'utf8')) as UploadsFile;
    expect(m['uploads/11520/briefs.xlsx']).toMatchObject({ ok: true, name: '11520_tag_desc(1220).xlsx', uploadedAt: '2026-12-20T10:00:00Z', importedAt: '2026-12-20T10:05:00.000Z' });
    expect(m['uploads/11520/offerings.xlsx'].ok).toBe(false);
    expect(m['uploads/11520/offerings.xlsx'].log.join('\n')).toContain('Excel 裡沒有 115 學年度第 2 學期');
    expect(history.map(h => [h.path, h.ok])).toEqual([['uploads/11520/briefs.xlsx', true], ['uploads/11520/offerings.xlsx', false]]);

    // 沒變的不重做；改了的才重做
    expect(await importUploads(dataDir, root)).toEqual({ imported: [], failed: [] });
    await put('11520/offerings.xlsx', makeXlsx([offHeader, off('11520AAA 100100', '甲')]));
    expect(await importUploads(dataDir, root)).toEqual({ imported: ['uploads/11520/offerings.xlsx'], failed: [] });
    const after = JSON.parse(await readFile(uploadsManifest(dataDir), 'utf8')) as UploadsFile;
    expect(after.history.map(h => [h.path, h.ok])).toEqual([['uploads/11520/offerings.xlsx', true], ['uploads/11520/briefs.xlsx', true], ['uploads/11520/offerings.xlsx', false]]);
  });

  it('各學期開課門次記進 uploads.json，之後匯入上傳檔時保留', async () => {
    await importAny({ url: await put('x/all.xlsx', makeXlsx([offHeader, off('11510AAA 100100', '上'), off('11520AAA 100100', '下'), off('11520AAA 200200', '下二')])), dataDir });
    await writeOfferingCounts(dataDir);
    const read = async () => JSON.parse(await readFile(uploadsManifest(dataDir), 'utf8')) as UploadsFile;
    expect((await read()).offerings).toEqual({ 11510: 1, 11520: 2 });
    await put('11520/offerings.xlsx', makeXlsx([offHeader, off('11520AAA 100100', '甲')]));
    await importUploads(dataDir, root);
    expect((await read()).offerings).toEqual({ 11510: 1, 11520: 2 });
    await writeOfferingCounts(dataDir);
    expect((await read()).offerings).toEqual({ 11510: 1, 11520: 1 });
    expect((await read()).history).toHaveLength(1);
  });
});
