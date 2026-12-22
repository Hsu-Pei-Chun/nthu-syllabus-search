// 匯入：讀校方課綱總表 → 下載 PDF 抽出文字（文字檔課綱直接取用）→ 寫成 data/syllabi-<學期>.json，並更新 data/semesters.json。
// 每學期一個檔案，舊學期不會被動到。同一學期可以有多個總表（PDF 總表、文字檔總表），各自匯入後合併在同一個檔案；
// 再匯入某個總表只會更動來自該總表的課綱，PDF 只下載有變動的（ETag／Last-Modified）。
//
// 用法：
//   npx tsx src/build-index.ts <總表網址> [<總表網址> …]   匯入（或更新）這些總表（可一次給 PDF 與文字檔兩個）
//   npx tsx src/build-index.ts --refresh-latest            重新整理最新一個學期的所有總表（排程用）
//   npx tsx src/build-index.ts --refresh-all               重新整理所有學期的總表（PDF 沒變就不重抓；補齊新欄位時用）
//   npx tsx src/build-index.ts --catalog                   只重新產生跨學期彙整檔（courses.json、history/）
//
// 每次匯入後都會重新產生跨學期彙整檔：data/courses.json（每門課開過哪些學期）與
// data/history/<系所>.json（每次開課的教師、時間、學分），小工具用來標示「近 3 年曾開設」與顯示歷年開課紀錄。
//
// 課程簡述＋TAG 的 Excel（.xlsx）也用同一個指令匯入：給 Excel 網址或本機檔案路徑皆可，
// 存成 data/briefs-<學期>.json（每學期一份，再匯入會整份取代），小工具載入時依科號與課綱合併。
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodeHtml, parseSyllabusIndex, type SyllabusEntry } from './parse.ts';
import { semesterLabel, semesterOf } from './semester.ts';
import { withBriefs, type Doc } from './search.ts';
import { buildCatalog, historyFileName, type CoursesFile } from './catalog.ts';
import { isXlsx, readFirstSheet } from './xlsx.ts';
import { parseBriefRows, type Brief } from './brief.ts';
import { isOfferingSheet, parseOfferingRows, type DeptInfo, type OfferingRow } from './offerings.ts';
import { gunzipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';

/** source：這份課綱來自哪個總表網址；pdfUrl 為空字串表示文字檔課綱 */
export type StoredDoc = Doc & { source: string; etag: string; lastModified: string; pages: number; error: string };
export type SemesterFile = { id: string; label: string; sources: string[]; updatedAt: string; docs: StoredDoc[] };
export type BriefFile = { id: string; source: string; updatedAt: string; briefs: Brief[] };
export type Failure = { code: string; error: string };
export type SemesterInfo = {
  id: string; label: string; sources: string[]; updatedAt: string;
  /** count：課綱或簡述任一有的課程數（科號聯集） */
  count: number; pdf: number; textDocs: number;
  /** 簡述／TAG：筆數與來源（網址，或本機上傳的檔名 file:xxx.xlsx）；沒有時為 0 與空字串 */
  briefs: number; briefSource: string;
  noText: number; failed: number; failures: Failure[];
};
export type ImportResult = { info: SemesterInfo; updated: number; unchanged: number; failed: number; removed: number };

type Extract = (bytes: Uint8Array) => Promise<{ pages: number; text: string }>;
type Options = {
  url: string;
  dataDir: string;
  /** 只匯入這個學期（上傳頁上傳的檔案：只取代該學期，其他學期不動）；省略時由 uploads/<學期>/ 路徑判斷 */
  semester?: string;
  fetchImpl?: typeof fetch;
  extract?: Extract;
  concurrency?: number;
  now?: () => Date;
  log?: (msg: string) => void;
};

const UA = 'Mozilla/5.0 (compatible; nthu-syllabus-search importer)';
const PAGE_TIMEOUT_MS = 60_000;
const PDF_TIMEOUT_MS = 45_000;
const MAX_PDF_BYTES = 30 * 1024 * 1024;
const MAX_FAILURES_KEPT = 50;

// 注意：package.json 必須保留 pdfjs-dist。unpdf 偵測到它就改用完整版 pdf.js 與其附帶的 CMap／字型資料；
// 少了它，部分課綱的中文字型無法轉成文字，中文整段消失（見 tests/extract.test.ts）。
export async function extractPdfText(bytes: Uint8Array): Promise<{ pages: number; text: string }> {
  const { getDocumentProxy, extractText } = await import('unpdf');
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  try {
    const { totalPages, text } = await extractText(pdf, { mergePages: true });
    // 空白一律收成一個，資料檔小很多；搜尋本來就忽略空白
    return { pages: totalPages, text: text.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim() };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export const semesterFile = (dataDir: string, id: string) => path.join(dataDir, `syllabi-${id}.json`);
export const semestersFile = (dataDir: string) => path.join(dataDir, 'semesters.json');

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; } catch { return fallback; }
}

/** 舊版資料檔只有一個 url、課綱沒有 source：補成新格式 */
type LegacyFile = Omit<SemesterFile, 'sources' | 'docs'> & { url?: string; sources?: string[]; docs: (Omit<StoredDoc, 'source'> & { source?: string })[] };
async function readSemester(file: string): Promise<SemesterFile | null> {
  const f = await readJson<LegacyFile | null>(file, null);
  if (!f) return null;
  const { url, ...rest } = f;
  const sources = f.sources ?? (url ? [url] : []);
  return { ...rest, sources, docs: f.docs.map(d => ({ ...d, source: d.source ?? url ?? '' })) };
}
type LegacyInfo = Partial<SemesterInfo> & { id: string; url?: string };
async function readSemesters(dataDir: string): Promise<LegacyInfo[]> {
  return readJson<LegacyInfo[]>(semestersFile(dataDir), []);
}
export const sourcesOf = (s: LegacyInfo) => s.sources ?? (s.url ? [s.url] : []);

/** 先寫暫存檔再改名，避免中途失敗留下半個檔案 */
async function writeAtomic(file: string, content: string) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file + '.tmp', content, 'utf8');
  await rename(file + '.tmp', file);
}

/** 一份課綱一行：git diff 只會顯示有變動的課，倉庫也比較小 */
export function serializeSemester(f: SemesterFile): string {
  const head = JSON.stringify({ id: f.id, label: f.label, sources: f.sources, updatedAt: f.updatedAt });
  return head.slice(0, -1) + ',"docs":[\n' + f.docs.map(d => JSON.stringify(d)).join(',\n') + '\n]}\n';
}

export const briefFile = (dataDir: string, id: string) => path.join(dataDir, `briefs-${id}.json`);

export function serializeBriefs(f: BriefFile): string {
  const head = JSON.stringify({ id: f.id, source: f.source, updatedAt: f.updatedAt });
  return head.slice(0, -1) + ',"briefs":[\n' + f.briefs.map(b => JSON.stringify(b)).join(',\n') + '\n]}\n';
}

export function summarize(f: SemesterFile, b: BriefFile | null = null): SemesterInfo {
  const textDocs = f.docs.filter(d => !d.pdfUrl).length;
  const errors = f.docs.filter(d => d.error);
  const codes = new Set([...f.docs.map(d => d.code), ...(b?.briefs ?? []).map(x => x.code)]);
  return {
    id: f.id, label: f.label, sources: f.sources,
    updatedAt: b && b.updatedAt > f.updatedAt ? b.updatedAt : f.updatedAt,
    count: codes.size, pdf: f.docs.length - textDocs, textDocs,
    briefs: b?.briefs.length ?? 0, briefSource: b?.source ?? '',
    noText: f.docs.filter(d => !d.error && !d.text).length,
    failed: errors.length,
    failures: errors.slice(0, MAX_FAILURES_KEPT).map(d => ({ code: d.code, error: d.error })),
  };
}

/** 重新計算某學期在 semesters.json 的那一筆（課綱或簡述任一更新後呼叫） */
async function writeInfo(dataDir: string, id: string): Promise<SemesterInfo> {
  const sem = (await readSemester(semesterFile(dataDir, id)))
    ?? { id, label: semesterLabel(id), sources: [], updatedAt: '', docs: [] };
  const info = summarize(sem, await readJson<BriefFile | null>(briefFile(dataDir, id), null));
  const list = (await readSemesters(dataDir)).filter(s => s.id !== id);
  list.push(info);
  list.sort((a, b) => b.id.localeCompare(a.id));
  await writeAtomic(semestersFile(dataDir), JSON.stringify(list, null, 2) + '\n');
  return info;
}

export const coursesFile = (dataDir: string) => path.join(dataDir, 'courses.json');
export const offeringsFile = (dataDir: string) => path.join(dataDir, 'offerings.json');
export type OfferingsFile = { source: string; updatedAt: string; semesters: string[]; depts: Record<string, DeptInfo>; offerings: OfferingRow[] };

/**
 * 課務組提供的歷年開課資料（Excel）：整份取代 data/offerings.json（每次給的都是完整的多學年資料）。
 * 只匯入「沒有課綱總表」的學期也沒關係，跨學期彙整會把兩種來源合併。
 */
export async function importOfferings(rows: string[][], source: string, opts: Pick<Options, 'dataDir' | 'now' | 'log' | 'semester'>): Promise<{ count: number; semesters: string[]; unchanged: boolean }> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const file = offeringsFile(opts.dataDir);
  const prev = await readJson<OfferingsFile | null>(file, null);
  let { offerings, depts } = parseOfferingRows(rows);
  if (offerings.length === 0) throw new Error('Excel 裡沒有任何課程');
  if (opts.semester) {
    // 只取代這一學期：其他學期的開課資料原樣保留；Excel 裡其他學期的列略過
    const id = opts.semester;
    const mine = offerings.filter(o => o.code.startsWith(id));
    if (mine.length === 0) throw new Error(`Excel 裡沒有 ${semesterLabel(id)}（科號 ${id} 開頭）的課程`);
    const others = offerings.length - mine.length;
    if (others) log(`略過不屬於 ${semesterLabel(id)} 的 ${others} 門次`);
    log(`${semesterLabel(id)}：以新檔取代此學期的開課資料（原有 ${(prev?.offerings ?? []).filter(o => o.code.startsWith(id)).length} 門次）`);
    offerings = [...(prev?.offerings ?? []).filter(o => !o.code.startsWith(id)), ...mine].sort((a, b) => a.code.localeCompare(b.code));
    depts = { ...(prev?.depts ?? {}), ...depts };
    source = prev?.source ?? source;
  }
  const semesters = [...new Set(offerings.map(o => o.code.slice(0, 5)))].sort((a, b) => b.localeCompare(a));
  const unchanged = prev !== null && JSON.stringify(prev.offerings) === JSON.stringify(offerings) && JSON.stringify(prev.depts) === JSON.stringify(depts);
  if (!unchanged) {
    const head = JSON.stringify({ source, updatedAt: now().toISOString(), semesters, depts });
    await writeAtomic(file, head.slice(0, -1) + ',"offerings":[\n' + offerings.map(o => JSON.stringify(o)).join(',\n') + '\n]}\n');
  }
  log(`歷年開課資料：${offerings.length} 門次，${semesters.length} 個學期（${semesters[semesters.length - 1]}–${semesters[0]}）${unchanged ? '，沒有變動' : ''}`);
  if (opts.semester) return { count: offerings.filter(o => o.code.startsWith(opts.semester!)).length, semesters: [opts.semester], unchanged };
  return { count: offerings.length, semesters, unchanged };
}

/**
 * 依所有學期的課綱與簡述重新產生跨學期彙整檔（只收最近 10 個學年度）。
 * 內容沒變的檔案不重寫；已經沒有課的系所檔會刪掉。
 */
export async function writeCatalog(dataDir: string): Promise<CoursesFile> {
  const list = await readSemesters(dataDir);
  const semesters = await Promise.all(list.map(async s => {
    const sem = await readSemester(semesterFile(dataDir, s.id));
    const briefs = await readJson<BriefFile | null>(briefFile(dataDir, s.id), null);
    return { id: s.id, docs: withBriefs(sem?.docs ?? [], briefs?.briefs ?? []) };
  }));
  const off = await readJson<OfferingsFile | null>(offeringsFile(dataDir), null);
  const { courses, history } = buildCatalog(semesters, off ?? undefined);
  const writeIfChanged = async (file: string, content: string) => {
    const old = await readFile(file, 'utf8').catch(() => null);
    if (old !== content) await writeAtomic(file, content);
  };
  // 一門課一行，git diff 比較好讀
  const { courses: _list, ...meta } = courses;
  const head = JSON.stringify(meta);
  await writeIfChanged(coursesFile(dataDir), head.slice(0, -1) + ',"courses":[\n' + courses.courses.map(c => JSON.stringify(c)).join(',\n') + '\n]}\n');
  const keep = new Set<string>();
  for (const h of history) {
    const name = historyFileName(h.dept);
    keep.add(path.basename(name));
    const body = Object.entries(h.courses).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n');
    await writeIfChanged(path.join(dataDir, name), `{"dept":${JSON.stringify(h.dept)},"courses":{\n${body}\n}}\n`);
  }
  const dir = path.join(dataDir, 'history');
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    if (f.endsWith('.json') && !keep.has(f)) await rm(path.join(dir, f));
  }
  return courses;
}

/** 上傳頁存進 repo 的檔案：uploads/<學期>/<種類>.<副檔名>；回傳學期代碼 */
export function uploadSemester(p: string): string | undefined {
  return /(?:^|[\\/])uploads[\\/](\d{5})[\\/][^\\/]+$/.exec(p)?.[1];
}
/** 上傳檔的來源記成 repo 內的相對路徑（排程可重新讀取）；其他本機檔記成 file:檔名 */
const isUploadSource = (s: string) => /^uploads\/\d{5}\//.test(s);

/** 讀網址或本機檔；回傳內容與記錄用的來源名稱。.gz 結尾的本機檔先解壓（上傳頁把 HTML 壓縮後才存進 repo） */
async function load(url: string, fetchImpl: typeof fetch): Promise<{ bytes: Uint8Array<ArrayBufferLike>; contentType: string; finalUrl: string; source: string }> {
  if (!/^https?:\/\//i.test(url)) {
    let bytes: Uint8Array = new Uint8Array(await readFile(url));
    if (/\.gz$/i.test(url)) bytes = gunzipSync(bytes);
    const up = uploadSemester(url);
    const source = up ? `uploads/${up}/${path.basename(url)}` : `file:${path.basename(url)}`;
    return { bytes, contentType: '', finalUrl: 'https://www.ccxp.nthu.edu.tw/', source };
  }
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(PAGE_TIMEOUT_MS), redirect: 'follow' });
  if (!res.ok) throw new Error(`讀取失敗（HTTP ${res.status}）`);
  return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: res.headers.get('content-type') ?? '', finalUrl: res.url || url, source: url };
}

export type BriefResult = { info: SemesterInfo; count: number; matched: number; unchanged: boolean; semesters: string[] };

/** 一個 Excel 可能含多個學期（例：110 學年度上、下學期合在一個檔；108–114 學年度含暑期合在一個檔），依科號前 5 碼分別存成各學期的簡述檔。
 *  數量不到最多那個學期一成的學期視為零星異常科號，略過。暑期課少，另跟暑期比：至少 20 門且不到最多那個暑期一成才略過。 */
export async function importBriefs(bytes: Uint8Array, source: string, opts: Pick<Options, 'dataDir' | 'now' | 'log' | 'semester'>): Promise<BriefResult> {
  const log = opts.log ?? (() => {});
  const all = parseBriefRows(readFirstSheet(bytes)).sort((a, b) => a.code.localeCompare(b.code));
  if (all.length === 0) throw new Error('Excel 裡沒有任何課程');
  if (opts.semester) {
    // 上傳頁：只取代選定的學期（整份取代該學期的簡述檔），Excel 裡其他學期的列略過
    const id = opts.semester;
    const mine = all.filter(b => b.code.startsWith(id));
    if (mine.length === 0) throw new Error(`Excel 裡沒有 ${semesterLabel(id)}（科號 ${id} 開頭）的課程`);
    if (all.length > mine.length) log(`略過不屬於 ${semesterLabel(id)} 的 ${all.length - mine.length} 門`);
    const r = await importSemesterBriefs(id, mine, source, opts, true);
    return { ...r, semesters: [id] };
  }
  const groups = new Map<string, Brief[]>();
  for (const b of all) {
    const id = b.code.slice(0, 5);
    if (/^\d{5}$/.test(id)) groups.set(id, [...(groups.get(id) ?? []), b]);
  }
  const largest = Math.max(0, ...[...groups.values()].map(g => g.length));
  if (largest === 0) semesterOf([]); // 丟出「無法判斷學期」
  const isSummer = (id: string) => id.endsWith('30');
  const largestOf = (summer: boolean) => Math.max(0, ...[...groups].filter(([id]) => isSummer(id) === summer).map(([, g]) => g.length));
  const keep = (id: string) => {
    const n = groups.get(id)!.length;
    return isSummer(id) ? n >= Math.max(20, largestOf(true) * 0.1) : n >= largestOf(false) * 0.1;
  };
  let ids = [...groups.keys()].filter(id => groups.get(id)!.length >= largest * 0.1 || keep(id)).sort((a, b) => b.localeCompare(a));
  const skipped = [...groups.keys()].filter(id => !ids.includes(id));
  if (skipped.length) log(`略過零星科號：${skipped.map(id => `${id}（${groups.get(id)!.length} 門）`).join('、')}`);
  // 已經從上傳頁上傳過簡述檔的學期以上傳的為準，不被網址上的多學期合併檔覆蓋
  const infos = await readSemesters(opts.dataDir);
  const uploaded = ids.filter(id => isUploadSource(infos.find(s => s.id === id)?.briefSource ?? ''));
  if (uploaded.length) {
    log(`略過已由上傳頁更新簡述／TAG 的學期：${uploaded.map(semesterLabel).join('、')}`);
    ids = ids.filter(id => !uploaded.includes(id));
    if (ids.length === 0) return { info: (await readSemesters(opts.dataDir)).find(s => s.id === uploaded[0]) as SemesterInfo, count: 0, matched: 0, unchanged: true, semesters: [] };
  }
  if (ids.length > 1) log(`這個 Excel 含 ${ids.length} 個學期：${ids.map(semesterLabel).join('、')}`);

  const results: Omit<BriefResult, 'semesters'>[] = [];
  for (const id of ids) results.push(await importSemesterBriefs(id, groups.get(id)!, source, opts));
  const main = results[ids.indexOf(semesterOf(all.map(b => b.code)))] ?? results[0];
  return {
    info: main.info,
    count: results.reduce((n, r) => n + r.count, 0),
    matched: results.reduce((n, r) => n + r.matched, 0),
    unchanged: results.every(r => r.unchanged),
    semesters: ids,
  };
}

async function importSemesterBriefs(id: string, briefs: Brief[], source: string, opts: Pick<Options, 'dataDir' | 'now' | 'log'>, replace = false): Promise<Omit<BriefResult, 'semesters'>> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const file = briefFile(opts.dataDir, id);
  const prev = await readJson<BriefFile | null>(file, null);
  const sem = await readSemester(semesterFile(opts.dataDir, id));
  const have = new Set((sem?.docs ?? []).map(d => d.code));
  const matched = briefs.filter(b => have.has(b.code)).length;
  log(`${semesterLabel(id)}：簡述／TAG ${briefs.length} 門，其中 ${matched} 門有課綱${replace && prev ? `（取代原有的 ${prev.briefs.length} 門）` : ''}`);

  // 新檔沒有課名、教師、語言等欄（例：108–114 合併檔只有科號、課名、TAG、簡述）時，沿用舊簡述檔同一科號的這些欄位
  const old = new Map((prev?.briefs ?? []).map(b => [b.code, b]));
  briefs = briefs.map(b => {
    const o = old.get(b.code);
    if (!o) return b;
    const m: Brief = { ...b };
    for (const k of ['name', 'nameEn', 'teacher', 'lang'] as const) if (!m[k] && o[k]) m[k] = o[k];
    if (!m.teacherEn && o.teacherEn) m.teacherEn = o.teacherEn;
    if (!m.missing && o.missing && !m.lang) m.missing = true;
    return m;
  });
  const unchanged = prev !== null && prev.source === source && JSON.stringify(prev.briefs) === JSON.stringify(briefs);
  if (!unchanged) await writeAtomic(file, serializeBriefs({ id, source, updatedAt: now().toISOString(), briefs }));
  const info = await writeInfo(opts.dataDir, id);
  log(unchanged ? '完成：簡述／TAG 沒有變動' : `完成：簡述／TAG 已更新（${briefs.length} 門）`);
  return { info, count: briefs.length, matched, unchanged };
}

/** 依內容自動分辨：Excel → 簡述／TAG；HTML → 課綱總表 */
export async function importAny(opts: Options): Promise<{ kind: 'briefs'; result: BriefResult } | { kind: 'offerings'; result: Awaited<ReturnType<typeof importOfferings>> } | { kind: 'syllabi'; result: ImportResult }> {
  const loaded = await load(opts.url, opts.fetchImpl ?? fetch);
  const semester = opts.semester ?? uploadSemester(opts.url);
  const o = { ...opts, semester, url: loaded.source };
  if (isXlsx(loaded.bytes)) {
    const rows = readFirstSheet(loaded.bytes);
    if (isOfferingSheet(rows)) return { kind: 'offerings', result: await importOfferings(rows, loaded.source, o) };
    return { kind: 'briefs', result: await importBriefs(loaded.bytes, loaded.source, o) };
  }
  return { kind: 'syllabi', result: await importSemester(o, loaded) };
}

export async function importSemester(opts: Options, loaded?: Awaited<ReturnType<typeof load>>): Promise<ImportResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const extract = opts.extract ?? extractPdfText;
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const source = opts.url;

  let page: Awaited<ReturnType<typeof load>>;
  try { page = loaded ?? await load(source, fetchImpl); } catch (e) {
    throw new Error(`總表頁${e instanceof Error ? e.message : e}`);
  }
  const html = decodeHtml(page.bytes, page.contentType);
  const entries = parseSyllabusIndex(html, page.finalUrl);
  if (entries.length === 0) {
    if (!/^https?:\/\//i.test(source)) throw new Error('這個 HTML 檔裡找不到任何課綱，請確認是校方的課程大綱總表（PDF 檔或文字檔總表）');
    const hint = /維護中/.test(html) ? '（校方網站顯示「網頁維護中」，請稍後再試）' : '，請確認網址是否正確';
    throw new Error(`總表頁上找不到任何課綱${hint}`);
  }

  const id = semesterOf(entries.map(e => e.code));
  if (opts.semester && opts.semester !== id) throw new Error(`這個總表是 ${semesterLabel(id)} 的課綱，不是 ${semesterLabel(opts.semester)}`);
  const file = semesterFile(opts.dataDir, id);
  const prevFile = await readSemester(file);
  const prevDocs = prevFile?.docs ?? [];
  const prev = new Map(prevDocs.map(d => [d.code, d]));
  const textCount = entries.filter(e => e.text !== undefined).length;
  log(`${semesterLabel(id)}：總表 ${entries.length} 門（PDF ${entries.length - textCount}、文字檔 ${textCount}），此學期已有資料 ${prev.size} 門`);

  async function fetchDoc(entry: SyllabusEntry, old: StoredDoc | undefined): Promise<StoredDoc | 'not-modified'> {
    const headers: Record<string, string> = { 'User-Agent': UA };
    // 只有上次成功、且網址相同時才用條件式請求；上次失敗的整個重抓
    if (old && old.pdfUrl === entry.pdfUrl && !old.error) {
      if (old.etag) headers['If-None-Match'] = old.etag;
      if (old.lastModified) headers['If-Modified-Since'] = old.lastModified;
    }
    const res = await fetchImpl(entry.pdfUrl, { headers, signal: AbortSignal.timeout(PDF_TIMEOUT_MS), redirect: 'follow' });
    if (res.status === 304) return 'not-modified';
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers.get('content-length') ?? 0) > MAX_PDF_BYTES) throw new Error('檔案過大');
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > MAX_PDF_BYTES) throw new Error('檔案過大');
    if (new TextDecoder('latin1').decode(bytes.slice(0, 1024)).indexOf('%PDF') < 0) throw new Error('不是 PDF 檔');
    const { pages, text } = await extract(bytes);
    return { ...entry, source, etag: res.headers.get('etag') ?? '', lastModified: res.headers.get('last-modified') ?? '', pages, text, error: '' };
  }

  const out = new Map<string, StoredDoc>();
  let updated = 0, unchanged = 0, failed = 0, done = 0, next = 0;

  // 文字檔課綱：全文就在總表頁上，不必另外下載
  const pdfEntries: SyllabusEntry[] = [];
  for (const entry of entries) {
    if (entry.text === undefined) { pdfEntries.push(entry); continue; }
    const doc: StoredDoc = { ...entry, text: entry.text, pdfUrl: '', source, etag: '', lastModified: '', pages: 0, error: '' };
    const old = prev.get(entry.code);
    if (old && JSON.stringify(old) === JSON.stringify(doc)) unchanged++; else updated++;
    out.set(entry.code, doc);
  }

  const worker = async () => {
    while (next < pdfEntries.length) {
      const entry = pdfEntries[next++];
      const old = prev.get(entry.code);
      let lastError: unknown;
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        try {
          const r = await fetchDoc(entry, old);
          if (r === 'not-modified') {
            // PDF 沒變，但總表上的課名、教師、時間可能改了
            out.set(entry.code, { ...old!, ...entry, source });
            unchanged++;
          } else {
            out.set(entry.code, r);
            updated++;
          }
          ok = true;
        } catch (e) { lastError = e; }
      }
      if (!ok) {
        const error = lastError instanceof Error ? lastError.message : String(lastError);
        failed++;
        // 保留舊的文字讓搜尋仍可用，並記下錯誤：下次會整個重抓
        out.set(entry.code, old && old.pdfUrl
          ? { ...old, ...entry, source, error }
          : { ...entry, text: '', source, etag: '', lastModified: '', pages: 0, error });
      }
      if (++done % 100 === 0 || done === pdfEntries.length) log(`  PDF 已處理 ${done} / ${pdfEntries.length}`);
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 2 }, worker));

  // 來自這個總表、但總表上已經沒有的課 → 移除；其他總表的課原樣保留。
  // 上傳頁上傳的總表取代此學期同一種（PDF 或文字檔）的全部課綱，不論原本來自哪個總表網址
  const isPdfIndex = entries.length - textCount >= textCount;
  const replaced = (d: StoredDoc) => d.source === source || (opts.semester !== undefined && isPdfIndex === !!d.pdfUrl);
  const removed = prevDocs.filter(d => replaced(d) && !out.has(d.code)).length;
  for (const d of prevDocs) if (!replaced(d) && !out.has(d.code)) out.set(d.code, d);
  const docs = [...out.values()].sort((a, b) => a.code.localeCompare(b.code));
  // 已經沒有任何課綱的總表網址（被上傳的檔案取代）從來源清單拿掉，排程就不會再讀舊網址
  const used = new Set(docs.map(d => d.source));
  const sources = [...new Set([...(prevFile?.sources ?? []), source])].filter(s => used.has(s));
  const label = semesterLabel(id);
  const prevInfo = (await readSemesters(opts.dataDir)).find(s => s.id === id);

  // 內容完全沒變就不重寫：更新時間代表「課綱上次有變動」，排程也不會每週產生空的提交
  const sameDocs = prevFile !== null && prevFile.sources.includes(source) && JSON.stringify(prevFile.docs) === JSON.stringify(docs);
  if (sameDocs && prevInfo?.sources && prevInfo.briefSource !== undefined) {
    log(`完成：沒有任何變動（未變更 ${unchanged}、失敗 ${failed}），資料檔維持不變`);
    return { info: prevInfo as SemesterInfo, updated, unchanged, failed, removed };
  }

  const semester: SemesterFile = { id, label, sources, updatedAt: (sameDocs ? prevFile!.updatedAt : now().toISOString()), docs };
  await writeAtomic(file, serializeSemester(semester));
  const info = await writeInfo(opts.dataDir, id);

  log(`完成：新增或更新 ${updated}、未變更 ${unchanged}、失敗 ${failed}、移除 ${removed}；此學期共 ${info.count} 門（PDF ${info.pdf}、文字檔 ${info.textDocs}）`);
  return { info, updated, unchanged, failed, removed };
}

export const uploadsDir = 'uploads';
export const uploadsManifest = (dataDir: string) => path.join(dataDir, 'uploads.json');
/** 每個上傳檔最後一次匯入的結果（上傳頁顯示用）。meta 是上傳頁一起存的 <檔名>.meta.json（原始檔名、上傳時間） */
export type UploadRecord = { sha256: string; importedAt: string; ok: boolean; log: string[]; name?: string; uploadedAt?: string; uploader?: string };
/** files：每個上傳檔最後一次的結果；history：最近的上傳紀錄（新到舊，最多 HISTORY_MAX 筆） */
export type UploadHistory = UploadRecord & { path: string };
export type UploadsFile = {
  files: Record<string, UploadRecord>; history: UploadHistory[];
  /** 各學期現有的開課資料門次：上傳頁用來判斷新檔是不是少了很多 */
  offerings?: Record<string, number>;
};
const HISTORY_MAX = 200;

const KIND_ORDER = ['offerings', 'syllabus-pdf', 'syllabus-txt', 'briefs'];
/**
 * 匯入上傳頁存進 repo 的檔案（uploads/<學期>/）：內容和上次匯入時不同的才匯入，只取代該學期。
 * 一次推送多個檔案、或排程合併了多次推送時，全部一起處理。回傳有沒有匯入失敗。
 */
export async function importUploads(dataDir: string, root = uploadsDir, log: (m: string) => void = () => {}, now = () => new Date()): Promise<{ imported: string[]; failed: string[] }> {
  const stored = await readJson<Partial<UploadsFile>>(uploadsManifest(dataDir), {});
  const manifest: Record<string, UploadRecord> = stored.files ?? {};
  const history: UploadHistory[] = stored.history ?? [];
  const files: string[] = [];
  for (const sem of (await readdir(root).catch(() => [] as string[])).filter(d => /^\d{5}$/.test(d)).sort()) {
    for (const f of await readdir(path.join(root, sem))) if (!f.endsWith('.meta.json')) files.push(`uploads/${sem}/${f}`);
  }
  const kindRank = (f: string) => { const i = KIND_ORDER.indexOf(path.basename(f).split('.')[0]); return i < 0 ? 99 : i; };
  files.sort((a, b) => kindRank(a) - kindRank(b) || a.localeCompare(b));
  const imported: string[] = [], failed: string[] = [];
  for (const rel of files) {
    const abs = path.join(root, rel.slice('uploads/'.length));
    const sha256 = createHash('sha256').update(await readFile(abs)).digest('hex');
    if (manifest[rel]?.sha256 === sha256) continue;
    const lines: string[] = [];
    const say = (m: string) => { lines.push(m); log(m); };
    say(`== ${rel}`);
    let ok = true;
    try {
      const any = await importAny({ url: abs, dataDir, log: say, semester: uploadSemester(rel) });
      if (any.kind === 'syllabi') {
        const r = any.result, n = r.updated + r.unchanged + r.failed;
        if (n > 0 && r.failed / n > 0.2) { say(`PDF 下載失敗比例過高（${r.failed}/${n}），請稍後重新上傳或檢查校方網站`); ok = false; }
      }
    } catch (e) {
      say(`匯入失敗：${e instanceof Error ? e.message : e}`);
      ok = false;
    }
    const meta = await readJson<{ name?: string; uploadedAt?: string; uploader?: string }>(abs + '.meta.json', {});
    manifest[rel] = {
      sha256, importedAt: now().toISOString(), ok, log: lines.slice(-12),
      ...(meta.name ? { name: meta.name } : {}), ...(meta.uploadedAt ? { uploadedAt: meta.uploadedAt } : {}), ...(meta.uploader ? { uploader: meta.uploader } : {}),
    };
    history.unshift({ path: rel, ...manifest[rel] });
    (ok ? imported : failed).push(rel);
  }
  if (imported.length || failed.length) {
    const files = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
    const out: UploadsFile = { ...stored, files, history: history.slice(0, HISTORY_MAX) };
    await writeAtomic(uploadsManifest(dataDir), JSON.stringify(out, null, 2) + '\n');
  }
  return { imported, failed };
}

/** 把各學期現有的開課資料門次記進 uploads.json（有變動才寫） */
export async function writeOfferingCounts(dataDir: string): Promise<void> {
  const off = await readJson<OfferingsFile | null>(offeringsFile(dataDir), null);
  if (!off) return;
  const offerings: Record<string, number> = {};
  for (const id of off.semesters) offerings[id] = 0;
  for (const o of off.offerings) offerings[o.code.slice(0, 5)]++;
  const stored = await readJson<Partial<UploadsFile>>(uploadsManifest(dataDir), {});
  if (JSON.stringify(stored.offerings) === JSON.stringify(offerings)) return;
  const out: UploadsFile = { files: stored.files ?? {}, history: stored.history ?? [], offerings };
  await writeAtomic(uploadsManifest(dataDir), JSON.stringify(out, null, 2) + '\n');
}

/** 排程重新整理用：網址，或還在 repo 裡的上傳檔 */
const refreshable = (u: string) => /^https?:\/\//i.test(u) || (isUploadSource(u) && existsSync(u));

async function main() {
  const dataDir = path.resolve('data');
  // 網址可以用空白、換行或逗號分隔（GitHub Actions 的輸入框只有一行）
  // （本機檔案路徑可能含空白，只拆以 http 開頭的參數）
  let urls = process.argv.slice(2).flatMap(a => (/^\s*https?:/i.test(a) ? a.split(/[\s,，]+/) : [a.trim()])).filter(Boolean);
  if (urls.length === 1 && urls[0] === '--uploads') {
    const r = await importUploads(dataDir, path.resolve(uploadsDir), m => console.log(m));
    await writeOfferingCounts(dataDir);
    if (r.imported.length + r.failed.length === 0) { console.log('沒有新上傳的檔案'); return; }
    const c = await writeCatalog(dataDir);
    console.log(`\n跨學期彙整：${c.semesters.length} 個學期、${c.courses.length} 門課`);
    if (r.failed.length) { console.error(`有 ${r.failed.length} 個上傳檔匯入失敗：${r.failed.join('、')}`); process.exitCode = 1; }
    return;
  }
  if (urls.length === 1 && urls[0] === '--catalog') {
    const c = await writeCatalog(dataDir);
    console.log(`彙整完成：${c.semesters.length} 個學期、${c.courses.length} 門課`);
    return;
  }
  if (urls.length === 1 && urls[0] === '--refresh-all') {
    // 多個學期共用一個簡述 Excel（108–114 合併檔）時只下載一次
    urls = [...new Set((await readSemesters(dataDir)).flatMap(s => [...sourcesOf(s), s.briefSource ?? '']))].filter(refreshable);
  } else if (urls.length === 0 || (urls.length === 1 && urls[0] === '--refresh-latest')) {
    const latest = (await readSemesters(dataDir))[0];
    if (!latest) throw new Error('還沒有任何學期的資料，請提供總表網址：npx tsx src/build-index.ts <網址>');
    // 本機匯入的簡述檔（file:…）沒辦法重新下載，略過；上傳頁存進 repo 的檔案（uploads/…）重新讀取，PDF 課綱有改的會重抓
    urls = [...sourcesOf(latest), latest.briefSource ?? ''].filter(refreshable);
  }

  // 每個來源各自匯入：其中一個失敗不影響其他的，但最後讓排程顯示失敗以便察覺
  for (const url of urls) {
    console.log(`\n== ${url}`);
    try {
      const any = await importAny({ url, dataDir, log: m => console.log(m) });
      if (any.kind !== 'syllabi') continue;
      const r = any.result;
      const pdfInRun = r.updated + r.unchanged + r.failed;
      // 失敗太多多半是校方網站故障（資料檔仍已寫入，保留舊文字）
      if (pdfInRun > 0 && r.failed / pdfInRun > 0.2) {
        console.error(`失敗比例過高（${r.failed}/${pdfInRun}），請檢查網址或校方網站。`);
        process.exitCode = 1;
      }
    } catch (e) {
      console.error(`匯入失敗：${e instanceof Error ? e.message : e}`);
      process.exitCode = 1;
    }
  }
  const c = await writeCatalog(dataDir);
  console.log(`\n跨學期彙整：${c.semesters.length} 個學期、${c.courses.length} 門課`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
