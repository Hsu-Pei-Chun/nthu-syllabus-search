// 嵌入學校 CMS 的課綱搜尋小工具。CMS 頁面上只需要：
//   <div id="nthu-syllabus-search"></div>
//   <script src="https://<帳號>.github.io/nthu-syllabus-search/widget.js" defer></script>
//
// 以 Shadow DOM 隔離樣式：CMS 的 CSS 不會弄亂這裡，這裡的 CSS 也不會影響 CMS。
// 課綱文字來自外部，一律以 textContent 放進畫面，不用 innerHTML。
// 介面可切換繁體中文（預設）與英文，選擇記在 localStorage；CMS 也可用 data-lang="en" 指定預設語言。
import { compactText, findHits, parseKeywords, prepare, search, withBriefs, type BriefLike, type Doc, type Indexed, type Result, type Segment } from './search.ts';
import type { SemesterInfo } from './build-index.ts';
import { CSS } from './widget-style.ts';
import { semesterLabel, semesterLabelEn } from './semester.ts';
import { MESSAGES, isLang, loadLang, saveLang, type Lang, type Messages } from './i18n.ts';
import {
  DAYS, PARTS, TERMS, academicYear, codeOf, courseKey, courseNoOfKey, deptOfKey, historyFileName, isActive, matchOffering, nameOfKey, semsOf, statusOf,
  type CourseSummary, type CoursesFile, type Day, type Filter, type HistoryFile, type OfferTuple, type Offering, type Part, type Term,
} from './catalog.ts';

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

/**
 * 一門課一列。course：彙整檔裡的這門課（含每次開課）；
 * doc：代表這門課顯示的課綱（命中最多的一份，或沒有命中時最近一學期的課綱），可能沒有。
 */
type CourseRow = {
  key: string;
  course: CourseSummary;
  /** 符合篩選條件的開課（新到舊） */
  matched: OfferTuple[];
  doc?: Result & { sem: string };
  nameHit: boolean;
};

type CardCtx = {
  t: Messages; lang: Lang;
  fullText?: string;
  catalog: CoursesFile;
  semName: (id: string) => string;
  loadHistory: (dept: string) => Promise<HistoryFile>;
};

const codeText = (code: string) => code.replace(/\s+/g, ' ');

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

function card(row: CourseRow, c: CardCtx) {
  const { t, lang, catalog } = c;
  const k = row.key;
  const name = nameOfKey(k);
  // 有篩選條件時，卡片顯示符合條件的那一次開課（例如篩週三晚上時顯示當時的上課時間）
  const latest = row.matched[0] ?? row.course.o[0];
  const nameEn = row.course.nameEn;
  // 英文模式以英文課名為主、中文課名為輔；沒有英文課名時只顯示中文
  const en = lang === 'en' && nameEn ? nameEn : '';
  const title = h('h3', en ? { lang: 'en' } : { lang: 'zh-Hant' }, en || name || k);
  const alt = en && name ? h('p', { class: 'alt-name', lang: 'zh-Hant' }, name) : null;
  const dept = deptOfKey(k);
  const info = catalog.depts[dept];
  const deptName = info ? (lang === 'en' ? info.en || info.zh : info.zh) : '';
  // 顯示的是代表的那一份課綱的學期資料；沒有課綱時用最近一次開課
  const shown = row.doc ? row.course.o.find(x => x[0] === row.doc!.sem && codeOf(k, x) === row.doc!.code) ?? latest : latest;
  const meta = h('p', { class: 'meta' },
    deptName ? h('span', {}, deptName) : null,
    h('span', { class: 'mono pre' }, row.doc ? row.doc.code : codeText(courseNoOfKey(k))),
    shown[5] ? h('span', {}, t.levelNames[shown[5]] ?? shown[5]) : null,
    shown[3] ? h('span', {}, t.creditsShort(shown[3])) : null,
    shown[4] ? h('span', {}, t.langOption(shown[4])) : null,
    shown[2] ? h('span', {}, shown[2]) : null,
    shown[6] ? h('span', { class: 'mono' }, shown[6]) : null);

  const r = row.doc;
  const link = r
    ? (r.pdfUrl
      ? h('a', { class: 'pdf', href: r.pdfUrl, target: '_blank', rel: 'noopener noreferrer' }, t.openPdf, icon(ICON_EXT))
      : h('span', { class: 'kind' }, c.fullText ? t.textSyllabus : t.noSyllabus))
    : null;

  const sems = semsOf(row.course);
  const st = statusOf(row.course, catalog);
  const badges = st
    ? h('div', { class: 'badges' },
      st.recent
        ? h('span', { class: 'badge recent', title: t.recentTitle(catalog.recentFrom) }, t.recent)
        : h('span', { class: 'badge old', title: t.notRecentTitle(catalog.recentFrom) }, t.notRecent),
      h('span', { class: 'badge plain' }, t.lastOffered(c.semName(st.latest))),
      r ? h('span', { class: 'badge plain' }, t.syllabusOf(t.semShort(r.sem))) : null)
    : null;
  const offered = h('p', { class: 'offered' }, h('span', { class: 'label' }, t.offered(sems.length)), t.semList([...sems].reverse()));

  const hits = (r?.hits ?? []).filter(x => x.count > 0).map(x => {
    const group = h('div', { class: 'hit' }, h('span', { class: 'chip' }, t.hitCount(x.keyword, x.count)));
    if (x.snippets[0]) group.append(snippet(x.snippets[0]));
    if (x.snippets.length > 1) {
      group.append(h('details', {}, h('summary', {}, t.moreSnippets(x.snippets.length - 1)), ...x.snippets.slice(1).map(snippet)));
    }
    return group;
  });
  return h('li', {}, h('article', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', { class: 'card-title' }, title, alt, meta), link),
    badges,
    offered,
    r ? brief(r, t) : null,
    hits.length ? h('div', { class: 'hits' }, ...hits) : null,
    c.fullText ? h('details', { class: 'full' }, h('summary', {}, t.fullText), h('div', { class: 'fulltext' }, c.fullText)) : null,
    historyBlock(row, c)));
}

export type MountOptions = { base?: string; lang?: Lang };

const EMPTY_CATALOG: CoursesFile = { latest: '', recentFrom: 0, keepFrom: 0, semesters: [], syllabusSems: [], offeringSems: [], depts: {}, courses: [] };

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
  const select = h('select', { id: `sem-${uid}`, class: 'input', name: 'syllabi' });
  const input = h('input', { id: `q-${uid}`, class: 'input with-icon', type: 'search', autocomplete: 'off', enterkeyhint: 'search' });
  const buttonText = h('span', {});
  const button = h('button', { type: 'submit', class: 'btn' }, icon(ICON_SEARCH), buttonText);
  const status = h('p', { class: 'status', role: 'status' });
  const list = h('ul', { class: 'results' });
  const more = h('button', { type: 'button', class: 'btn secondary more', hidden: '' });
  const semLabel = h('label', { for: select.id });
  const kwLabel = h('label', { for: input.id });
  const hint = h('p', { class: 'hint' });
  const coverage = h('p', { class: 'hint coverage' });
  const note = h('p', { class: 'hint note' });
  const langBtn = h('button', { type: 'button', class: 'lang-toggle' });

  // ---- 進階篩選 ----
  const field = (label: HTMLElement, control: HTMLElement, cls = '') => h('div', { class: `field ${cls}` }, label, control);
  const mkSelect = (name: string) => h('select', { id: `${name}-${uid}`, class: 'input', name });
  const fromSel = mkSelect('from'), toSel = mkSelect('to');
  const collegeSel = mkSelect('college'), deptSel = mkSelect('dept'), levelSel = mkSelect('level');
  const langSel = mkSelect('lang'), creditSel = mkSelect('credits');
  const teacherIn = h('input', { id: `teacher-${uid}`, class: 'input', type: 'search', autocomplete: 'off', name: 'teacher' });
  const labelFor = (el: HTMLElement) => h('label', { for: el.id });
  const [fromLabel, toLabel, collegeLabel, deptLabel, levelLabel, langLabel, creditLabel, teacherLabel] =
    [fromSel, toSel, collegeSel, deptSel, levelSel, langSel, creditSel, teacherIn].map(labelFor);
  const checks = <V extends string>(values: readonly V[], name: string) => values.map(v => {
    const box = h('input', { type: 'checkbox', name, value: v });
    const text = h('span', {});
    return { v, box, text, el: h('label', { class: 'check' }, box, text) };
  });
  const termChecks = checks(TERMS, 'term');
  const dayChecks = checks(DAYS, 'day');
  const partChecks = checks(PARTS, 'part');
  const yearsLegend = h('legend', {}), termsLegend = h('legend', {}), daysLegend = h('legend', {}), partsLegend = h('legend', {});
  const timeHint = h('p', { class: 'hint' });
  const clearBtn = h('button', { type: 'button', class: 'btn secondary small' });
  const advSummary = h('summary', {});
  const adv = h('details', { class: 'adv' }, advSummary,
    h('div', { class: 'adv-body' },
      h('div', { class: 'row' },
        h('fieldset', { class: 'checks grow2' }, yearsLegend, h('div', { class: 'row' }, field(fromLabel, fromSel, 'narrow'), field(toLabel, toSel, 'narrow'))),
        h('fieldset', { class: 'checks grow2' }, termsLegend, h('div', { class: 'check-row' }, ...termChecks.map(c => c.el)))),
      h('div', { class: 'row' },
        field(collegeLabel, collegeSel, 'grow2'), field(deptLabel, deptSel, 'grow2'), field(levelLabel, levelSel, 'narrow')),
      h('div', { class: 'row' },
        field(teacherLabel, teacherIn, 'grow2'), field(langLabel, langSel, 'narrow'), field(creditLabel, creditSel, 'narrow')),
      h('fieldset', { class: 'checks' }, daysLegend, h('div', { class: 'check-row' }, ...dayChecks.map(c => c.el))),
      h('fieldset', { class: 'checks' }, partsLegend, h('div', { class: 'check-row' }, ...partChecks.map(c => c.el))),
      timeHint,
      h('div', {}, clearBtn)));

  const form = h('form', { class: 'panel', role: 'search' },
    h('div', { class: 'row' },
      h('div', { class: 'field grow' }, kwLabel,
        h('div', { class: 'search-line' }, h('div', { class: 'input-wrap' }, icon(ICON_SEARCH), input), button)),
      h('div', { class: 'field sem' }, semLabel, select)),
    hint, coverage, note, adv);
  const wrap = h('div', { class: 'wrap' }, h('div', { class: 'lang-bar' }, langBtn), form, status, list, more);
  root.append(wrap);

  let semesters: SemesterInfo[] = [];
  let catalog: CoursesFile = EMPTY_CATALOG;
  /** 科號 → 這門課與那一次開課（課綱搜尋結果對回彙整檔用） */
  let byOffer = new Map<string, { course: CourseSummary; t: OfferTuple }>();
  /** 每門課的搜尋用字串（課名、英文課名、課號、各學期教師） */
  let searchable = new Map<string, { text: string; compact: string }>();
  const cache = new Map<string, Promise<Indexed[]>>();
  const historyCache = new Map<string, Promise<HistoryFile>>();
  let byCode = new Map<string, Doc>();
  let rows: CourseRow[] = [];
  let shown = 0;
  let run = 0;
  // 狀態列的內容記成函式，切換語言時可以用新語言重畫
  let statusMsg: (t: Messages) => string = x => x.loadingList;
  const setStatus = (f: (t: Messages) => string) => { statusMsg = f; status.textContent = f(t); };

  const semNameById = (id: string) => (lang === 'en' ? semesterLabelEn(id) : (semesters.find(s => s.id === id)?.label ?? semesterLabel(id)));
  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
  /** 有課綱或簡述可搜尋全文的學期（新到舊） */
  const syllabusSems = () => semesters.filter(s => !catalog.keepFrom || academicYear(s.id) >= catalog.keepFrom);
  const years = () => [...new Set(catalog.semesters.map(academicYear))].sort((a, b) => b - a);

  function fillSelect(sel: HTMLSelectElement, options: [string, string][]) {
    const value = sel.value;
    sel.replaceChildren(...options.map(([v, label]) => h('option', { value: v }, label)));
    if (options.some(([v]) => v === value)) sel.value = value; else if (options.length) sel.selectedIndex = 0;
  }

  const distinct = (i: number) => [...new Set(catalog.courses.flatMap(c => c.o.map(x => x[i])))].filter(Boolean);

  /** 使用者還沒自己選過時，課綱全文預設搜尋最新學期 */
  let syllabiChosen = false;
  function renderOptions() {
    const sy = syllabusSems();
    if (!syllabiChosen && sy.length) select.value = sy[0].id;
    fillSelect(select, [
      ...sy.map(s => [s.id, t.semesterOption(semNameById(s.id), s.count)] as [string, string]),
      ...(sy.length > 1 ? [['all', t.allSyllabi] as [string, string]] : []),
      ['none', t.noSyllabi],
    ]);
    const ys: [string, string][] = [['', t.yearNone], ...years().map(y => [String(y), t.yearOption(y)] as [string, string])];
    fillSelect(fromSel, ys);
    fillSelect(toSel, ys);
    const depts = catalog.depts;
    const name = (zh: string, en: string) => (lang === 'en' ? en || zh : zh);
    const colleges = [...new Map(Object.values(depts).filter(d => d.college).map(d => [d.college, name(d.college, d.collegeEn)]))].sort((a, b) => a[0].localeCompare(b[0], 'zh-Hant'));
    fillSelect(collegeSel, [['', t.anyCollege], ...colleges]);
    const college = collegeSel.value;
    const codes = [...new Set(catalog.courses.map(c => deptOfKey(c.k)))].filter(d => d && (!college || depts[d]?.college === college)).sort();
    fillSelect(deptSel, [['', t.anyDept], ...codes.map(d => [d, depts[d] ? `${d} ${name(depts[d].zh, depts[d].en)}` : d] as [string, string])]);
    fillSelect(levelSel, [['', t.anyLevel], ...distinct(5).sort().reverse().map(l => [l, t.levelNames[l] ?? l] as [string, string])]);
    fillSelect(langSel, [['', t.anyLang], ...distinct(4).sort().map(l => [l, t.langOption(l)] as [string, string])]);
    const credits = distinct(3).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    fillSelect(creditSel, [['', t.anyCredits], ...credits.map(c => [c, t.creditsOption(c)] as [string, string])]);
  }

  /** 學年度範圍：只填「起」時到最新學年度；只填「迄」時從最早學年度；起訖顛倒時對調 */
  function readRange(): [number, number] | undefined {
    const a = Number(fromSel.value) || 0, b = Number(toSel.value) || 0;
    if (!a && !b) return undefined;
    const ys = years();
    const from = a || (ys[ys.length - 1] ?? b), to = b || (ys[0] ?? a);
    return from <= to ? [from, to] : [to, from];
  }

  function readFilter(): Filter {
    return {
      years: readRange(),
      terms: termChecks.filter(c => c.box.checked).map(c => c.v as Term),
      college: collegeSel.value || undefined,
      dept: deptSel.value || undefined,
      level: levelSel.value || undefined,
      teacher: teacherIn.value.trim() || undefined,
      credits: creditSel.value || undefined,
      lang: langSel.value || undefined,
      days: dayChecks.filter(c => c.box.checked).map(c => c.v as Day),
      parts: partChecks.filter(c => c.box.checked).map(c => c.v as Part),
    };
  }

  function activeCount() {
    const f = readFilter();
    return [f.years, f.terms?.length, f.college, f.dept, f.level, f.teacher, f.credits, f.lang, f.days?.length, f.parts?.length].filter(Boolean).length;
  }

  function renderAdvSummary() {
    const n = activeCount();
    advSummary.textContent = n ? t.advancedOn(n) : t.advanced;
  }

  function renderCoverage() {
    const sel = select.value;
    const sy = sel === 'none' ? t.noSyllabi : sel === 'all' ? syllabusSems().map(s => semNameById(s.id)).join(lang === 'en' ? ', ' : '、') : semNameById(sel);
    const off = catalog.offeringSems.map(academicYear);
    coverage.textContent = off.length ? t.coverage(Math.min(...off), Math.max(...off), sy) : (sel ? t.coverageSyllabiOnly(sy) : '');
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
    yearsLegend.textContent = t.years;
    fromLabel.textContent = t.yearFrom;
    toLabel.textContent = t.yearTo;
    termsLegend.textContent = t.terms;
    for (const c of termChecks) c.text.textContent = t.termNames[c.v];
    collegeLabel.textContent = t.college;
    deptLabel.textContent = t.dept;
    levelLabel.textContent = t.level;
    teacherLabel.textContent = t.teacher;
    teacherIn.placeholder = t.teacherPlaceholder;
    langLabel.textContent = t.lang;
    creditLabel.textContent = t.credits;
    daysLegend.textContent = t.days;
    partsLegend.textContent = t.parts;
    for (const c of dayChecks) c.text.textContent = t.dayNames[c.v];
    for (const c of partChecks) c.text.textContent = t.partNames[c.v];
    timeHint.textContent = t.timeHint;
    clearBtn.textContent = t.clearFilters;
    renderOptions();
    renderAdvSummary();
    renderCoverage();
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
      ]).then(([docs, briefs]) => prepare(withBriefs(docs, briefs)));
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

  /** 彙整檔沒有的課（例如彙整檔載入失敗）：用課綱本身補一筆 */
  function ensureCourse(doc: Doc, sem: string) {
    const hit = byOffer.get(doc.code);
    if (hit) return hit;
    const k = courseKey(doc.code, doc.name);
    let course = catalog.courses.find(c => c.k === k);
    if (!course) { course = { k, nameEn: doc.nameEn, o: [] }; catalog.courses.push(course); }
    const tuple: OfferTuple = [sem, doc.code.slice(5 + courseNoOfKey(k).length), doc.teacher, doc.credits ?? '', doc.lang ?? '', '', doc.time];
    course.o.push(tuple);
    course.o.sort((a, b) => b[0].localeCompare(a[0]));
    const entry = { course, t: tuple };
    byOffer.set(doc.code, entry);
    searchable.delete(k);
    return entry;
  }

  function searchableOf(c: CourseSummary) {
    let s = searchable.get(c.k);
    if (!s) {
      const text = [nameOfKey(c.k), c.nameEn, codeText(courseNoOfKey(c.k)), courseNoOfKey(c.k), ...new Set(c.o.map(x => x[2]))].join('\n');
      s = { text, compact: compactText(text) };
      searchable.set(c.k, s);
    }
    return s;
  }

  const cardOf = (row: CourseRow) => card(row, {
    t, lang, catalog, loadHistory,
    semName: semNameById,
    fullText: row.doc && !row.doc.pdfUrl ? byCode.get(row.doc.code)?.text : undefined,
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
    renderCoverage();
    const keywords = parseKeywords(q);
    const f = readFilter();
    const active = isActive(f);
    const ys = years();
    const range = f.years ?? (ys.length ? [ys[ys.length - 1], ys[0]] as [number, number] : undefined);
    const label = (x: Messages) => (range ? x.scope(range[0], range[1]) : '');

    if (keywords.length === 0 && !active) {
      rows = []; shown = 0; list.replaceChildren(); more.hidden = true;
      const n = catalog.courses.length;
      const sem = semesters.find(s => s.id === select.value);
      if (n) setStatus(x => x.idle(label(x), n));
      else if (sem) setStatus(x => x.idle(semNameById(sem.id), sem.count));
      return;
    }

    // 課綱全文：只在有關鍵字時搜尋（只用篩選時，課綱只用來顯示卡片上的連結）
    const sel = select.value;
    const scope = sel === 'none' ? [] : sel === 'all' ? syllabusSems() : syllabusSems().filter(s => s.id === sel);
    const missing = scope.filter(s => !cache.has(s.id)).length;
    if (missing) {
      if (scope.length === 1) setStatus(x => x.loadingSemester(semNameById(scope[0].id)));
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
    const semOfDoc = new Map(scope.flatMap((s, i) => indexes[i].map(x => [x.doc.code, s.id] as [string, string])));
    for (const [code, doc] of byCode) ensureCourse(doc, semOfDoc.get(code)!);

    const pass = (k: string, x: OfferTuple) => !active || matchOffering(k, x, f, catalog.depts);
    const found = new Map<string, CourseRow>();
    const rowOf = (course: CourseSummary) => {
      let row = found.get(course.k);
      if (!row) {
        row = { key: course.k, course, matched: course.o.filter(x => pass(course.k, x)), nameHit: false };
        found.set(course.k, row);
      }
      return row;
    };

    if (keywords.length) {
      // 1) 課綱、簡述、TAG 全文
      scope.forEach((s, i) => {
        const r = search(indexes[i], q, doc => { const e = byOffer.get(doc.code); return !!e && pass(e.course.k, e.t); });
        for (const res of r.results) {
          const e = byOffer.get(res.code)!;
          const row = rowOf(e.course);
          const cur = row.doc;
          if (!cur || res.total > cur.total || (res.total === cur.total && s.id > cur.sem)) row.doc = { ...res, sem: s.id };
        }
      });
      // 2) 課名、英文課名、課號、教師
      const needles = keywords.map(compactText);
      for (const c of catalog.courses) {
        const s = searchableOf(c);
        if (!needles.some(n => s.compact.includes(n))) continue;
        if (!keywords.some(k => findHits(s.text, k, 0).count > 0)) continue;
        if (!c.o.some(x => pass(c.k, x))) continue;
        rowOf(c).nameHit = true;
      }
    } else {
      for (const c of catalog.courses) if (c.o.some(x => pass(c.k, x))) rowOf(c);
    }

    // 沒有命中課綱全文的課：卡片上仍附最近一學期（符合條件的）課綱
    for (const row of found.values()) {
      if (row.doc) continue;
      for (const x of row.matched) {
        const code = codeOf(row.key, x);
        const doc = byCode.get(code);
        if (doc) { const { text: _t, ...meta } = doc; row.doc = { ...meta, total: 0, hits: [], sem: x[0] }; break; }
      }
    }

    const latestOf = (r: CourseRow) => r.matched[0]?.[0] ?? r.course.o[0]?.[0] ?? '';
    rows = [...found.values()].sort(keywords.length
      ? (a, b) => Number(b.nameHit) - Number(a.nameHit) || (b.doc?.total ?? 0) - (a.doc?.total ?? 0) || latestOf(b).localeCompare(latestOf(a)) || a.key.localeCompare(b.key)
      : (a, b) => a.key.localeCompare(b.key));
    shown = 0; list.replaceChildren();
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
  select.addEventListener('change', () => { syllabiChosen = true; });
  collegeSel.addEventListener('change', () => renderOptions()); // 系所選單只列該學院的系所
  for (const el of [select, collegeSel, deptSel, levelSel, creditSel, langSel, fromSel, toSel, ...[...termChecks, ...dayChecks, ...partChecks].map(c => c.box)]) {
    el.addEventListener('change', () => { clearTimeout(timer); doSearch(); });
  }
  clearBtn.addEventListener('click', () => {
    for (const s of [collegeSel, deptSel, levelSel, creditSel, langSel, fromSel, toSel]) s.value = '';
    teacherIn.value = '';
    for (const c of [...termChecks, ...dayChecks, ...partChecks]) c.box.checked = false;
    renderOptions();
    clearTimeout(timer);
    doSearch();
  });
  more.addEventListener('click', renderMore);
  langBtn.addEventListener('click', () => setLang(lang === 'zh' ? 'en' : 'zh'));

  renderChrome();
  setStatus(x => x.loadingList);
  // 跨學期彙整檔載入失敗時，仍可搜尋課綱，只是沒有歷年開課紀錄
  const coursesReady = getJson<CoursesFile>('courses.json').catch(() => null);
  const ready = getJson<SemesterInfo[]>('semesters.json')
    .then(async list => {
      semesters = list;
      const c = await coursesReady;
      catalog = c && Array.isArray(c.courses) ? { ...EMPTY_CATALOG, ...c } : { ...EMPTY_CATALOG, courses: [] };
      byOffer = new Map(catalog.courses.flatMap(course => course.o.map(x => [codeOf(course.k, x), { course, t: x }] as [string, { course: CourseSummary; t: OfferTuple }])));
      searchable = new Map();
      if (!list.length && !catalog.courses.length) { setStatus(x => x.noData); return; }
      renderOptions();
      renderCoverage();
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
