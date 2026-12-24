// 搜尋頁的匿名統計：送出「搜了什麼、有沒有找到、點開哪門課」，由 worker/analytics 加總成每日次數。
// 不送任何識別碼，也不帶 cookie；送不出去時直接略過，不影響搜尋。
import { cleanKeyword } from './keyword.ts';
import { nameOfKey, type CoursesFile } from './catalog.ts';
import { splitZh } from './teachers.ts';

// 網址由 scripts/site-config.mjs 設定，建置時代入；空字串表示不記錄（也不顯示說明與熱門搜尋）
declare const __ANALYTICS_URL__: string;
export const ANALYTICS_URL = typeof __ANALYTICS_URL__ === 'string' ? __ANALYTICS_URL__ : '';

export type SearchEvent = {
  keywords: string[];
  /** 從熱門搜尋點進來的 */
  popular: boolean;
  /** 找不到任何課 */
  empty: boolean;
  /** 除了開課期間，還設了其他篩選條件 */
  filtered: boolean;
  /** 使用的條件，例如 scope:now、dept:CS */
  conditions: string[];
};

export function createAnalytics(url: string, isTeacher: (word: string) => boolean) {
  const api = url.replace(/\/+$/, '');
  const opened = new Set<string>();
  let last = '';
  const send = (event: object) => {
    fetch(`${api}/e`, { method: 'POST', body: JSON.stringify(event), keepalive: true, credentials: 'omit' }).catch(() => {});
  };
  return {
    search(e: SearchEvent) {
      const q = e.keywords.map(cleanKeyword).filter(Boolean).map(k => ({ k, teacher: isTeacher(k) }));
      const event = { t: 'search', q, popular: e.popular, empty: e.empty, filtered: e.filtered, f: e.conditions };
      // 同樣的搜尋連按好幾次只算一次
      const same = JSON.stringify([e.keywords, e.conditions]);
      if (same === last) return;
      last = same;
      send(event);
    },
    /** 展開明細或開啟課綱；同一次造訪每門課只算一次 */
    open(courseKey: string) {
      if (opened.has(courseKey)) return;
      opened.add(courseKey);
      send({ t: 'open', k: courseKey });
    },
    popular: (): Promise<string[]> => fetch(`${api}/popular`, { credentials: 'omit' })
      .then(r => (r.ok ? r.json() as Promise<{ words?: unknown }> : { words: [] }))
      .then(b => (Array.isArray(b.words) ? b.words.filter((w): w is string => typeof w === 'string') : []))
      .catch(() => []),
  };
}

const letters = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * 判斷關鍵字是不是教師姓名（不公開在熱門搜尋）。
 * 完整姓名一律算；只打一部分（名字、英文姓氏）時，課名裡也有的詞不算，例如「文化」。
 */
export function teacherMatcher(catalog: Pick<CoursesFile, 'courses' | 'teacherEn'>): (word: string) => boolean {
  let index: { full: Set<string>; zh: string[]; tokens: Set<string>; courses: string; words: Set<string> } | null = null;
  const build = () => {
    const zh = new Set(catalog.courses.flatMap(c => c.o.flatMap(o => splitZh(o[2]).map(letters))).filter(Boolean));
    zh.delete('聘任中');
    const full = new Set(zh);
    const tokens = new Set<string>();
    for (const name of Object.values(catalog.teacherEn ?? {})) {
      const parts = name.split(',').map(letters).filter(Boolean);
      full.add(parts.join('')).add([...parts].reverse().join(''));
      for (const p of name.split(/[\s,.-]+/).map(letters).concat(parts)) if (p.length > 1) tokens.add(p);
    }
    const names = catalog.courses.map(c => `${nameOfKey(c.k)} ${c.nameEn}`);
    return { full, zh: [...zh], tokens, courses: names.map(letters).join('\n'), words: new Set(names.flatMap(n => n.toLowerCase().match(/[a-z]+/g) ?? [])) };
  };
  return word => {
    index ??= build();
    if (/(老師|教授|教師)$/.test(word.trim()) && letters(word).length <= 6 && !index.courses.includes(letters(word))) return true;
    const w = letters(word);
    if (w.length < 2) return false;
    if (index.full.has(w)) return true;
    if (/^[a-z]+$/.test(w)) return index.tokens.has(w) && !index.words.has(w);
    return !index.courses.includes(w) && index.zh.some(n => n.includes(w));
  };
}
