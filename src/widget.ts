// 嵌入學校 CMS 的課綱搜尋小工具。CMS 頁面上只需要：
//   <div id="nthu-syllabus-search"></div>
//   <script src="https://<帳號>.github.io/nthu-syllabus-search/widget.js" defer></script>
//
// 以 Shadow DOM 隔離樣式：CMS 的 CSS 不會弄亂這裡，這裡的 CSS 也不會影響 CMS。
// 課綱文字來自外部，一律以 textContent 放進畫面，不用 innerHTML。
// 介面可切換繁體中文（預設）與英文，選擇記在 localStorage；CMS 也可用 data-lang="en" 指定預設語言。
import { prepare, search, withBriefs, type BriefLike, type Doc, type Indexed, type Result, type Segment } from './search.ts';
import type { SemesterInfo } from './build-index.ts';
import { CSS } from './widget-style.ts';
import { semesterLabel, semesterLabelEn } from './semester.ts';
import { MESSAGES, isLang, loadLang, saveLang, type Lang, type Messages } from './i18n.ts';
import {
  DAYS, PARTS, academicYear, deptOf, deptOfKey, groupByCourse, historyFileName, isActive, matches, statusOf,
  type CourseSummary, type CoursesFile, type Day, type Filter, type HistoryFile, type Offering, type Part, type Row,
} from './catalog.ts';
import { DEPARTMENTS } from './departments.ts';

const PAGE = 50;

// defer 的一般 script 執行時 currentScript 仍可取得；資料檔與 widget.js 放在同一處
const scriptSrc = (document.currentScript as HTMLScriptElement | null)?.src || location.href;

type El = HTMLElement;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v; else el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== false) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}
const ICON_SEARCH = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" d="m21 21-5.2-5.2M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z"/></svg>';
const ICON_EXT = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"/></svg>';
function icon(svg: string) { const s = h('span', { class: 'icon' }); s.innerHTML = svg; return s; } // 固定的圖示字串，非外部資料

function snippet(segs: Segment[]) {
  return h('p', { class: 'snippet' }, ...segs.map(s => (s.hit ? h('mark', {}, s.text) : document.createTextNode(s.text))));
}

const DESC_FOLD = 110; // 簡述超過這個字數時先收合成三行，可展開

function brief(r: Result, t: Messages) {
  const parts: HTMLElement[] = [];
  if (r.tags) parts.push(h('p', { class: 'tags' }, h('span', { class: 'label' }, 'TAG'), r.tags));
  if (r.desc) {
    const p = h('p', { class: 'desc' }, h('span', { class: 'label' }, t.desc), r.desc);
    parts.push(p);
    if (r.desc.length > DESC_FOLD) {
      p.classList.add('folded');
      const toggle = h('button', { type: 'button', class: 'linkish', 'aria-expanded': 'false' }, t.expandDesc);
      toggle.addEventListener('click', () => {
        const open = p.classList.toggle('folded') === false;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.textContent = open ? t.collapseDesc : t.expandDesc;
      });
      parts.push(toggle);
    }
  }
  return parts.length ? h('div', { class: 'brief' }, ...parts) : null;
}

type CourseRow = Row<Result>;

/** 卡片需要的外部資訊：課程的開課概況、全文、歷年紀錄載入器 */
type CardCtx = {
  t: Messages; lang: Lang;
  fullText?: string;
  summary?: CourseSummary;
  catalog: CoursesFile | null;
  /** 搜尋範圍是多個學期時，卡片標出代表的那一筆是哪個學期 */
  multi: boolean;
  semName: (id: string) => string;
  loadHistory: (dept: string) => Promise<HistoryFile>;
};

const codeText = (code: string) => code.replace(/\s+/g, ' ');

function badges(row: CourseRow, c: CardCtx) {
  const { t, catalog } = c;
  const out: HTMLElement[] = [];
  const st = catalog ? statusOf(c.summary, catalog) : null;
  if (st && catalog) {
    out.push(st.recent
      ? h('span', { class: 'badge recent', title: t.recentTitle(catalog.recentFrom) }, t.recent)
      : h('span', { class: 'badge old', title: t.notRecentTitle(catalog.recentFrom) }, t.notRecent));
    out.push(h('span', { class: 'badge plain' }, t.lastOffered(c.semName(st.latest))));
    const years = catalog.semesters.map(academicYear);
    out.push(h('span', { class: 'badge plain' }, t.timesOffered(Math.min(...years), Math.max(...years), st.times)));
  }
  if (c.multi && row.sems.length > 1) out.push(h('span', { class: 'badge plain' }, t.matchedSems(row.sems.length)));
  return out.length ? h('div', { class: 'badges' }, ...out) : null;
}

function historyBlock(row: CourseRow, c: CardCtx) {
  const { t } = c;
  const body = h('div', { class: 'history-body' });
  const box = h('details', { class: 'history' }, h('summary', {}, t.history), body);
  let loaded = false;
  box.addEventListener('toggle', () => {
    if (!box.open || loaded) return;
    loaded = true;
    body.replaceChildren(h('p', { class: 'hint' }, t.historyLoading));
    c.loadHistory(deptOfKey(row.key)).then(file => {
      const list: Offering[] = file.courses[row.key] ?? [];
      const head = h('tr', {}, ...t.historyCols.map(x => h('th', { scope: 'col' }, x)));
      const rows = list.map(o => h('tr', {},
        h('td', {}, c.semName(o.sem)),
        h('td', { class: 'mono pre' }, codeText(o.code.slice(5))),
        h('td', {}, o.teacher),
        h('td', { class: 'mono' }, o.time),
        h('td', {}, o.credits),
        h('td', {}, o.pdfUrl
          ? h('a', { href: o.pdfUrl, target: '_blank', rel: 'noopener noreferrer' }, 'PDF')
          : (o.text ? t.textSyllabus : '—'))));
      body.replaceChildren(
        h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, head), h('tbody', {}, ...rows))),
        h('p', { class: 'hint' }, t.historyNote));
    }).catch(() => { loaded = false; body.replaceChildren(h('p', { class: 'hint' }, t.historyFailed)); });
  });
  return box;
}

/** 一門課一張卡片：以命中最多的一筆為代表；同學期多個班時合併列出教師 */
function card(row: CourseRow, c: CardCtx) {
  const { t, lang } = c;
  const r = row.best;
  const sections = row.items.filter(i => i.sem === r.sem);
  const teachers = [...new Set(sections.flatMap(s => s.teacher.split(/[,，、]\s*/)).filter(Boolean))].join('、');
  // 英文模式以英文課名為主、中文課名為輔；沒有英文課名時只顯示中文
  const en = lang === 'en' && r.nameEn ? r.nameEn : '';
  const title = h('h3', en ? { lang: 'en' } : { lang: 'zh-Hant' }, en || r.name || r.code);
  const alt = en && r.name ? h('p', { class: 'alt-name', lang: 'zh-Hant' }, r.name) : null;
  const meta = h('p', { class: 'meta' },
    c.multi ? h('span', {}, c.semName(r.sem)) : null,
    h('span', { class: 'mono pre' }, r.code),
    teachers ? h('span', {}, teachers) : null,
    r.time ? h('span', { class: 'mono' }, r.time) : null,
    r.credits ? h('span', {}, t.creditsShort(r.credits)) : null,
    sections.length > 1 ? h('span', {}, t.sections(sections.length)) : null);
  const link = r.pdfUrl
    ? h('a', { class: 'pdf', href: r.pdfUrl, target: '_blank', rel: 'noopener noreferrer' }, t.openPdf, icon(ICON_EXT))
    : h('span', { class: 'kind' }, c.fullText ? t.textSyllabus : t.noSyllabus);
  const hits = r.hits.filter(x => x.count > 0).map(x => {
    const group = h('div', { class: 'hit' }, h('span', { class: 'chip' }, t.hitCount(x.keyword, x.count)));
    if (x.snippets[0]) group.append(snippet(x.snippets[0]));
    if (x.snippets.length > 1) {
      group.append(h('details', {}, h('summary', {}, t.moreSnippets(x.snippets.length - 1)), ...x.snippets.slice(1).map(snippet)));
    }
    return group;
  });
  return h('li', {}, h('article', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', { class: 'card-title' }, title, alt, meta), link),
    badges(row, c),
    brief(r, t),
    hits.length ? h('div', { class: 'hits' }, ...hits) : null,
    c.fullText ? h('details', { class: 'full' }, h('summary', {}, t.fullText), h('div', { class: 'fulltext' }, c.fullText)) : null,
    c.catalog ? historyBlock(row, c) : null));
}

export type MountOptions = { base?: string; lang?: Lang };

/**
 * 語言的優先順序：使用者按過切換鈕記下的選擇 > 呼叫端指定（data-lang 屬性或 options.lang）> 繁體中文。
 * 第二個參數也可直接傳 base 網址（舊用法）。
 */
export function mount(host: El, opts: string | MountOptions = {}) {
  const o: MountOptions = typeof opts === 'string' ? { base: opts } : opts;
  const base = o.base ?? new URL('.', scriptSrc).href;
  const attrLang = host.getAttribute('data-lang');
  let lang: Lang = loadLang() ?? o.lang ?? (isLang(attrLang) ? attrLang : 'zh');
  let t = MESSAGES[lang];

  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  root.replaceChildren();
  root.append(h('style', {}, CSS));

  const uid = Math.random().toString(36).slice(2, 8);
  const select = h('select', { id: `sem-${uid}`, class: 'input' });
  const input = h('input', { id: `q-${uid}`, class: 'input with-icon', type: 'search', autocomplete: 'off', enterkeyhint: 'search' });
  const buttonText = h('span', {});
  const button = h('button', { type: 'submit', class: 'btn' }, icon(ICON_SEARCH), buttonText);
  const status = h('p', { class: 'status', role: 'status' });
  const list = h('ul', { class: 'results' });
  const more = h('button', { type: 'button', class: 'btn secondary more', hidden: '' });
  const semLabel = h('label', { for: select.id });
  const kwLabel = h('label', { for: input.id });
  const hint = h('p', { class: 'hint' });
  const note = h('p', { class: 'hint note' });
  const langBtn = h('button', { type: 'button', class: 'lang-toggle' });

  // ---- 進階篩選 ----
  const field = (label: HTMLElement, control: HTMLElement, cls = '') => h('div', { class: `field ${cls}` }, label, control);
  const deptSel = h('select', { id: `dept-${uid}`, class: 'input', name: 'dept' });
  const teacherIn = h('input', { id: `teacher-${uid}`, class: 'input', type: 'search', autocomplete: 'off', name: 'teacher' });
  const creditSel = h('select', { id: `credit-${uid}`, class: 'input', name: 'credits' });
  const langSel = h('select', { id: `lang-${uid}`, class: 'input', name: 'lang' });
  const fromSel = h('select', { id: `from-${uid}`, class: 'input', name: 'from' });
  const toSel = h('select', { id: `to-${uid}`, class: 'input', name: 'to' });
  const deptLabel = h('label', { for: deptSel.id });
  const teacherLabel = h('label', { for: teacherIn.id });
  const creditLabel = h('label', { for: creditSel.id });
  const langLabel = h('label', { for: langSel.id });
  const fromLabel = h('label', { for: fromSel.id });
  const toLabel = h('label', { for: toSel.id });
  const creditNote = h('p', { class: 'hint', hidden: '' });
  const checks = <V extends string>(values: readonly V[], name: string) => values.map(v => {
    const box = h('input', { type: 'checkbox', name, value: v });
    const text = h('span', {});
    return { v, box, text, el: h('label', { class: 'check' }, box, text) };
  });
  const dayChecks = checks(DAYS, 'day');
  const partChecks = checks(PARTS, 'part');
  const daysLegend = h('legend', {});
  const partsLegend = h('legend', {});
  const yearsLegend = h('legend', {});
  const timeHint = h('p', { class: 'hint' });
  const yearsHint = h('p', { class: 'hint' });
  const clearBtn = h('button', { type: 'button', class: 'btn secondary small' });
  const advSummary = h('summary', {});
  const adv = h('details', { class: 'adv' }, advSummary,
    h('div', { class: 'adv-body' },
      h('div', { class: 'row' },
        field(deptLabel, deptSel, 'grow2'), field(teacherLabel, teacherIn, 'grow2'),
        field(creditLabel, creditSel, 'narrow'), field(langLabel, langSel, 'narrow')),
      creditNote,
      h('fieldset', { class: 'checks' }, daysLegend, h('div', { class: 'check-row' }, ...dayChecks.map(c => c.el))),
      h('fieldset', { class: 'checks' }, partsLegend, h('div', { class: 'check-row' }, ...partChecks.map(c => c.el))),
      timeHint,
      h('fieldset', { class: 'checks' }, yearsLegend, h('div', { class: 'row' }, field(fromLabel, fromSel, 'narrow'), field(toLabel, toSel, 'narrow'))),
      yearsHint,
      h('div', {}, clearBtn)));

  const form = h('form', { class: 'panel', role: 'search' },
    h('div', { class: 'row' },
      h('div', { class: 'field sem' }, semLabel, select),
      h('div', { class: 'field grow' }, kwLabel,
        h('div', { class: 'search-line' }, h('div', { class: 'input-wrap' }, icon(ICON_SEARCH), input), button))),
    hint, note, adv);
  const wrap = h('div', { class: 'wrap' }, h('div', { class: 'lang-bar' }, langBtn), form, status, list, more);
  root.append(wrap);

  let semesters: SemesterInfo[] = [];
  let catalog: CoursesFile | null = null;
  let summaries = new Map<string, CourseSummary>();
  const cache = new Map<string, Promise<Indexed[]>>();
  const historyCache = new Map<string, Promise<HistoryFile>>();
  let byCode = new Map<string, Doc>();
  let rows: CourseRow[] = [];
  let multi = false;
  let shown = 0;
  let run = 0;
  /** 載入過的學期裡出現過的學分值（沒有時隱藏學分篩選） */
  const creditValues = new Set<string>();
  const langValues = new Set<string>();
  // 狀態列的內容記成函式，切換語言時可以用新語言重畫
  let statusMsg: (t: Messages) => string = x => x.loadingList;
  const setStatus = (f: (t: Messages) => string) => { statusMsg = f; status.textContent = f(t); };

  const semNameById = (id: string) => (lang === 'en' ? semesterLabelEn(id) : (semesters.find(s => s.id === id)?.label ?? semesterLabel(id)));
  const semName = (s: SemesterInfo) => semNameById(s.id);
  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
  /** 只提供最近 10 個學年度（courses.json 的範圍）；沒有彙整檔時全部提供 */
  const usable = () => (catalog ? semesters.filter(s => academicYear(s.id) >= catalog!.keepFrom) : semesters);
  const years = () => [...new Set(usable().map(s => academicYear(s.id)))].sort((a, b) => b - a);

  function fillSelect(sel: HTMLSelectElement, options: [string, string][]) {
    const value = sel.value;
    sel.replaceChildren(...options.map(([v, label]) => h('option', { value: v }, label)));
    if (options.some(([v]) => v === value)) sel.value = value; else if (options.length) sel.selectedIndex = 0;
  }

  function renderOptions() {
    fillSelect(select, usable().map(s => [s.id, t.semesterOption(semName(s), s.count)]));
    const depts = [...new Set(catalog ? catalog.courses.map(c => deptOfKey(c.k)) : [...byCode.values()].map(d => deptOf(d.code)))].filter(Boolean).sort();
    fillSelect(deptSel, [['', t.anyDept], ...depts.map(d => [d, DEPARTMENTS[d] ? `${d} ${DEPARTMENTS[d][lang]}` : d] as [string, string])]);
    const credits = [...creditValues].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    fillSelect(creditSel, [['', t.anyCredits], ...credits.map(c => [c, t.creditsOption(c)] as [string, string])]);
    creditSel.disabled = credits.length === 0;
    creditNote.hidden = credits.length > 0 || cache.size === 0;
    fillSelect(langSel, [['', t.anyLang], ...[...langValues].sort().map(l => [l, t.langOption(l)] as [string, string])]);
    const ys: [string, string][] = [['', t.yearNone], ...years().map(y => [String(y), t.yearOption(y)] as [string, string])];
    fillSelect(fromSel, ys);
    fillSelect(toSel, ys);
  }

  function readFilter(): Filter {
    return {
      dept: deptSel.value || undefined,
      teacher: teacherIn.value.trim() || undefined,
      credits: creditSel.value || undefined,
      lang: langSel.value || undefined,
      days: dayChecks.filter(c => c.box.checked).map(c => c.v as Day),
      parts: partChecks.filter(c => c.box.checked).map(c => c.v as Part),
    };
  }

  /** 學年度範圍：只填「起」時到最新學年度；只填「迄」時只看那一年；起訖顛倒時對調 */
  function readRange(): [number, number] | null {
    const a = Number(fromSel.value) || 0, b = Number(toSel.value) || 0;
    if (!a && !b) return null;
    const from = a || b, to = b || (years()[0] ?? a);
    return from <= to ? [from, to] : [to, from];
  }

  function activeCount() {
    const f = readFilter();
    return [f.dept, f.teacher, f.credits, f.lang, f.days?.length, f.parts?.length, readRange()].filter(Boolean).length;
  }

  function renderAdvSummary() {
    const n = activeCount();
    advSummary.textContent = n ? t.advancedOn(n) : t.advanced;
    select.disabled = readRange() !== null; // 用學年度範圍時，上方的學期選單不作用
  }

  function renderChrome() {
    wrap.setAttribute('lang', t.htmlLang);
    langBtn.textContent = t.switchTo;
    langBtn.setAttribute('lang', lang === 'en' ? 'zh-Hant' : 'en');
    langBtn.setAttribute('aria-label', t.switchLabel);
    semLabel.textContent = t.semester;
    kwLabel.textContent = t.keyword;
    input.placeholder = t.placeholder;
    buttonText.textContent = t.search;
    hint.textContent = t.hint;
    note.textContent = t.dataNote;
    note.hidden = !t.dataNote;
    deptLabel.textContent = t.dept;
    teacherLabel.textContent = t.teacher;
    teacherIn.placeholder = t.teacherPlaceholder;
    creditLabel.textContent = t.credits;
    creditNote.textContent = t.creditsMissing;
    langLabel.textContent = t.lang;
    daysLegend.textContent = t.days;
    partsLegend.textContent = t.parts;
    for (const c of dayChecks) c.text.textContent = t.dayNames[c.v];
    for (const c of partChecks) c.text.textContent = t.partNames[c.v];
    timeHint.textContent = t.timeHint;
    yearsLegend.textContent = t.years;
    fromLabel.textContent = t.yearFrom;
    toLabel.textContent = t.yearTo;
    yearsHint.textContent = t.yearsHint;
    clearBtn.textContent = t.clearFilters;
    renderOptions();
    renderAdvSummary();
    status.textContent = statusMsg(t);
  }

  const getJson = <T,>(file: string): Promise<T> => fetch(new URL(`data/${file}`, base))
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<T>; });

  const loadSemester = (sem: SemesterInfo) => {
    const id = sem.id;
    if (!cache.has(id)) {
      // 只有簡述、還沒有課綱的學期不會有課綱檔
      const hasSyllabi = sem.pdf === undefined || sem.pdf + (sem.textDocs ?? 0) > 0;
      const p = Promise.all([
        hasSyllabi ? getJson<{ docs: Doc[] }>(`syllabi-${id}.json`).then(f => f.docs) : Promise.resolve([] as Doc[]),
        sem.briefs ? getJson<{ briefs: BriefLike[] }>(`briefs-${id}.json`).then(f => f.briefs) : Promise.resolve([] as BriefLike[]),
      ]).then(([docs, briefs]) => {
        const index = prepare(withBriefs(docs, briefs));
        let added = false;
        for (const { doc } of index) {
          if (doc.credits && !creditValues.has(doc.credits)) { creditValues.add(doc.credits); added = true; }
          if (doc.lang && !langValues.has(doc.lang)) { langValues.add(doc.lang); added = true; }
        }
        if (added) renderOptions();
        return index;
      });
      p.catch(() => cache.delete(id)); // 失敗時下次可重試
      cache.set(id, p);
    }
    return cache.get(id)!;
  };

  const loadHistory = (dept: string) => {
    if (!historyCache.has(dept)) {
      const p = getJson<HistoryFile>(historyFileName(dept));
      p.catch(() => historyCache.delete(dept));
      historyCache.set(dept, p);
    }
    return historyCache.get(dept)!;
  };

  const cardOf = (row: CourseRow) => card(row, {
    t, lang, catalog, multi, loadHistory,
    semName: semNameById,
    summary: summaries.get(row.key),
    fullText: row.best.pdfUrl ? undefined : byCode.get(row.best.code)?.text,
  });

  function updateMore() {
    const left = rows.length - shown;
    more.hidden = left <= 0;
    more.textContent = t.more(left);
  }

  function renderMore() {
    const next = rows.slice(shown, shown + PAGE);
    list.append(...next.map(cardOf));
    shown += next.length;
    updateMore();
  }

  async function doSearch() {
    const q = input.value;
    const mine = ++run;
    renderAdvSummary();
    const range = readRange();
    const scope = range
      ? usable().filter(s => academicYear(s.id) >= range[0] && academicYear(s.id) <= range[1])
      : usable().filter(s => s.id === select.value);
    const sem = scope[0];
    if (!sem) {
      if (range) { rows = []; shown = 0; list.replaceChildren(); more.hidden = true; setStatus(x => x.noneFilter(x.rangeLabel(range[0], range[1], 0))); }
      return;
    }
    const missing = scope.filter(s => !cache.has(s.id)).length;
    if (missing) {
      if (scope.length === 1) setStatus(x => x.loadingSemester(semName(sem)));
      else setStatus(x => x.loadingRange(scope.length - missing, scope.length));
    }
    let indexes: Indexed[][];
    try {
      let done = scope.length - missing;
      indexes = await Promise.all(scope.map(s => {
        const had = cache.has(s.id);
        return loadSemester(s).then(x => {
          if (!had && scope.length > 1 && mine === run) { done++; setStatus(y => y.loadingRange(done, scope.length)); }
          return x;
        });
      }));
    } catch (e) {
      if (mine === run) setStatus(x => x.semesterFailed(errText(e)));
      return;
    }
    if (mine !== run) return; // 使用者已經改了條件
    byCode = new Map(indexes.flatMap(index => index.map(x => [x.doc.code, x.doc] as [string, Doc])));
    creditNote.hidden = creditValues.size > 0;
    const f = readFilter();
    const filter = isActive(f) ? (d: Doc) => matches(d, f) : undefined;
    const per = scope.map((s, i) => ({ sem: s.id, ...search(indexes[i], q, filter) }));
    const keywords = per[0].keywords;
    multi = scope.length > 1;
    rows = groupByCourse<Result>(per.map(p => ({ sem: p.sem, results: p.results })));
    shown = 0; list.replaceChildren();
    const label = (x: Messages) => (range ? x.rangeLabel(range[0], range[1], scope.length) : semName(sem));
    if (keywords.length === 0 && !filter) {
      rows = [];
      if (range) setStatus(x => x.idleRange(label(x)));
      else {
        const updated = sem.updatedAt.slice(0, 10);
        setStatus(x => x.idle(semName(sem), sem.count, updated));
      }
      more.hidden = true;
      return;
    }
    const n = rows.length;
    setStatus(x => (n ? x.found(label(x), n) : keywords.length ? x.none(label(x)) : x.noneFilter(label(x))));
    renderMore();
  }

  function setLang(next: Lang) {
    if (next === lang) return;
    lang = next; t = MESSAGES[lang];
    saveLang(lang);
    renderChrome();
    // 保留目前已展開的筆數，以新語言重畫結果
    list.replaceChildren(...rows.slice(0, shown).map(cardOf));
    updateMore();
    host.dispatchEvent(new CustomEvent('nss-langchange', { detail: { lang }, bubbles: true }));
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => { clearTimeout(timer); timer = setTimeout(doSearch, 250); };
  input.addEventListener('input', later);
  teacherIn.addEventListener('input', later);
  form.addEventListener('submit', e => { e.preventDefault(); clearTimeout(timer); doSearch(); });
  for (const el of [select, deptSel, creditSel, langSel, fromSel, toSel, ...dayChecks.map(c => c.box), ...partChecks.map(c => c.box)]) {
    el.addEventListener('change', () => { clearTimeout(timer); doSearch(); });
  }
  clearBtn.addEventListener('click', () => {
    for (const s of [deptSel, creditSel, langSel, fromSel, toSel]) s.value = '';
    teacherIn.value = '';
    for (const c of [...dayChecks, ...partChecks]) c.box.checked = false;
    clearTimeout(timer);
    doSearch();
  });
  more.addEventListener('click', renderMore);
  langBtn.addEventListener('click', () => setLang(lang === 'zh' ? 'en' : 'zh'));

  renderChrome();
  setStatus(x => x.loadingList);
  // 跨學期彙整檔是選配：沒有或載入失敗時，仍可搜尋，只是沒有開課紀錄
  const coursesReady = getJson<CoursesFile>('courses.json').catch(() => null);
  const ready = getJson<SemesterInfo[]>('semesters.json')
    .then(async list => {
      semesters = list;
      if (!list.length) { setStatus(x => x.noData); return; }
      catalog = await coursesReady;
      if (catalog && !catalog.semesters?.length) catalog = null;
      summaries = new Map((catalog?.courses ?? []).map(c => [c.k, c]));
      renderOptions();
      return doSearch();
    })
    .catch(e => { setStatus(x => x.listFailed(errText(e))); });
  return {
    root, ready,
    search: (q: string) => { input.value = q; return doSearch(); },
    setLang,
    get lang() { return lang; },
  };
}

function autoMount() {
  document.querySelectorAll<El>('#nthu-syllabus-search, [data-nthu-syllabus-search]').forEach(el => mount(el));
}
if (typeof window !== 'undefined' && !(window as { __NSS_NO_AUTOMOUNT__?: boolean }).__NSS_NO_AUTOMOUNT__) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount);
  else autoMount();
}
