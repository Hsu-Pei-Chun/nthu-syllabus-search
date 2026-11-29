// 跨學期的課程彙整與篩選（純函式，不連網，方便測試）。
//
// 科號格式：學期 5 碼＋系所 4 碼（不足補空格）＋課程編號 4 碼＋班別 2 碼，例如「11510AES 450100」。
// 「同一門課」以「系所＋課程編號＋課名」認定：同課號的不同班合併成一列，
// 課號相同但課名不同（例如每學期主題不同的專題課）則分開。
import { compactText, type Doc } from './search.ts';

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
// 清大的上課時間代碼：星期（M T W R F S U）＋節次（1–4 上午、n 中午、5–9 下午、a–c 晚上），例如 W2W3W4。

export const DAYS = ['M', 'T', 'W', 'R', 'F', 'S', 'U'] as const;
export type Day = typeof DAYS[number];
export const PARTS = ['morning', 'noon', 'afternoon', 'evening'] as const;
export type Part = typeof PARTS[number];

const PART_OF: Record<string, Part> = {
  1: 'morning', 2: 'morning', 3: 'morning', 4: 'morning', n: 'noon',
  5: 'afternoon', 6: 'afternoon', 7: 'afternoon', 8: 'afternoon', 9: 'afternoon',
  a: 'evening', b: 'evening', c: 'evening',
};

export type Slot = { day: Day; period: string; part: Part };

export function parseTime(time: string): Slot[] {
  const out: Slot[] = [];
  for (const m of time.matchAll(/([MTWRFSU])([1-9nabc])/gi)) {
    const day = m[1].toUpperCase() as Day;
    const period = m[2].toLowerCase();
    out.push({ day, period, part: PART_OF[period] });
  }
  return out;
}

// ---- 篩選 ----

export type Filter = {
  dept?: string;
  teacher?: string;
  /** 只列出上課時間「全部」落在這些星期的課 */
  days?: Day[];
  /** 只列出上課時間「全部」落在這些時段的課 */
  parts?: Part[];
  credits?: string;
  /** 授課語言：簡述 Excel 的「中」「英」 */
  lang?: string;
};

export const isActive = (f: Filter) =>
  !!(f.dept || f.teacher?.trim() || f.days?.length || f.parts?.length || f.credits || f.lang);

export function matches(doc: Doc, f: Filter): boolean {
  if (f.dept && deptOf(doc.code) !== f.dept) return false;
  if (f.teacher?.trim() && !compactText(doc.teacher).includes(compactText(f.teacher))) return false;
  if (f.credits && (doc.credits ?? '') !== f.credits) return false;
  if (f.lang && (doc.lang ?? '') !== f.lang) return false;
  if (f.days?.length || f.parts?.length) {
    const slots = parseTime(doc.time);
    if (slots.length === 0) return false; // 沒有上課時間（例如論文、實習）無法判斷是否符合
    if (f.days?.length && !slots.every(s => f.days!.includes(s.day))) return false;
    if (f.parts?.length && !slots.every(s => f.parts!.includes(s.part))) return false;
  }
  return true;
}

// ---- 彙整資料檔（匯入時產生，小工具載入） ----

/**
 * data/courses.json：每門課一列，只記哪些學期開過（新到舊），小工具用來標示「近 3 年曾開設」等。
 * k 是 courseKey（課號｜課名），系所與課名都可以從 k 取出，不另外存。
 */
export type CourseSummary = { k: string; nameEn: string; sems: string[] };
export const deptOfKey = (k: string) => k.slice(0, 4).trim();
export type CoursesFile = {
  /** 最新學期 */
  latest: string;
  /** 「近 3 年」從哪個學年度起算（含） */
  recentFrom: number;
  /** 保留的最早學年度（含） */
  keepFrom: number;
  /** 範圍內的學期（新到舊） */
  semesters: string[];
  courses: CourseSummary[];
};

/** data/history/<系所>.json：每次開課的明細，展開某門課時才載入 */
export type Offering = { sem: string; code: string; teacher: string; time: string; credits: string; pdfUrl: string; text: boolean };
export type HistoryFile = { dept: string; courses: Record<string, Offering[]> };

export type SemesterDocs = { id: string; docs: Doc[] };

export function buildCatalog(semesters: SemesterDocs[]): { courses: CoursesFile; history: HistoryFile[] } {
  const sorted = [...semesters].sort((a, b) => b.id.localeCompare(a.id));
  const latest = sorted[0]?.id ?? '';
  const latestYear = latest ? academicYear(latest) : 0;
  const keepFrom = latestYear - KEEP_YEARS + 1;
  const recentFrom = latestYear - RECENT_YEARS + 1;
  const kept = sorted.filter(s => academicYear(s.id) >= keepFrom);

  const summaries = new Map<string, CourseSummary>();
  const history = new Map<string, Map<string, Offering[]>>();
  for (const sem of kept) {
    for (const d of sem.docs) {
      const k = courseKey(d.code, d.name);
      const dept = deptOf(d.code);
      let s = summaries.get(k);
      // 學期由新到舊處理：英文課名以最近一次為準
      if (!s) { s = { k, nameEn: d.nameEn, sems: [] }; summaries.set(k, s); }
      if (!s.nameEn && d.nameEn) s.nameEn = d.nameEn;
      if (s.sems[s.sems.length - 1] !== sem.id) s.sems.push(sem.id);
      if (!history.has(dept)) history.set(dept, new Map());
      const byKey = history.get(dept)!;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k)!.push({ sem: sem.id, code: d.code, teacher: d.teacher, time: d.time, credits: d.credits ?? '', pdfUrl: d.pdfUrl, text: !d.pdfUrl && !!d.text });
    }
  }
  const courses = [...summaries.values()].sort((a, b) => a.k.localeCompare(b.k));
  return {
    courses: { latest, recentFrom, keepFrom, semesters: kept.map(s => s.id), courses },
    history: [...history].sort((a, b) => a[0].localeCompare(b[0])).map(([dept, byKey]) => ({
      dept,
      courses: Object.fromEntries([...byKey].sort((a, b) => a[0].localeCompare(b[0])).map(([k, list]) => [k, list.sort((x, y) => y.sem.localeCompare(x.sem) || x.code.localeCompare(y.code))])),
    })),
  };
}

/** 系所歷年資料檔的檔名（系所代碼只有英數字，保險起見仍編碼） */
export const historyFileName = (dept: string) => `history/${encodeURIComponent(dept || '_')}.json`;

/** 一門課的開課概況：最近開課學期、範圍內開過幾個學期、近 3 年是否開過 */
export type CourseStatus = { latest: string; times: number; recent: boolean };

export function statusOf(c: CourseSummary | undefined, f: Pick<CoursesFile, 'recentFrom'>): CourseStatus | null {
  if (!c || c.sems.length === 0) return null;
  return { latest: c.sems[0], times: c.sems.length, recent: academicYear(c.sems[0]) >= f.recentFrom };
}

/** 把多個學期的搜尋結果依「同一門課」合併；每門課以命中最多（同分取最新學期）的一筆為代表 */
export type Row<R> = { key: string; best: R & { sem: string }; items: (R & { sem: string })[]; sems: string[] };

export function groupByCourse<R extends { code: string; name: string; total: number }>(perSemester: { sem: string; results: R[] }[]): Row<R>[] {
  const rows = new Map<string, Row<R>>();
  for (const { sem, results } of perSemester) {
    for (const r of results) {
      const key = courseKey(r.code, r.name);
      const item = { ...r, sem };
      const row = rows.get(key);
      if (!row) { rows.set(key, { key, best: item, items: [item], sems: [sem] }); continue; }
      row.items.push(item);
      if (!row.sems.includes(sem)) row.sems.push(sem);
      const b = row.best;
      if (item.total > b.total || (item.total === b.total && (sem > b.sem || (sem === b.sem && item.code < b.code)))) row.best = item;
    }
  }
  for (const row of rows.values()) row.sems.sort((a, b) => b.localeCompare(a));
  return [...rows.values()].sort((a, b) => b.best.total - a.best.total || b.sems[0].localeCompare(a.sems[0]) || a.key.localeCompare(b.key));
}
