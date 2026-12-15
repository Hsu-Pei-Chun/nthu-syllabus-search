// 跨學期的課程彙整與篩選（純函式，不連網，方便測試）。
//
// 科號格式：學期 5 碼＋系所 4 碼（不足補空格）＋課程編號 4 碼＋班別 2 碼，例如「11510AES 450100」。
// 「同一門課」以「系所＋課程編號＋課名」認定：同課號的不同班合併成一列，
// 課號相同但課名不同（例如每學期主題不同的專題課）則分開。
import { compactText, type Doc } from './search.ts';
import type { DeptInfo, OfferingRow } from './offerings.ts';
import { resolveTeacherNames, splitEn, splitTeacher, splitZh, teacherText, type TeacherEvidence, type TeacherNames } from './teachers.ts';

export { splitTeacher, teacherText };

/** 最多保留幾個學年度的開課紀錄（含最新學年度） */
export const KEEP_YEARS = 10;
/** 「近期」的學年度數（含最新學年度）：近 3 年曾開設 */
export const RECENT_YEARS = 3;

/** 學年度（民國），例如 11510 → 115 */
export const academicYear = (semId: string) => Number(semId.slice(0, 3));
/** 系所代碼，例如「11510AES 450100」→「AES」 */
export const deptOf = (code: string) => code.slice(5, 9).trim();
/** 課號（不含學期與班別），例如「11510AES 450100」→「AES 4501」 */
export const courseNoOf = (code: string) => code.slice(5, 13).trimEnd();
/** 同一門課的識別：課號＋課名 */
export const courseKey = (code: string, name: string) => `${courseNoOf(code)}|${name.trim()}`;

// ---- 上課時間 ----
// 清大的上課時間代碼：星期（M T W R F S U）＋節次（1–4 上午、n 中午、5–9 下午、a–d 晚上），例如 W2W3W4。

export const DAYS = ['M', 'T', 'W', 'R', 'F', 'S', 'U'] as const;
export type Day = typeof DAYS[number];
export const PARTS = ['morning', 'noon', 'afternoon', 'evening'] as const;
export type Part = typeof PARTS[number];

const PART_OF: Record<string, Part> = {
  1: 'morning', 2: 'morning', 3: 'morning', 4: 'morning', n: 'noon',
  5: 'afternoon', 6: 'afternoon', 7: 'afternoon', 8: 'afternoon', 9: 'afternoon',
  a: 'evening', b: 'evening', c: 'evening', d: 'evening',
};

export type Slot = { day: Day; period: string; part: Part };

export function parseTime(time: string): Slot[] {
  const out: Slot[] = [];
  for (const m of time.matchAll(/([MTWRFSU])([1-9nabcd])/gi)) {
    const day = m[1].toUpperCase() as Day;
    const period = m[2].toLowerCase();
    out.push({ day, period, part: PART_OF[period] });
  }
  return out;
}

const PERIOD_ORDER = '1234n56789abcd';

/**
 * 上課時間改成易讀的分組：每個星期一組，連續的節次寫成範圍（中午 n 不併入範圍），
 * 例如 W2W3W4 → [{ day: 'W', periods: '2–4' }]、T3T4R3 → [T 3–4, R 3]。
 */
export function timeGroups(time: string): { day: Day; periods: string }[] {
  const byDay = new Map<Day, string[]>();
  for (const s of parseTime(time)) {
    if (!byDay.has(s.day)) byDay.set(s.day, []);
    const list = byDay.get(s.day)!;
    if (!list.includes(s.period)) list.push(s.period);
  }
  return DAYS.filter(d => byDay.has(d)).map(day => {
    const ps = byDay.get(day)!.sort((a, b) => PERIOD_ORDER.indexOf(a) - PERIOD_ORDER.indexOf(b));
    const runs: string[][] = [];
    for (const p of ps) {
      const last = runs[runs.length - 1];
      const prev = last?.[last.length - 1];
      if (last && p !== 'n' && prev !== 'n' && PERIOD_ORDER.indexOf(p) === PERIOD_ORDER.indexOf(prev!) + 1) last.push(p);
      else runs.push([p]);
    }
    return { day, periods: runs.map(r => (r.length > 1 ? `${r[0]}–${r[r.length - 1]}` : r[0])).join(' ') };
  });
}

// ---- 彙整資料檔（匯入時產生，小工具載入） ----

/**
 * 一次開課（courses.json 裡用陣列節省空間）：
 * [學期, 科號在課號之後的部分（通常是 2 碼班別）, 教師, 學分, 授課語言（中／英）, 學制（U 大學部／G 研究所）, 上課時間]
 * 科號 = 學期 + 課號（k 的「|」之前）+ 班別。上課時間以課務組新版歷年資料為準，沒有時用課綱總表的。
 */
export type OfferTuple = [sem: string, cls: string, teacher: string, credits: string, lang: string, level: string, time: string, notes?: OfferNotes];

/**
 * 新版歷年開課資料的備註（有才列）：x X-Class、a AIA 課程、r／re 遠距課型態（中／英）、g／ge 通識相關課類別（中／英）、p 有擋修。
 * 擋修條件全文較長，只放在各學期明細（history）。
 */
export type OfferNotes = { x?: 1; a?: 1; r?: string; re?: string; g?: string; ge?: string; p?: 1 };

/**
 * 通識相關課類別。新版 Excel 中英文各一欄，例如「*7:選修通識(人文學領域)」與「*7:Elective GE course (Humanities)」：
 * 去掉開頭代號，英文整理括號內多餘空白與「course: Natural Sciences」這類不一致寫法。
 * 舊版只有一欄中英混寫，例如「*7:人文歷史類 Humane Studies、Historical Studies」、
 * 「*3:向度四：公民、社會與世界 Dimension IV  (109學年度起適用)」：去掉開頭代號與適用學年註記後，
 * 第一個英文字母之前是中文、之後是英文。
 */
export function geNames(raw: string, rawEn?: string): { zh: string; en: string } {
  const strip = (v: string) => v.replace(/^\*\d+\s*[:：]\s*/, '').replace(/\s+/g, ' ').trim();
  // 同一註記重複兩次（例如「(Applicable before AY 108)(Applicable before AY 108)」）只留一個；括號內外多餘空白去掉
  const tidy = (v: string) => v.replace(/(\([^()]+\))(\s*\1)+/g, '$1').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  if (rawEn !== undefined) {
    const en = tidy(strip(rawEn.normalize('NFKC')).replace(/^(.*?GE course)\s*:\s*\(?\s*([^()]+?)\s*\)?(?=\s*\(|$)/i, '$1 ($2)'));
    // 108、109 學年度寫法不一：「核心通識 (向度2)」「核心通識（向度１）」→ 與 110 起一致的「核心通識(向度二)」
    const zh = tidy(strip(raw.normalize('NFKC')).replace(/\s+\(/g, '(').replace(/向度([1-6])/g, (_, d: string) => `向度${'一二三四五六'[Number(d) - 1]}`));
    return { zh, en };
  }
  const s = strip(raw).replace(/[（(]\s*\d+\s*學年度起適用\s*[)）]?/g, '').trim();
  const i = s.search(/[A-Za-z]/);
  return i < 0 ? { zh: s, en: '' } : { zh: s.slice(0, i).trim(), en: s.slice(i).trim() };
}

/** 一次開課的通識類別（中／英）；新版有英文欄就用英文欄，否則拆中英混寫的原文 */
const geOf = (o: OfferingRow) => (o.ge || o.geEn ? geNames(o.ge ?? '', o.geEn) : { zh: '', en: '' });

function notesOf(o: OfferingRow | undefined): OfferNotes | undefined {
  if (!o) return undefined;
  const n: OfferNotes = {};
  if (o.xclass) n.x = 1;
  if (o.aia) n.a = 1;
  if (o.remote) n.r = o.remote;
  if (o.remoteEn) n.re = o.remoteEn;
  const g = geOf(o);
  if (g.zh) n.g = g.zh;
  if (g.en) n.ge = g.en;
  if (o.prereq) n.p = 1;
  return Object.keys(n).length ? n : undefined;
}

/** k 是 courseKey（課號｜課名），系所與課名都可以從 k 取出；o 是每次開課（新到舊） */
export type CourseSummary = { k: string; nameEn: string; o: OfferTuple[] };
export const deptOfKey = (k: string) => k.slice(0, 4).trim();
export const courseNoOfKey = (k: string) => k.slice(0, k.indexOf('|'));
export const nameOfKey = (k: string) => k.slice(k.indexOf('|') + 1);
export const codeOf = (k: string, t: OfferTuple) => t[0] + courseNoOfKey(k) + t[1];

export type CoursesFile = {
  /** 最新學期 */
  latest: string;
  /** 「近 3 年」從哪個學年度起算（含） */
  recentFrom: number;
  /** 保留的最早學年度（含） */
  keepFrom: number;
  /** 範圍內有開課紀錄的學期（新到舊） */
  semesters: string[];
  /** 其中有課綱或簡述（可搜尋全文）的學期 */
  syllabusSems: string[];
  /** 其中來自課務組歷年開課資料的學期 */
  offeringSems: string[];
  /** 系所代碼 → 中英文名稱與所屬學院（來自歷年開課資料） */
  depts: Record<string, DeptInfo>;
  /** 教師中文名 → 英文名；個別科號的例外在 teacherEnAt（見 teachers.ts） */
  teacherEn?: Record<string, string>;
  teacherEnAt?: Record<string, Record<string, string>>;
  courses: CourseSummary[];
};

/** data/history/<系所>.json：每次開課的明細，展開某門課時才載入 */
export type Offering = {
  sem: string; code: string; teacher: string; time: string; credits: string; pdfUrl: string; text: boolean;
  /** 以下為新版歷年開課資料的備註，有才列 */
  xclass?: true; aia?: true; remote?: string; remoteEn?: string; ge?: string; geEn?: string;
  /** 擋修條件（只有中文） */
  prereq?: string;
};
export type HistoryFile = { dept: string; courses: Record<string, Offering[]> };

export type SemesterDocs = { id: string; docs: Doc[] };
export type OfferingData = { offerings: OfferingRow[]; depts: Record<string, DeptInfo> };

/**
 * 合併課綱／簡述（每學期）與課務組的歷年開課資料。同一學期同一科號兩邊都有時：
 * 簡述標為查無資料（#N/A）且歷年開課資料沒有的科號不列入。
 * 課名、學分、語言、學制、教師、上課時間以歷年開課資料為準（校方正式資料，也讓各學期課名一致），
 * 課綱連結取自課綱；舊版歷年資料沒有上課時間，就用課綱的。
 */
export function buildCatalog(semesters: SemesterDocs[], data: OfferingData = { offerings: [], depts: {} }): { courses: CoursesFile; history: HistoryFile[] } {
  const docSems = new Map(semesters.map(s => [s.id, new Map(s.docs.map(d => [d.code, d]))]));
  const offSems = new Map<string, Map<string, OfferingRow>>();
  for (const o of data.offerings) {
    const sem = o.code.slice(0, 5);
    if (!offSems.has(sem)) offSems.set(sem, new Map());
    offSems.get(sem)!.set(o.code, o);
  }
  const all = [...new Set([...docSems.keys(), ...offSems.keys()])].sort((a, b) => b.localeCompare(a));
  const latest = all[0] ?? '';
  const latestYear = latest ? academicYear(latest) : 0;
  const keepFrom = latestYear - KEEP_YEARS + 1;
  const recentFrom = latestYear - RECENT_YEARS + 1;
  const kept = all.filter(id => academicYear(id) >= keepFrom);

  // 教師英文名：課務組要求只用歷年開課資料的英文名欄（見 teachers.ts）。
  // 該次開課英文名空白、或沒有開課資料（只有課綱／簡述）的課，一律不顯示英文名，不借用同名教師其他學期的英文名
  const evidence: TeacherEvidence[] = [];
  for (const sem of kept) {
    for (const o of offSems.get(sem)?.values() ?? []) {
      if (o.teacherEn?.some(Boolean)) evidence.push({ code: o.code, zh: splitZh(o.teacher), en: o.teacherEn, aligned: true, level: 1 });
    }
  }
  const names = resolveTeacherNames(evidence);
  /** 這次開課哪些教師沒有英文名：對照表裡有這位老師時記成空字串，顯示時就不補 */
  const noEnglish = (code: string, zh: string[], en: string[] = []) => {
    zh.forEach((z, i) => { if (!en[i] && names.teacherEn[z]) (names.teacherEnAt[code] ??= {})[z] = ''; });
  };

  const summaries = new Map<string, CourseSummary>();
  const history = new Map<string, Map<string, Offering[]>>();
  for (const sem of kept) {
    const docs = docSems.get(sem) ?? new Map<string, Doc>();
    const offs = offSems.get(sem) ?? new Map<string, OfferingRow>();
    const codes = [...new Set([...docs.keys(), ...offs.keys()])].sort();
    for (const code of codes) {
      const d = docs.get(code), o = offs.get(code);
      // 簡述 Excel 查無此科號（語言等欄位是 #N/A），歷年開課資料也沒有：不是本校正式開課（外校課程或空殼科號），不列入
      if (d?.missing && !o) continue;
      const name = (o?.name || d?.name || '').trim();
      const k = courseKey(code, name);
      const courseNo = courseNoOf(code);
      const dept = deptOf(code);
      let s = summaries.get(k);
      // 學期由新到舊處理：英文課名以最近一次為準
      if (!s) { s = { k, nameEn: o?.nameEn || d?.nameEn || '', o: [] }; summaries.set(k, s); }
      if (!s.nameEn) s.nameEn = o?.nameEn || d?.nameEn || '';
      // 沒有開課資料時：簡述的教師欄列出全部教師，課綱只有主授教師
      const teacher = o?.teacher || splitZh(d?.briefTeacher ?? '').join(',') || splitTeacher(d?.teacher ?? '').zh;
      noEnglish(code, splitZh(teacher), o?.teacher ? o.teacherEn : []);
      const credits = o?.credits || d?.credits || '';
      const time = o?.time || d?.time || '';
      const notes = notesOf(o);
      const tuple: OfferTuple = [sem, code.slice(5 + courseNo.length), teacher, credits, o?.lang || d?.lang || '', o?.level ?? '', time];
      if (notes) tuple.push(notes);
      s.o.push(tuple);
      if (!history.has(dept)) history.set(dept, new Map());
      const byKey = history.get(dept)!;
      if (!byKey.has(k)) byKey.set(k, []);
      const g = o ? geOf(o) : null;
      byKey.get(k)!.push({
        sem, code, teacher, time, credits, pdfUrl: d?.pdfUrl ?? '', text: !!d && !d.pdfUrl && !!d.text,
        ...(o?.xclass ? { xclass: true as const } : {}), ...(o?.aia ? { aia: true as const } : {}), ...(o?.remote ? { remote: o.remote } : {}), ...(o?.remoteEn ? { remoteEn: o.remoteEn } : {}),
        ...(g?.zh ? { ge: g.zh } : {}), ...(g?.en ? { geEn: g.en } : {}), ...(o?.prereq ? { prereq: o.prereq } : {}),
      });
    }
  }
  // 課綱總表沒有學制、可能沒有學分：同一門課的學制與學分很少變動，以其他學期的資料補上
  for (const c of summaries.values()) {
    for (const i of [3, 5] as const) {
      const known = c.o.find(x => x[i])?.[i];
      if (known) for (const x of c.o) if (!x[i]) x[i] = known;
    }
  }
  // 各學期明細的學分也一併補上（與上面彙整的規則一致，否則明細會出現空白學分）
  for (const byKey of history.values()) {
    for (const [k, list] of byKey) {
      const known = summaries.get(k)?.o.find(x => x[3])?.[3];
      if (known) for (const x of list) if (!x.credits) x.credits = known;
    }
  }
  const courses = [...summaries.values()].sort((a, b) => a.k.localeCompare(b.k));
  return {
    courses: {
      latest, recentFrom, keepFrom, semesters: kept,
      syllabusSems: kept.filter(id => docSems.get(id)?.size),
      offeringSems: kept.filter(id => offSems.has(id)),
      depts: data.depts,
      ...names,
      courses,
    },
    history: [...history].sort((a, b) => a[0].localeCompare(b[0])).map(([dept, byKey]) => ({
      dept,
      courses: Object.fromEntries([...byKey].sort((a, b) => a[0].localeCompare(b[0])).map(([k, list]) => [k, list.sort((x, y) => y.sem.localeCompare(x.sem) || x.code.localeCompare(y.code))])),
    })),
  };
}

/** 系所歷年資料檔的檔名（系所代碼只有英數字，保險起見仍編碼） */
export const historyFileName = (dept: string) => `history/${encodeURIComponent(dept || '_')}.json`;

/** 開過的學期（新到舊、不重複） */
export const semsOf = (c: CourseSummary) => [...new Set(c.o.map(t => t[0]))].sort((a, b) => b.localeCompare(a));

/** 一門課的開課概況：最近開課學期、開過幾個學期、近 3 年是否開過 */
export type CourseStatus = { latest: string; times: number; recent: boolean };

export function statusOf(c: CourseSummary | undefined, f: Pick<CoursesFile, 'recentFrom'>): CourseStatus | null {
  const sems = c ? semsOf(c) : [];
  if (sems.length === 0) return null;
  return { latest: sems[0], times: sems.length, recent: academicYear(sems[0]) >= f.recentFrom };
}

// ---- 篩選（對每一次開課判斷；一門課只要有一次開課符合就列出） ----

export const TERMS = ['1', '2', '3'] as const;
export type Term = typeof TERMS[number];

export type Filter = {
  /** 學年度範圍（含） */
  years?: [number, number];
  /** 學期：1 上學期、2 下學期、3 暑期 */
  terms?: Term[];
  college?: string;
  dept?: string;
  /** U 大學部、G 研究所 */
  level?: string;
  teacher?: string;
  credits?: string;
  /** 授課語言：中、英 */
  lang?: string;
  /** 只列出上課時間「全部」落在這些星期的課 */
  days?: Day[];
  /** 只列出上課時間「全部」落在這些時段的課 */
  parts?: Part[];
};

export const isActive = (f: Filter) =>
  !!(f.years || f.terms?.length || f.college || f.dept || f.level || f.teacher?.trim() || f.credits || f.lang || f.days?.length || f.parts?.length);

export function matchOffering(k: string, t: OfferTuple, f: Filter, depts: Record<string, DeptInfo> = {}, names: TeacherNames = {}): boolean {
  const [sem, , teacher, credits, lang, level, time] = t;
  if (f.years) { const y = academicYear(sem); if (y < f.years[0] || y > f.years[1]) return false; }
  if (f.terms?.length && !f.terms.includes(sem.slice(3, 4) as Term)) return false;
  const dept = deptOfKey(k);
  if (f.dept && dept !== f.dept) return false;
  if (f.college && depts[dept]?.college !== f.college) return false;
  if (f.level && level !== f.level) return false;
  if (f.teacher?.trim() && !compactText(teacherText(teacher, names, codeOf(k, t))).includes(compactText(f.teacher))) return false;
  if (f.credits && credits !== f.credits) return false;
  if (f.lang && lang !== f.lang) return false;
  if (f.days?.length || f.parts?.length) {
    const slots = parseTime(time);
    if (slots.length === 0) return false; // 沒有上課時間（歷年資料、論文、實習）無法判斷是否符合
    if (f.days?.length && !slots.every(s => f.days!.includes(s.day))) return false;
    if (f.parts?.length && !slots.every(s => f.parts!.includes(s.part))) return false;
  }
  return true;
}
