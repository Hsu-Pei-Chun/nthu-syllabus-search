// 介面文字（繁體中文為預設，另有英文）。課綱全文、簡述、TAG 等資料只有中文版本，不翻譯；
// 課名在英文模式改用資料裡的英文課名（沒有時退回中文課名）。

import { semesterLabelEn } from './semester.ts';

export type Lang = 'zh' | 'en';
export const LANGS: Lang[] = ['zh', 'en'];
export const STORAGE_KEY = 'nthu-syllabus-search:lang';

const zh = {
  htmlLang: 'zh-Hant',
  switchTo: 'English', // 切換按鈕上顯示「要切換到的語言」
  switchLabel: 'Switch to English',
  semester: '學期',
  keyword: '關鍵字',
  placeholder: '例：人工智慧、永續、機器學習',
  search: '搜尋',
  hint: '搜尋課綱（PDF、文字檔）與課程簡述、TAG。多個關鍵字用逗號或頓號分隔，符合任一個就會列出；不分大小寫、會忽略斷行與空白。英文縮寫（如 AI）只比對完整單字。',
  semesterOption: (label: string, n: number) => `${label}（${n} 門）`,
  loadingList: '載入學期清單中…',
  listFailed: (err: string) => `學期清單載入失敗（${err}），請稍後再試。`,
  noData: '目前還沒有課綱資料。',
  loadingSemester: (label: string) => `載入${label}課綱資料中…`,
  semesterFailed: (err: string) => `課綱資料載入失敗（${err}），請稍後再試。`,
  idle: (label: string, n: number, updated: string) => `${label}：共 ${n} 份課綱（資料更新：${updated}）。輸入關鍵字開始搜尋。`,
  found: (label: string, n: number) => `${label}：共 ${n} 門課程符合`,
  none: (label: string) => `${label}：沒有課綱包含這些關鍵字。`,
  more: (n: number) => `顯示更多（還有 ${n} 門）`,
  openPdf: '開啟 PDF',
  textSyllabus: '文字檔課綱',
  noSyllabus: '尚無課綱',
  hitCount: (k: string, n: number) => `${k} · ${n} 處`,
  moreSnippets: (n: number) => `再顯示 ${n} 段`,
  fullText: '查看完整課綱',
  desc: '簡述',
  expandDesc: '展開簡述',
  collapseDesc: '收合簡述',
  dataNote: '',
  // 進階篩選
  advanced: '進階篩選',
  advancedOn: (n: number) => `進階篩選（已套用 ${n} 項）`,
  dept: '系所',
  anyDept: '全部系所',
  teacher: '教師',
  teacherPlaceholder: '教師姓名',
  credits: '學分',
  anyCredits: '不限',
  creditsOption: (c: string) => `${c} 學分`,
  creditsMissing: '目前的資料還沒有學分欄位，重新匯入後即可依學分篩選。',
  lang: '授課語言',
  anyLang: '不限',
  langOption: (l: string) => ({ 中: '中文授課', 英: '英文授課' } as Record<string, string>)[l] ?? l,
  days: '星期',
  dayNames: { M: '一', T: '二', W: '三', R: '四', F: '五', S: '六', U: '日' } as Record<string, string>,
  parts: '時段',
  partNames: { morning: '上午', noon: '中午', afternoon: '下午', evening: '晚上' } as Record<string, string>,
  timeHint: '勾選星期或時段時，只列出上課時間「全部」落在所選範圍內的課（沒有固定上課時間的課不列出）。',
  years: '學年度範圍',
  yearFrom: '起',
  yearTo: '迄',
  yearNone: '—',
  yearOption: (y: number) => `${y} 學年度`,
  yearsHint: '預設只搜尋上方選的學期。設定學年度範圍後（只填「起」表示到最新學年度）會搜尋範圍內所有學期，同一門課合併成一列；範圍越大，需要下載的資料越多（每學期約 4MB）。',
  clearFilters: '清除篩選',
  rangeLabel: (from: number, to: number, n: number) => (from === to ? `${from} 學年度（${n} 個學期）` : `${from}–${to} 學年度（${n} 個學期）`),
  loadingRange: (done: number, total: number) => `載入課綱資料中（${done}／${total} 個學期）…`,
  idleRange: (label: string) => `${label}：輸入關鍵字，或在進階篩選選擇條件。`,
  noneFilter: (label: string) => `${label}：沒有符合條件的課程。`,
  // 開課紀錄
  recent: '近 3 年曾開設',
  notRecent: '非近期開設',
  recentTitle: (from: number) => `${from} 學年度以來曾開設`,
  notRecentTitle: (from: number) => `${from} 學年度以來沒有開課紀錄`,
  lastOffered: (sem: string) => `最近開課：${sem}`,
  timesOffered: (from: number, to: number, n: number) => (from === to ? `${from} 學年度開過 ${n} 個學期` : `${from}–${to} 學年度開過 ${n} 個學期`),
  matchedSems: (n: number) => `範圍內 ${n} 個學期符合`,
  sections: (n: number) => `共 ${n} 班`,
  creditsShort: (c: string) => `${c} 學分`,
  history: '歷年開課紀錄',
  historyLoading: '載入中…',
  historyFailed: '開課紀錄載入失敗，請稍後再試。',
  historyCols: ['學期', '科號', '教師', '時間', '學分', '課綱'],
  historyNote: '開課紀錄依校方公告的課綱整理，僅供參考；過去開過不代表未來一定會開設。',
  semShort: (id: string) => `${Number(id.slice(0, 3))}-${id.slice(3, 4) === '3' ? '暑' : id.slice(3, 4)}`,
};

export type Messages = typeof zh;

const en: Messages = {
  htmlLang: 'en',
  switchTo: '中文',
  switchLabel: '切換為中文',
  semester: 'Semester',
  keyword: 'Keywords',
  placeholder: 'e.g. 人工智慧, sustainability, machine learning',
  search: 'Search',
  hint: 'Searches syllabi (PDF and text) plus course descriptions and tags. Separate keywords with commas; courses matching any keyword are listed. Case, line breaks and spaces are ignored. Abbreviations such as AI match whole words only.',
  semesterOption: (label, n) => `${label} (${n} ${n === 1 ? 'course' : 'courses'})`,
  loadingList: 'Loading semesters…',
  listFailed: err => `Could not load the semester list (${err}). Please try again later.`,
  noData: 'No syllabus data yet.',
  loadingSemester: label => `Loading ${label} syllabi…`,
  semesterFailed: err => `Could not load syllabus data (${err}). Please try again later.`,
  idle: (label, n, updated) => `${label}: ${n} syllabi (updated ${updated}). Enter keywords to search.`,
  found: (label, n) => `${label}: ${n} ${n === 1 ? 'course matches' : 'courses match'}`,
  none: label => `${label}: no syllabus contains these keywords.`,
  more: n => `Show more (${n} left)`,
  openPdf: 'Open PDF',
  textSyllabus: 'Text syllabus',
  noSyllabus: 'No syllabus yet',
  hitCount: (k, n) => `${k} · ${n} ${n === 1 ? 'match' : 'matches'}`,
  moreSnippets: n => `Show ${n} more`,
  fullText: 'View full syllabus',
  desc: 'Description',
  expandDesc: 'Show full description',
  collapseDesc: 'Show less',
  dataNote: 'Most syllabi, descriptions and tags are provided by instructors in Chinese only, so search with Chinese keywords for the best results.',
  advanced: 'Advanced filters',
  advancedOn: n => `Advanced filters (${n} applied)`,
  dept: 'Department',
  anyDept: 'All departments',
  teacher: 'Instructor',
  teacherPlaceholder: 'Instructor name',
  credits: 'Credits',
  anyCredits: 'Any',
  creditsOption: c => `${c} ${c === '1' ? 'credit' : 'credits'}`,
  creditsMissing: 'Credits are not in the data yet; they will be available after the next re-import.',
  lang: 'Language',
  anyLang: 'Any',
  langOption: l => ({ 中: 'Taught in Chinese', 英: 'Taught in English' } as Record<string, string>)[l] ?? l,
  days: 'Days',
  dayNames: { M: 'Mon', T: 'Tue', W: 'Wed', R: 'Thu', F: 'Fri', S: 'Sat', U: 'Sun' },
  parts: 'Time of day',
  partNames: { morning: 'Morning', noon: 'Noon', afternoon: 'Afternoon', evening: 'Evening' },
  timeHint: 'When days or times are selected, only courses that meet entirely within them are listed (courses without a fixed schedule are left out).',
  years: 'Academic years',
  yearFrom: 'From',
  yearTo: 'To',
  yearNone: '—',
  yearOption: y => `${y + 1911}–${String(y + 1912).slice(2)}`,
  yearsHint: 'By default only the semester chosen above is searched. With a year range (leave “To” empty to include up to the latest year), every semester in it is searched and each course is shown once; larger ranges download more data (about 4 MB per semester).',
  clearFilters: 'Clear filters',
  rangeLabel: (from, to, n) => `${from === to ? `${from + 1911}–${String(from + 1912).slice(2)}` : `${from + 1911}–${to + 1912}`} (${n} ${n === 1 ? 'semester' : 'semesters'})`,
  loadingRange: (done, total) => `Loading syllabi (${done} of ${total} semesters)…`,
  idleRange: label => `${label}: enter keywords or choose advanced filters.`,
  noneFilter: label => `${label}: no courses match these filters.`,
  recent: 'Offered in last 3 years',
  notRecent: 'Not offered recently',
  recentTitle: from => `Offered since ${from + 1911}`,
  notRecentTitle: from => `No record of being offered since ${from + 1911}`,
  lastOffered: sem => `Last offered: ${sem}`,
  timesOffered: (from, to, n) => `Offered in ${n} ${n === 1 ? 'semester' : 'semesters'} (${from + 1911}–${to + 1912})`,
  matchedSems: n => `${n} ${n === 1 ? 'semester matches' : 'semesters match'} in range`,
  sections: n => `${n} sections`,
  creditsShort: c => `${c} ${c === '1' ? 'credit' : 'credits'}`,
  history: 'Past offerings',
  historyLoading: 'Loading…',
  historyFailed: 'Could not load past offerings. Please try again later.',
  historyCols: ['Semester', 'Course no.', 'Instructor', 'Time', 'Credits', 'Syllabus'],
  historyNote: 'Compiled from published syllabi, for reference only. Past offerings do not guarantee future ones.',
  semShort: id => semesterLabelEn(id),
};

export const MESSAGES: Record<Lang, Messages> = { zh, en };

export function isLang(v: unknown): v is Lang {
  return v === 'zh' || v === 'en';
}

/** 讀取記住的語言。localStorage 可能被封鎖（無痕模式、CMS 的 iframe 沙箱），失敗時當作沒有記錄。 */
export function loadLang(): Lang | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isLang(v) ? v : null;
  } catch { return null; }
}

export function saveLang(lang: Lang) {
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* 無法儲存時只影響下次開啟的預設語言 */ }
}
