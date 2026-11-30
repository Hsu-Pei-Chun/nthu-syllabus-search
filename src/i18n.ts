// 介面文字（繁體中文為預設，另有英文）。課綱全文、簡述、TAG 等資料只有中文版本，不翻譯；
// 課名在英文模式改用資料裡的英文課名（沒有時退回中文課名）。

import { semesterLabelEn } from './semester.ts';

export type Lang = 'zh' | 'en';
export const LANGS: Lang[] = ['zh', 'en'];
export const STORAGE_KEY = 'nthu-syllabus-search:lang';

const yearSpan = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`);
const yearSpanEn = (from: number, to: number) => (from === to ? `${from + 1911}–${String(from + 1912).slice(2)}` : `${from + 1911}–${to + 1912}`);
/** 110上、110下、110暑 */
const semShortZh = (id: string) => `${Number(id.slice(0, 3))}${({ 1: '上', 2: '下', 3: '暑' } as Record<string, string>)[id[3]] ?? `-${id[3]}`}`;

const zh = {
  htmlLang: 'zh-Hant',
  switchTo: 'English', // 切換按鈕上顯示「要切換到的語言」
  switchLabel: 'Switch to English',
  semester: '課綱全文',
  keyword: '關鍵字',
  placeholder: '例：人工智慧、永續、機器學習、教師姓名',
  search: '搜尋',
  hint: '搜尋歷年開課的課名、課號、教師，以及課綱（PDF、文字檔）、簡述與 TAG 的內容。多個關鍵字用逗號或頓號分隔，符合任一個就會列出；不分大小寫、會忽略斷行與空白。英文縮寫（如 AI）只比對完整單字。',
  semesterOption: (label: string, n: number) => `${label}（${n} 門）`,
  allSyllabi: '所有有課綱的學期',
  noSyllabi: '不搜尋課綱內容',
  coverage: (from: number, to: number, syl: string) => `歷年開課資料：${yearSpan(from, to)} 學年度（課務組提供）。課綱全文：${syl}。`,
  coverageSyllabiOnly: (syl: string) => `課綱全文：${syl}。`,
  loadingList: '載入課程資料中…',
  listFailed: (err: string) => `課程資料載入失敗（${err}），請稍後再試。`,
  noData: '目前還沒有課程資料。',
  loadingSemester: (label: string) => `載入${label}課綱資料中…`,
  loadingRange: (done: number, total: number) => `載入課綱資料中（${done}／${total} 個學期）…`,
  semesterFailed: (err: string) => `課綱資料載入失敗（${err}），請稍後再試。`,
  idle: (label: string, n: number) => `${label}：共 ${n} 門課程。輸入關鍵字，或在進階篩選選擇條件。`,
  found: (label: string, n: number) => `${label}：共 ${n} 門課程符合`,
  none: (label: string) => `${label}：沒有課程符合這些關鍵字。`,
  noneFilter: (label: string) => `${label}：沒有符合條件的課程。`,
  scope: (from: number, to: number) => `${yearSpan(from, to)} 學年度`,
  more: (n: number) => `顯示更多（還有 ${n} 門）`,
  openPdf: '開啟 PDF',
  textSyllabus: '文字檔課綱',
  noSyllabus: '尚無課綱',
  syllabusOf: (sem: string) => `${sem}課綱`,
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
  college: '學院',
  anyCollege: '全部學院',
  dept: '系所',
  anyDept: '全部系所',
  level: '學制',
  anyLevel: '不限',
  levelNames: { U: '大學部', G: '研究所' } as Record<string, string>,
  teacher: '教師',
  teacherPlaceholder: '教師姓名',
  credits: '學分',
  anyCredits: '不限',
  creditsOption: (c: string) => `${c} 學分`,
  lang: '授課語言',
  anyLang: '不限',
  langOption: (l: string) => ({ 中: '中文授課', 英: '英文授課' } as Record<string, string>)[l] ?? l,
  terms: '學期',
  termNames: { 1: '上學期', 2: '下學期', 3: '暑期' } as Record<string, string>,
  days: '星期',
  dayNames: { M: '一', T: '二', W: '三', R: '四', F: '五', S: '六', U: '日' } as Record<string, string>,
  parts: '時段',
  partNames: { morning: '上午', noon: '中午', afternoon: '下午', evening: '晚上' } as Record<string, string>,
  timeHint: '勾選星期或時段時，只列出上課時間「全部」落在所選範圍內的課。只有已公告課綱的學期有上課時間，歷年開課資料沒有。',
  years: '學年度',
  yearFrom: '起',
  yearTo: '迄',
  yearNone: '—',
  yearOption: (y: number) => `${y} 學年度`,
  clearFilters: '清除篩選',
  // 開課紀錄
  recent: '近 3 年曾開設',
  notRecent: '非近期開設',
  recentTitle: (from: number) => `${from} 學年度以來曾開設`,
  notRecentTitle: (from: number) => `${from} 學年度以來沒有開課紀錄`,
  lastOffered: (sem: string) => `最近開課：${sem}`,
  offered: (n: number) => `開課紀錄（${n} 個學期）`,
  semShort: semShortZh,
  semList: (ids: string[]) => ids.map(semShortZh).join('、'),
  creditsShort: (c: string) => `${c} 學分`,
  history: '各學期明細',
  historyLoading: '載入中…',
  historyFailed: '開課紀錄載入失敗，請稍後再試。',
  historyCols: ['學期', '科號', '教師', '時間', '學分', '課綱'],
  historyNote: '開課紀錄依課務組資料與已公告的課綱整理，僅供參考；過去開過不代表未來一定會開設。',
};

export type Messages = typeof zh;

const en: Messages = {
  htmlLang: 'en',
  switchTo: '中文',
  switchLabel: '切換為中文',
  semester: 'Syllabus text',
  keyword: 'Keywords',
  placeholder: 'e.g. 人工智慧, sustainability, instructor name',
  search: 'Search',
  hint: 'Searches past course titles, course numbers and instructors, plus the text of syllabi (PDF and text), course descriptions and tags. Separate keywords with commas; courses matching any keyword are listed. Case, line breaks and spaces are ignored. Abbreviations such as AI match whole words only.',
  semesterOption: (label, n) => `${label} (${n} ${n === 1 ? 'course' : 'courses'})`,
  allSyllabi: 'All semesters with syllabi',
  noSyllabi: 'Do not search syllabi',
  coverage: (from, to, syl) => `Course history: academic years ${yearSpanEn(from, to)} (from the Curriculum Division). Syllabus text: ${syl}.`,
  coverageSyllabiOnly: syl => `Syllabus text: ${syl}.`,
  loadingList: 'Loading courses…',
  listFailed: err => `Could not load course data (${err}). Please try again later.`,
  noData: 'No course data yet.',
  loadingSemester: label => `Loading ${label} syllabi…`,
  loadingRange: (done, total) => `Loading syllabi (${done} of ${total} semesters)…`,
  semesterFailed: err => `Could not load syllabus data (${err}). Please try again later.`,
  idle: (label, n) => `${label}: ${n} ${n === 1 ? 'course' : 'courses'}. Enter keywords or choose advanced filters.`,
  found: (label, n) => `${label}: ${n} ${n === 1 ? 'course matches' : 'courses match'}`,
  none: label => `${label}: no course matches these keywords.`,
  noneFilter: label => `${label}: no courses match these filters.`,
  scope: (from, to) => yearSpanEn(from, to),
  more: n => `Show more (${n} left)`,
  openPdf: 'Open PDF',
  textSyllabus: 'Text syllabus',
  noSyllabus: 'No syllabus yet',
  syllabusOf: sem => `${sem} syllabus`,
  hitCount: (k, n) => `${k} · ${n} ${n === 1 ? 'match' : 'matches'}`,
  moreSnippets: n => `Show ${n} more`,
  fullText: 'View full syllabus',
  desc: 'Description',
  expandDesc: 'Show full description',
  collapseDesc: 'Show less',
  dataNote: 'Most syllabi, descriptions and tags are provided by instructors in Chinese only, so search with Chinese keywords for the best results.',
  advanced: 'Advanced filters',
  advancedOn: n => `Advanced filters (${n} applied)`,
  college: 'College',
  anyCollege: 'All colleges',
  dept: 'Department',
  anyDept: 'All departments',
  level: 'Level',
  anyLevel: 'Any',
  levelNames: { U: 'Undergraduate', G: 'Graduate' },
  teacher: 'Instructor',
  teacherPlaceholder: 'Instructor name (Chinese)',
  credits: 'Credits',
  anyCredits: 'Any',
  creditsOption: c => `${c} ${c === '1' ? 'credit' : 'credits'}`,
  lang: 'Language',
  anyLang: 'Any',
  langOption: l => ({ 中: 'Taught in Chinese', 英: 'Taught in English' } as Record<string, string>)[l] ?? l,
  terms: 'Term',
  termNames: { 1: 'Fall', 2: 'Spring', 3: 'Summer' },
  days: 'Days',
  dayNames: { M: 'Mon', T: 'Tue', W: 'Wed', R: 'Thu', F: 'Fri', S: 'Sat', U: 'Sun' },
  parts: 'Time of day',
  partNames: { morning: 'Morning', noon: 'Noon', afternoon: 'Afternoon', evening: 'Evening' },
  timeHint: 'When days or times are selected, only courses that meet entirely within them are listed. Class times are only known for semesters with published syllabi.',
  years: 'Academic years',
  yearFrom: 'From',
  yearTo: 'To',
  yearNone: '—',
  yearOption: y => `${y + 1911}–${String(y + 1912).slice(2)}`,
  clearFilters: 'Clear filters',
  recent: 'Offered in last 3 years',
  notRecent: 'Not offered recently',
  recentTitle: from => `Offered since ${from + 1911}`,
  notRecentTitle: from => `No record of being offered since ${from + 1911}`,
  lastOffered: sem => `Last offered: ${sem}`,
  offered: n => `Offered in ${n} ${n === 1 ? 'semester' : 'semesters'}`,
  semShort: id => semesterLabelEn(id),
  semList: ids => ids.map(semesterLabelEn).join(', '),
  creditsShort: c => `${c} ${c === '1' ? 'credit' : 'credits'}`,
  history: 'Details by semester',
  historyLoading: 'Loading…',
  historyFailed: 'Could not load past offerings. Please try again later.',
  historyCols: ['Semester', 'Course no.', 'Instructor', 'Time', 'Credits', 'Syllabus'],
  historyNote: 'Compiled from Curriculum Division records and published syllabi, for reference only. Past offerings do not guarantee future ones.',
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
