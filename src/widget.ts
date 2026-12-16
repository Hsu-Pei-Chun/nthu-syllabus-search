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
import { combobox } from './combobox.ts';
import { semesterLabel, semesterLabelEn } from './semester.ts';
import { MESSAGES, isLang, loadLang, saveLang, type Lang, type Messages } from './i18n.ts';
import {
  DAYS, PARTS, TERMS, academicYear, codeOf, timeGroups, courseKey, courseNoOfKey, deptOfKey, historyFileName, isActive, matchOffering, nameOfKey, splitTeacher, teacherText, semsOf, statusOf,
  type CourseSummary, type CoursesFile, type Day, type Filter, type HistoryFile, type OfferTuple, type OfferNotes, type Offering, type Part, type Term,
} from './catalog.ts';

const PAGE = 50;
/** 網速快時同時下載的課綱檔數，以及判定網速快的門檻（一份課綱檔下載完的時間） */
const SYLLABUS_PARALLEL_FAST = 3;
const FAST_MS = 3000;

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
const ICON_FILTER = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" d="M4 6h16M7 12h10M10 18h4"/></svg>';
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
  /** 授課教師含關鍵字的那幾次開課（新到舊）；搜教師時卡片優先顯示這幾次 */
  teacherHit?: OfferTuple[];
};

type CardCtx = {
  t: Messages; lang: Lang;
  fullText?: string;
  catalog: CoursesFile;
  semName: (id: string) => string;
  loadHistory: (dept: string) => Promise<HistoryFile>;
  /** 某學期某科號的文字檔課綱全文（載入該學期課綱檔，與搜尋共用快取） */
  loadText: (sem: string, code: string) => Promise<string | undefined>;
};

const codeText = (code: string) => code.replace(/\s+/g, ' ');

/** 載入中：一條來回滑動的細進度條加一行短文字。課程清單、課綱、歷年開課紀錄共用。
 *  系統設定「減少動態效果」時進度條停住（見 widget-style.ts），只留文字。 */
function loader(text = '') {
  const label = h('span', { class: 'loader-text' }, text);
  const el = h('div', { class: 'loader' }, h('span', { class: 'loader-bar', 'aria-hidden': 'true' }), label);
  return { el, set(next: string | null) { el.hidden = next === null; if (next !== null) label.textContent = next; } };
}

function historyBlock(row: CourseRow, c: CardCtx) {
  const { t } = c;
  const body = h('div', { class: 'history-body' });
  const box = h('details', { class: 'history' }, h('summary', {}, t.history), body);
  let loaded = false;
  box.addEventListener('toggle', () => {
    if (!box.open || loaded) return;
    loaded = true;
    body.replaceChildren(h('div', { role: 'status' }, loader(t.historyLoading).el));
    c.loadHistory(deptOfKey(row.key)).then(file => {
      const list: Offering[] = file.courses[row.key] ?? [];
      const head = h('tr', {}, ...t.historyCols.map(x => h('th', { scope: 'col' }, x)));
      const rows = list.flatMap(o => [h('tr', {},
        h('td', {}, c.semName(o.sem)),
        h('td', { class: 'mono pre' }, codeText(o.code.slice(5))),
        h('td', {}, teacherText(o.teacher, c.catalog, o.code)),
        h('td', { class: 'mono' }, o.time),
        h('td', {}, o.credits),
        h('td', {}, o.pdfUrl
          ? h('a', { href: o.pdfUrl, target: '_blank', rel: 'noopener noreferrer' }, 'PDF')
          : (o.text ? textToggle(o) : '—'))), ...noteRow(o)]);
      // 新版歷年開課資料的備註（AIA、X-Class、遠距課、通識類別、擋修）列在該學期下方
      function noteRow(o: Offering) {
        const en = c.lang === 'en';
        const tags = [
          o.aia ? t.tagAia : '',
          o.xclass ? 'X-Class' : '',
          o.remote ? t.tagRemote(en ? o.remoteEn || o.remote : o.remote) : '',
          o.ge ? t.tagGe(en ? o.geEn || o.ge : o.ge) : '',
        ].filter(Boolean);
        const prereq = SHOW_PREREQ ? o.prereq : '';
        if (!tags.length && !prereq) return [];
        return [h('tr', { class: 'note-row' }, h('td', { colspan: String(t.historyCols.length) },
          tags.length ? h('p', {}, tags.join(' · ')) : null,
          prereq ? h('p', {}, h('strong', {}, t.notePrereq + (en ? ': ' : '：')), h('span', { lang: 'zh-Hant' }, prereq)) : null))];
      }
      // 文字檔課綱沒有檔案可連：按下後在該列下方展開全文
      function textToggle(o: Offering) {
        const btn = h('button', { type: 'button', class: 'linkish', 'aria-expanded': 'false' }, t.textSyllabus) as HTMLButtonElement;
        const box = h('div', { class: 'fulltext' });
        const panel = h('tr', { class: 'text-row', hidden: '' }, h('td', { colspan: String(t.historyCols.length) }, box));
        let state: 'idle' | 'loading' | 'done' = 'idle';
        btn.addEventListener('click', () => {
          if (!panel.isConnected) btn.closest('tr')!.after(panel);
          const open = panel.hidden;
          panel.hidden = !open;
          btn.setAttribute('aria-expanded', String(open));
          if (!open || state !== 'idle') return;
          state = 'loading';
          box.replaceChildren(h('div', { role: 'status' }, loader(t.historyLoading).el));
          c.loadText(o.sem, o.code).then(
            text => { state = 'done'; box.textContent = text || t.textMissing; },
            () => { state = 'idle'; box.textContent = t.textFailed; }); // 失敗時收合再展開可重試
        });
        return btn;
      }
      body.replaceChildren(
        h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, head), h('tbody', {}, ...rows))),
        h('p', { class: 'hint' }, t.historyNote));
    }).catch(() => { loaded = false; body.replaceChildren(h('p', { class: 'hint' }, t.historyFailed)); });
  });
  return box;
}

/**
 * 是否顯示擋修資訊（卡片「有擋修」標籤、各學期明細的擋修條件）。
 * 課務組 2026-12-10 要求先不顯示，之後評估需要再開；匯入程式仍會讀「是否有擋修」欄（目前的資料檔沒有這欄）。
 */
export const SHOW_PREREQ = false;

/** 卡片上的備註標籤：AIA、X-Class、遠距課、通識類別、有擋修（條件全文在各學期明細） */
function noteTags(n: OfferNotes | undefined, t: Messages, lang: Lang) {
  if (!n) return [];
  const en = lang === 'en';
  return [
    n.a ? h('span', { class: 'tag', title: t.tagAiaTitle }, t.tagAia) : null,
    n.x ? h('span', { class: 'tag' }, 'X-Class') : null,
    n.r ? h('span', { class: 'tag' }, t.tagRemote(en ? n.re || n.r : n.r)) : null,
    n.g ? h('span', { class: 'tag' }, t.tagGe(en ? n.ge || n.g : n.g)) : null,
    n.p && SHOW_PREREQ ? h('span', { class: 'tag prereq', title: t.tagPrereqTitle }, t.tagPrereq) : null,
  ].filter(Boolean);
}

/** 易讀的上課時間，例如「週三 2–4」；原始代碼放在 title */
function timeEl(time: string, t: Messages) {
  const text = timeGroups(time).map(g => t.timeText(t.dayNames[g.day], g.periods)).join(t.htmlLang === 'en' ? ', ' : '、');
  return h('span', { class: 'time', title: time }, text || time);
}

/** 開課學期條：每個學年度上、下、暑三格，開過的學期塗色，本學期加框 */
function semStrip(row: CourseRow, c: CardCtx) {
  const { t, catalog } = c;
  const sems = semsOf(row.course);
  const on = new Set(sems);
  const ys = [...new Set(catalog.semesters.map(academicYear))].sort((a, b) => a - b);
  const label = `${t.offered(sems.length)}${t.htmlLang === 'en' ? ': ' : '：'}${t.semList([...sems].reverse())}`;
  const strip = h('div', { class: 'strip', role: 'img', 'aria-label': label, title: t.semList([...sems].reverse()) },
    ...ys.map(y => h('div', { class: 'yr' },
      h('div', { class: 'cells' }, ...TERMS.map(term => {
        const id = `${y}${term}0`;
        const cls = ['cell', term === '3' ? 'summer' : '', on.has(id) ? 'on' : '', on.has(id) && id === catalog.latest ? 'cur' : ''].filter(Boolean).join(' ');
        return h('i', { class: cls });
      })),
      h('span', {}, String(y)))));
  return strip;
}

function card(row: CourseRow, c: CardCtx) {
  const { t, lang, catalog } = c;
  const k = row.key;
  const name = nameOfKey(k);
  // 有篩選條件時，卡片顯示符合條件的那一次開課（例如篩週三晚上時顯示當時的上課時間）
  const latest = row.teacherHit?.[0] ?? row.matched[0] ?? row.course.o[0];
  const nameEn = row.course.nameEn;
  // 英文模式以英文課名為主、中文課名為輔；中文模式反過來。缺一種課名時只顯示有的那一種
  const en = lang === 'en' && nameEn ? nameEn : '';
  const title = h('h3', en ? { lang: 'en' } : { lang: 'zh-Hant' }, en || name || nameEn || k);
  const alt = en
    ? (name ? h('p', { class: 'alt-name', lang: 'zh-Hant' }, name) : null)
    : (name && nameEn && nameEn !== name ? h('p', { class: 'alt-name', lang: 'en' }, nameEn) : null);
  const dept = deptOfKey(k);
  const info = catalog.depts[dept];
  const deptName = info ? (lang === 'en' ? info.en || info.zh : info.zh) : '';
  // 顯示的是代表的那一份課綱的學期資料；沒有課綱時用最近一次開課
  const shown = row.doc ? row.course.o.find(x => x[0] === row.doc!.sem && codeOf(k, x) === row.doc!.code) ?? latest : latest;
  const meta = h('p', { class: 'meta' },
    deptName ? h('span', {}, deptName) : null,
    // 一律顯示含學期的完整科號（如 11520BAI 500300）；沒有課綱的課用卡片顯示的那一次開課組出科號
    h('span', { class: 'mono pre' }, codeText(row.doc ? row.doc.code : codeOf(k, shown))),
    shown[2] ? h('span', {}, teacherText(shown[2], catalog, codeOf(k, shown))) : null,
    shown[3] ? h('span', {}, t.creditsShort(shown[3])) : null,
    shown[4] ? h('span', {}, t.langOption(shown[4])) : null,
    shown[5] ? h('span', {}, t.levelNames[shown[5]] ?? shown[5]) : null,
    shown[6] ? timeEl(shown[6], t) : null,
    ...noteTags(shown[7], t, lang));

  const r = row.doc;
  const link = r
    ? (r.pdfUrl
      ? h('a', { class: 'pdf', href: r.pdfUrl, target: '_blank', rel: 'noopener noreferrer' }, t.openPdf, icon(ICON_EXT))
      : h('span', { class: 'kind' }, c.fullText ? t.textSyllabus : t.noSyllabus))
    : null;

  const sems = semsOf(row.course);
  const st = statusOf(row.course, catalog);
  const isNow = !!catalog.latest && sems[0] === catalog.latest;
  const side = st
    ? h('div', { class: 'card-side' },
      isNow
        ? h('span', { class: 'badge now', title: t.nowTitle(c.semName(catalog.latest)) }, t.now)
        : st.recent
          ? h('span', { class: 'badge recent', title: t.recentTitle(catalog.recentFrom) }, t.recent)
          : h('span', { class: 'badge old', title: t.notRecentTitle(catalog.recentFrom) }, t.notRecent),
      semStrip(row, c),
      h('p', { class: 'last', title: t.lastOffered(c.semName(st.latest)) }, t.lastShort(t.semShort(st.latest), sems.length)))
    : null;

  const hits = (r?.hits ?? []).filter(x => x.count > 0).map(x => {
    const group = h('div', { class: 'hit' }, h('span', { class: 'chip' }, t.hitCount(x.keyword, x.count)));
    if (x.snippets[0]) group.append(snippet(x.snippets[0]));
    if (x.snippets.length > 1) {
      group.append(h('details', {}, h('summary', {}, t.moreSnippets(x.snippets.length - 1)), ...x.snippets.slice(1).map(snippet)));
    }
    return group;
  });
  const actions = link ? h('div', { class: 'actions' }, link, h('span', { class: 'syl-sem' }, t.syllabusOf(t.semShort(r!.sem)))) : null;
  return h('li', {}, h('article', { class: 'card' },
    h('div', { class: 'card-main' }, title, alt, meta),
    side,
    h('div', { class: 'card-body' },
      r ? brief(r, t) : null,
      hits.length ? h('div', { class: 'hits' }, ...hits) : null,
      actions,
      c.fullText ? h('details', { class: 'full' }, h('summary', {}, t.fullText), h('div', { class: 'fulltext' }, c.fullText)) : null,
      historyBlock(row, c))));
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
  const input = h('input', { id: `q-${uid}`, class: 'input with-icon q', type: 'search', autocomplete: 'off', enterkeyhint: 'search', name: 'q' });
  const buttonText = h('span', { class: 'btn-text' });
  const button = h('button', { type: 'submit', class: 'btn search-btn' }, icon(ICON_SEARCH), buttonText);
  const status = h('p', { class: 'status' });
  const busy = loader();
  const list = h('ul', { class: 'results' });
  const more = h('button', { type: 'button', class: 'btn secondary more', hidden: '' });
  const semLabel = h('label', { for: select.id });
  const kwLabel = h('label', { for: input.id, class: 'sr-only' });
  const hint = h('p', { class: 'hint' });
  const note = h('p', { class: 'hint note' });
  const help = h('div', { class: 'help', id: `help-${uid}`, hidden: '' }, hint, note);
  const helpBtn = h('button', { type: 'button', class: 'linkish help-toggle', 'aria-expanded': 'false', 'aria-controls': help.id });
  const langBtn = h('button', { type: 'button', class: 'lang-toggle' });

  // ---- 開課期間（第一層）：本學期／近 3 年／全部年度／自訂 ----
  type Scope = 'now' | 'recent' | 'all' | 'custom';
  let scope: Scope = 'now';
  const scopeLabel = h('span', { class: 'scope-label', id: `scope-${uid}` });
  const scopeBtns = (['now', 'recent', 'all', 'custom'] as Scope[]).map(v => ({ v, el: h('button', { type: 'button', 'data-scope': v, 'aria-pressed': 'false' }) }));
  const scopeSeg = h('div', { class: 'seg', role: 'group', 'aria-labelledby': scopeLabel.id }, ...scopeBtns.map(b => b.el));

  // ---- 篩選（收合） ----
  const field = (label: HTMLElement, control: HTMLElement, cls = '') => h('div', { class: `field ${cls}` }, label, control);
  const mkSelect = (name: string) => h('select', { id: `${name}-${uid}`, class: 'input', name });
  const fromSel = mkSelect('from'), toSel = mkSelect('to');
  const collegeSel = mkSelect('college'), deptSel = mkSelect('dept'), levelSel = mkSelect('level');
  const langSel = mkSelect('lang'), creditSel = mkSelect('credits');
  const teacherIn = h('input', { id: `teacher-${uid}`, class: 'input', type: 'search', autocomplete: 'off', name: 'teacher', enterkeyhint: 'search' });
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
  const termsLegend = h('legend', {}), daysLegend = h('legend', {}), partsLegend = h('legend', {});
  const timeHint = h('p', { class: 'hint small' });
  const customNote = h('p', { class: 'hint small' });
  const [groupUnit, groupTime, groupYears] = [h('h4', {}), h('h4', {}), h('h4', {})];
  const clearBtn = h('button', { type: 'button', class: 'btn secondary clear' });
  const applyBtn = h('button', { type: 'button', class: 'btn apply' });
  const doneBtn = h('button', { type: 'button', class: 'lang-toggle done' });
  const panelTitle = h('span', {});
  const panel = h('div', { class: 'filters', id: `filters-${uid}`, hidden: '' },
    h('div', { class: 'filters-head' }, panelTitle, doneBtn),
    h('div', { class: 'filters-grid' },
      h('section', { class: 'group' }, groupUnit,
        field(collegeLabel, collegeSel), field(deptLabel, deptSel), field(levelLabel, levelSel), field(teacherLabel, teacherIn)),
      h('section', { class: 'group' }, groupTime,
        h('fieldset', { class: 'checks' }, daysLegend, h('div', { class: 'check-row' }, ...dayChecks.map(c => c.el))),
        h('fieldset', { class: 'checks' }, partsLegend, h('div', { class: 'check-row' }, ...partChecks.map(c => c.el))),
        timeHint,
        h('div', { class: 'two' }, field(langLabel, langSel), field(creditLabel, creditSel))),
      h('section', { class: 'group' }, groupYears,
        h('div', { class: 'two' }, field(fromLabel, fromSel), field(toLabel, toSel)),
        h('fieldset', { class: 'checks' }, termsLegend, h('div', { class: 'check-row' }, ...termChecks.map(c => c.el))),
        customNote,
        field(semLabel, select))),
    h('div', { class: 'filters-foot' }, clearBtn, applyBtn));
  // 學院、系所選項多，改用可打字搜尋的下拉選單（原生 select 仍保留為資料來源）
  const comboText = (label: string) => ({ noMatch: t.noMatch, listLabel: label });
  const collegeCombo = combobox(collegeSel, comboText(''));
  const deptCombo = combobox(deptSel, comboText(''));
  const combos = new Map<HTMLSelectElement, ReturnType<typeof combobox>>([[collegeSel, collegeCombo], [deptSel, deptCombo]]);
  const filterCount = h('span', { class: 'count', hidden: '' });
  const filterText = h('span', {});
  const filterBtn = h('button', { type: 'button', class: 'btn secondary filter-toggle', 'aria-expanded': 'false', 'aria-controls': panel.id }, icon(ICON_FILTER), filterText, filterCount);
  const chipBar = h('div', { class: 'chips', hidden: '' });

  const form = h('form', { class: 'panel', role: 'search' },
    kwLabel,
    h('div', { class: 'search-line' }, h('div', { class: 'input-wrap' }, icon(ICON_SEARCH), input), button),
    h('div', { class: 'bar' }, h('div', { class: 'scope' }, scopeLabel, scopeSeg), filterBtn, helpBtn),
    help, chipBar, panel);
  const wrap = h('div', { class: 'wrap' }, h('div', { class: 'lang-bar' }, langBtn), form,
    h('div', { class: 'status-row', role: 'status' }, status, busy.el), list, more);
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
  /** 逐學期顯示時，使用者在中途已展開的筆數 */
  let partialShown = 0;
  let run = 0;
  // 狀態列的內容記成函式，切換語言時可以用新語言重畫
  let statusMsg: (t: Messages) => string = () => '';
  /** 載入中時進度條下方的短文字；null 表示沒在載入，進度條收起來 */
  let busyMsg: ((t: Messages) => string) | null = x => x.loadingList;
  const setStatus = (f: (t: Messages) => string, loading: ((t: Messages) => string) | null = null) => {
    statusMsg = f; busyMsg = loading;
    status.textContent = f(t);
    busy.set(loading && loading(t));
  };

  const semNameById = (id: string) => (lang === 'en' ? semesterLabelEn(id) : (semesters.find(s => s.id === id)?.label ?? semesterLabel(id)));
  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
  /** 有課綱或簡述可搜尋全文的學期（新到舊） */
  const syllabusSems = () => semesters.filter(s => !catalog.keepFrom || academicYear(s.id) >= catalog.keepFrom);
  const years = () => [...new Set(catalog.semesters.map(academicYear))].sort((a, b) => b - a);

  function fillSelect(sel: HTMLSelectElement, options: [string, string][]) {
    const value = sel.value;
    sel.replaceChildren(...options.map(([v, label]) => h('option', { value: v }, label)));
    if (options.some(([v]) => v === value)) sel.value = value; else if (options.length) sel.selectedIndex = 0;
    combos.get(sel)?.sync();
  }

  const distinct = (i: 3 | 4 | 5) => [...new Set(catalog.courses.flatMap(c => c.o.map(x => x[i])))].filter(Boolean);

  /** 使用者還沒自己選過時，課綱全文預設跟著「開課期間」：本學期只搜最新學期，近 3 年／全部年度／自訂搜那些學期 */
  let syllabiChosen = false;
  function renderOptions() {
    const sy = syllabusSems();
    if (!syllabiChosen && sy.length) select.value = 'period';
    fillSelect(select, [
      ...(sy.length ? [['period', t.periodSyllabi] as [string, string]] : []),
      ...sy.map(s => [s.id, t.semesterOption(semNameById(s.id))] as [string, string]),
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

  /**
   * 已套用的篩選條件。篩選面板裡的選單與勾選只是草稿，按搜尋框旁或面板底部的「搜尋」（或「完成」）才寫進這裡並重新搜尋；
   * 不套用就關閉面板時，面板恢復成已套用的內容。
   */
  type Applied = {
    college: string; dept: string; level: string; lang: string; credits: string; teacher: string;
    from: string; to: string; terms: Term[]; days: Day[]; parts: Part[]; syllabi: string;
  };
  const readPanel = (): Applied => ({
    college: collegeSel.value, dept: deptSel.value, level: levelSel.value, lang: langSel.value, credits: creditSel.value,
    teacher: teacherIn.value.trim(), from: fromSel.value, to: toSel.value,
    terms: termChecks.filter(c => c.box.checked).map(c => c.v as Term),
    days: dayChecks.filter(c => c.box.checked).map(c => c.v as Day),
    parts: partChecks.filter(c => c.box.checked).map(c => c.v as Part),
    syllabi: select.value,
  });
  let applied: Applied = readPanel();
  /** 把面板恢復成已套用的條件 */
  function restorePanel() {
    collegeSel.value = applied.college;
    renderOptions(); // 系所選單依學院重列
    deptSel.value = applied.dept; levelSel.value = applied.level; langSel.value = applied.lang; creditSel.value = applied.credits;
    teacherIn.value = applied.teacher; fromSel.value = applied.from; toSel.value = applied.to; select.value = applied.syllabi;
    for (const c of termChecks) c.box.checked = applied.terms.includes(c.v as Term);
    for (const c of dayChecks) c.box.checked = applied.days.includes(c.v as Day);
    for (const c of partChecks) c.box.checked = applied.parts.includes(c.v as Part);
    for (const c of combos.values()) c.sync();
  }
  /** 套用面板上的條件；改了學年度或學期時，開課期間切到「自訂」 */
  function applyPanel() {
    const next = readPanel();
    const yearsChanged = next.from !== applied.from || next.to !== applied.to || next.terms.join() !== applied.terms.join();
    applied = next;
    if (yearsChanged && (next.from || next.to || next.terms.length)) scope = 'custom';
  }

  /** 學年度範圍：只填「起」時到最新學年度；只填「迄」時從最早學年度；起訖顛倒時對調 */
  function readRange(): [number, number] | undefined {
    const a = Number(applied.from) || 0, b = Number(applied.to) || 0;
    if (!a && !b) return undefined;
    const ys = years();
    const from = a || (ys[ys.length - 1] ?? b), to = b || (ys[0] ?? a);
    return from <= to ? [from, to] : [to, from];
  }

  /** 送出搜尋時才採用的關鍵字（打字時不搜尋） */
  let query = '';

  /** 開課期間換算成學年度範圍與學期 */
  function scopeFilter(): Pick<Filter, 'years' | 'terms'> {
    const latest = catalog.latest;
    const ys = years();
    if (scope === 'now' && latest) return { years: [academicYear(latest), academicYear(latest)], terms: [latest.slice(3, 4) as Term] };
    if (scope === 'recent' && ys.length) return { years: [Math.max(catalog.recentFrom || 0, ys[ys.length - 1]), ys[0]] };
    if (scope === 'custom') return { years: readRange(), terms: applied.terms };
    return {};
  }

  function readFilter(): Filter {
    return {
      ...scopeFilter(),
      college: applied.college || undefined,
      dept: applied.dept || undefined,
      level: applied.level || undefined,
      teacher: applied.teacher || undefined,
      credits: applied.credits || undefined,
      lang: applied.lang || undefined,
      days: applied.days,
      parts: applied.parts,
    };
  }

  /** 狀態列上的範圍說明：本學期顯示學期名稱，其他顯示學年度 */
  function scopeText(x: Messages) {
    const f = scopeFilter();
    if (scope === 'now' && catalog.latest) return semNameById(catalog.latest);
    const ys = years();
    const range = f.years ?? (ys.length ? [ys[ys.length - 1], ys[0]] as [number, number] : undefined);
    if (!range) return '';
    const terms = f.terms?.length ? ` ${f.terms.map(v => x.termNames[v]).join(x.htmlLang === 'en' ? '/' : '、')}` : '';
    return x.scope(range[0], range[1]) + terms;
  }

  type Chip = { label: string; remove: () => void };
  /** 已套用的條件（開課期間只有「自訂」算一項） */
  function activeChips(): Chip[] {
    const out: Chip[] = [];
    const f = scopeFilter();
    const a = applied;
    const name = (zh: string, en: string) => (lang === 'en' ? en || zh : zh);
    const unset = (patch: Partial<Applied>) => () => { applied = { ...applied, ...patch }; restorePanel(); };
    if (scope === 'custom' && (f.years || f.terms?.length)) {
      out.push({ label: scopeText(t), remove: () => { setScope('now'); restorePanel(); } });
    }
    if (a.college) {
      const d = Object.values(catalog.depts).find(x => x.college === a.college);
      out.push({ label: d ? name(d.college, d.collegeEn) : a.college, remove: unset({ college: '', dept: '' }) });
    }
    if (a.dept) {
      const d = catalog.depts[a.dept];
      out.push({ label: d ? `${a.dept} ${name(d.zh, d.en)}` : a.dept, remove: unset({ dept: '' }) });
    }
    if (a.level) out.push({ label: t.levelNames[a.level] ?? a.level, remove: unset({ level: '' }) });
    if (a.lang) out.push({ label: t.langOption(a.lang), remove: unset({ lang: '' }) });
    if (a.credits) out.push({ label: t.creditsOption(a.credits), remove: unset({ credits: '' }) });
    if (a.teacher) out.push({ label: `${t.teacher}：${a.teacher}`, remove: unset({ teacher: '' }) });
    for (const d of a.days) out.push({ label: t.dayChip(t.dayNames[d]), remove: unset({ days: a.days.filter(x => x !== d) }) });
    for (const p of a.parts) out.push({ label: t.partNames[p], remove: unset({ parts: a.parts.filter(x => x !== p) }) });
    return out;
  }

  function renderFilterState() {
    for (const b of scopeBtns) b.el.setAttribute('aria-pressed', String(b.v === scope));
    const chips = activeChips();
    filterText.textContent = t.filters;
    filterCount.textContent = chips.length ? String(chips.length) : '';
    filterCount.hidden = !chips.length;
    filterBtn.setAttribute('aria-label', chips.length ? t.filtersOn(chips.length) : t.filters);
    chipBar.hidden = !chips.length;
    chipBar.replaceChildren(...chips.map(c => {
      const b = h('button', { type: 'button', class: 'chip-btn', 'aria-label': t.removeChip(c.label) }, c.label, h('span', { 'aria-hidden': 'true', class: 'x' }, '×'));
      b.addEventListener('click', () => { c.remove(); doSearch(); });
      return b;
    }), ...(chips.length > 1 ? [(() => {
      const b = h('button', { type: 'button', class: 'linkish clear-all' }, t.clearAll);
      b.addEventListener('click', clearFilters);
      return b;
    })()] : []));
  }

  /** 課綱全文要搜尋的學期（新到舊） */
  function syllabusScope(): SemesterInfo[] {
    const sel = applied.syllabi;
    if (sel === 'none') return [];
    if (sel === 'all') return syllabusSems();
    if (sel !== 'period') return syllabusSems().filter(s => s.id === sel);
    const { years: ys, terms } = scopeFilter();
    return syllabusSems().filter(s => (!ys || (academicYear(s.id) >= ys[0] && academicYear(s.id) <= ys[1]))
      && (!terms?.length || terms.includes(s.id.slice(3, 4) as Term)));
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
    helpBtn.textContent = t.help;
    scopeLabel.textContent = t.scopeLabel;
    for (const b of scopeBtns) {
      b.el.textContent = b.v === 'now' ? t.scopeNow(catalog.latest ? t.semShort(catalog.latest) : '') : b.v === 'recent' ? t.scopeRecent : b.v === 'all' ? t.scopeAll : t.scopeCustom;
      b.el.hidden = b.v === 'now' && !catalog.latest;
    }
    panelTitle.textContent = t.filtersTitle;
    doneBtn.textContent = t.done;
    groupUnit.textContent = t.groupUnit;
    groupTime.textContent = t.groupTime;
    groupYears.textContent = t.groupYears;
    customNote.textContent = t.customNote;
    fromLabel.textContent = `${t.years}${lang === 'en' ? ' ' : ''}${t.yearFrom}`;
    toLabel.textContent = `${t.years}${lang === 'en' ? ' ' : ''}${t.yearTo}`;
    termsLegend.textContent = t.terms;
    for (const c of termChecks) c.text.textContent = t.termNames[c.v];
    collegeLabel.textContent = t.college;
    collegeCombo.setText(comboText(t.college));
    deptCombo.setText(comboText(t.dept));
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
    renderFilterState();
    renderApply();
    status.textContent = statusMsg(t);
    busy.set(busyMsg && busyMsg(t));
  }

  const getJson = <T,>(file: string): Promise<T> => fetch(new URL(`data/${file}`, base))
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<T>; });

  // 課綱檔（每學期約 5 MB）依要求順序（新到舊）排隊下載：
  // 全部同時下載會平分頻寬，最新學期反而要等全部下載完才出得來；排隊可以先搜尋最新學期。
  // 網速慢（手機）時一次只下載一份；量到網速快（一份 3 秒內下載完）就改成同時下載 3 份，縮短全部載完的時間。
  let parallel = 1;
  let downloading = 0;
  const waiting: (() => void)[] = [];
  const next = () => { while (downloading < parallel && waiting.length) { downloading++; waiting.shift()!(); } };
  const getQueued = <T,>(file: string): Promise<T> => {
    const slot = new Promise<void>(r => { waiting.push(r); next(); });
    let start = 0;
    const body = slot.then(() => { start = Date.now(); return fetch(new URL(`data/${file}`, base)); })
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); });
    const release = (ok: boolean) => {
      if (ok && Date.now() - start < FAST_MS) parallel = SYLLABUS_PARALLEL_FAST;
      downloading--; next();
    };
    body.then(() => release(true), () => release(false));
    return body.then(text => JSON.parse(text) as T);
  };

  const loadSemester = (sem: SemesterInfo) => {
    const id = sem.id;
    if (!cache.has(id)) {
      // 只有簡述、還沒有課綱的學期不會有課綱檔
      const hasSyllabi = sem.pdf === undefined || sem.pdf + (sem.textDocs ?? 0) > 0;
      const p = Promise.all([
        hasSyllabi ? getQueued<{ docs: Doc[] }>(`syllabi-${id}.json`).then(f => f.docs) : Promise.resolve([] as Doc[]),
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

  const loadText = (sem: string, code: string) => {
    const info = semesters.find(s => s.id === sem);
    if (!info) return Promise.resolve(undefined);
    return loadSemester(info).then(index => index.find(x => x.doc.code === code)?.doc.text || undefined);
  };

  /** 彙整檔沒有的課（例如彙整檔載入失敗）：用課綱本身補一筆 */
  function ensureCourse(doc: Doc, sem: string) {
    const hit = byOffer.get(doc.code);
    if (hit) return hit;
    const k = courseKey(doc.code, doc.name);
    let course = catalog.courses.find(c => c.k === k);
    if (!course) { course = { k, nameEn: doc.nameEn, o: [] }; catalog.courses.push(course); }
    const tuple: OfferTuple = [sem, doc.code.slice(5 + courseNoOfKey(k).length), splitTeacher(doc.teacher).zh, doc.credits ?? '', doc.lang ?? '', '', doc.time];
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
      // 教師不放這裡：教師是每次開課各自的，要在符合開課期間等條件的那幾次開課裡比對（見 doSearch）
      const text = [nameOfKey(c.k), c.nameEn, codeText(courseNoOfKey(c.k)), courseNoOfKey(c.k)].join('\n');
      s = { text, compact: compactText(text) };
      searchable.set(c.k, s);
    }
    return s;
  }

  const cardOf = (row: CourseRow) => card(row, {
    t, lang, catalog, loadHistory, loadText,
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

  const renderApply = () => { applyBtn.textContent = t.search; }; // 面板底部的「搜尋」與上方搜尋按鈕作用相同

  async function doSearch() {
    const q = query;
    const mine = ++run;
    partialShown = 0;
    renderFilterState();
    const keywords = parseKeywords(q);
    const f = readFilter();
    const active = isActive(f);
    const label = (x: Messages) => scopeText(x);

    if (keywords.length === 0 && activeChips().length === 0) {
      rows = []; shown = 0; more.hidden = true;
      const sem = syllabusScope()[0];
      list.replaceChildren();
      if (catalog.courses.length) setStatus(x => x.idle(label(x)));
      else if (sem) setStatus(x => x.idle(semNameById(sem.id)));
      return;
    }

    // 課綱全文：只在有關鍵字時搜尋（只用篩選時，課綱只用來顯示卡片上的連結）
    const scope = syllabusScope();
    const missing = scope.filter(s => !cache.has(s.id)).length;
    if (missing) {
      setStatus(label, x => x.loadingSyllabi); // 不顯示學期數，以免被誤會成搜尋結果
    }
    // 逐學期顯示：每載入完一個學期就先用已載入的學期算一次結果，最後一個學期載完才是最終結果
    const indexes: (Indexed[] | undefined)[] = scope.map(() => undefined);
    let left = scope.length;
    let failed = false;
    let wake: () => void = () => {};
    scope.forEach((s, i) => loadSemester(s).then(ix => { indexes[i] = ix; left--; wake(); }, e => {
      if (failed) return;
      failed = true;
      if (mine === run) setStatus(x => x.semesterFailed(errText(e)));
      wake();
    }));
    for (;;) {
      if (left > 0 && !failed) await new Promise<void>(r => { wake = r; });
      if (mine !== run || failed) return; // 使用者已經改了條件，或載入失敗
      const done = left === 0;
      // 第一次搜尋時先等最新學期（scope[0]）載完再顯示，之後每多一個學期更新一次
      if (!done && !indexes[0]) continue;
      render(scope, indexes, keywords, f, active, !done);
      if (done) return;
    }
  }

  function render(scope: SemesterInfo[], all: (Indexed[] | undefined)[], keywords: string[], f: ReturnType<typeof readFilter>, active: boolean, partial: boolean) {
    const q = query;
    const label = (x: Messages) => scopeText(x);
    const loadedScope = scope.filter((_, i) => all[i]);
    const indexes = all.filter((x): x is Indexed[] => !!x);
    byCode = new Map(indexes.flatMap(index => index.map(x => [x.doc.code, x.doc] as [string, Doc])));
    const semOfDoc = new Map(loadedScope.flatMap((s, i) => indexes[i].map(x => [x.doc.code, s.id] as [string, string])));
    // 彙整檔涵蓋的學期以彙整檔為準：不在裡面的課（例：查無開課資料、已被排除的科號）不補回
    const covered = new Set(catalog.semesters);
    for (const [code, doc] of byCode) {
      const sem = semOfDoc.get(code)!;
      if (!covered.has(sem)) ensureCourse(doc, sem);
    }

    const pass = (k: string, x: OfferTuple) => !active || matchOffering(k, x, f, catalog.depts, catalog);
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
      loadedScope.forEach((s, i) => {
        const r = search(indexes[i], q, doc => { const e = byOffer.get(doc.code); return !!e && pass(e.course.k, e.t); });
        for (const res of r.results) {
          const e = byOffer.get(res.code)!;
          const row = rowOf(e.course);
          const cur = row.doc;
          if (!cur || res.total > cur.total || (res.total === cur.total && s.id > cur.sem)) row.doc = { ...res, sem: s.id };
        }
      });
      // 2) 課名、英文課名、課號（整門課共用），以及教師（只看符合條件的那幾次開課，
      //    例如選「本學期」時只比對本學期的授課教師，不會因為以前教過這門課的老師而列出）
      const needles = keywords.map(compactText);
      const hit = (text: string, compact: string) => needles.some(n => compact.includes(n)) && keywords.some(k => findHits(text, k, 0).count > 0);
      for (const c of catalog.courses) {
        const offers = c.o.filter(x => pass(c.k, x));
        if (offers.length === 0) continue;
        const s = searchableOf(c);
        const byTeacher = offers.filter(x => { const tt = teacherText(x[2], catalog, codeOf(c.k, x)); return hit(tt, compactText(tt)); });
        if (hit(s.text, s.compact) || byTeacher.length) {
          const row = rowOf(c);
          row.nameHit = true;
          if (byTeacher.length) row.teacherHit = byTeacher;
        }
      }
    } else {
      for (const c of catalog.courses) if (c.o.some(x => pass(c.k, x))) rowOf(c);
    }

    // 沒有命中課綱全文的課：卡片上仍附最近一學期（符合條件的）課綱
    for (const row of found.values()) {
      if (row.doc) continue;
      for (const x of [...(row.teacherHit ?? []), ...row.matched]) {
        const code = codeOf(row.key, x);
        const doc = byCode.get(code);
        if (doc) { const { text: _t, ...meta } = doc; row.doc = { ...meta, total: 0, hits: [], sem: x[0] }; break; }
      }
    }

    // 卡片上顯示的那一學期（有課綱時是代表的那份課綱的學期，例如搜教師時是該教師授課的那學期）
    const semOf = (r: CourseRow) => r.doc?.sem ?? r.teacherHit?.[0]?.[0] ?? r.matched[0]?.[0] ?? r.course.o[0]?.[0] ?? '';
    rows = [...found.values()].sort(keywords.length
      // 課名／課號／教師含關鍵字的課排最前，這一群依卡片顯示的學期（新到舊）、再依科號排；
      // 其餘（只有課綱、簡述、TAG 含關鍵字）依命中次數多到少，再依學期、科號
      ? (a, b) => Number(b.nameHit) - Number(a.nameHit)
        || (a.nameHit ? 0 : (b.doc?.total ?? 0) - (a.doc?.total ?? 0))
        || semOf(b).localeCompare(semOf(a)) || a.key.localeCompare(b.key)
      : (a, b) => a.key.localeCompare(b.key));
    // 載入中途更新時保留使用者已展開的筆數
    const keep = partialShown;
    shown = 0; list.replaceChildren();
    const n = rows.length;

    if (partial) setStatus(x => (n ? x.foundSoFar(label(x), n) : label(x)), x => (n ? x.loadingEarlier : x.loadingSyllabi));
    else setStatus(x => (n ? x.found(label(x), n) : keywords.length ? x.none(label(x)) : x.noneFilter(label(x))));
    renderMore();
    while (shown < keep && shown < rows.length) renderMore();
    partialShown = partial ? Math.max(shown, keep) : 0;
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

  function setScope(next: Scope) {
    scope = next;
    if (next !== 'custom') {
      applied = { ...applied, from: '', to: '', terms: [] };
      fromSel.value = ''; toSel.value = '';
      for (const c of termChecks) c.box.checked = false;
    }
  }
  function openPanel(open: boolean) {
    panel.hidden = !open;
    filterBtn.setAttribute('aria-expanded', String(open));
    if (open) (panel.querySelector('select, input') as HTMLElement | null)?.focus({ preventScroll: true });
    else filterBtn.focus({ preventScroll: true });
  }
  /** 清除所有篩選條件（課綱搜尋範圍保留）並立即重新搜尋 */
  function clearFilters() {
    applied = { ...applied, college: '', dept: '', level: '', lang: '', credits: '', teacher: '', days: [], parts: [] };
    if (scope === 'custom') setScope('now');
    restorePanel();
    doSearch();
  }

  // 關鍵字只在按「搜尋」或 Enter 時才搜尋；篩選面板的條件按「搜尋」（上方或面板底部）或「完成」才生效。
  // 搜尋框下方的開課期間與條件標籤是一次點擊就完成的操作，會立即重新搜尋。
  form.addEventListener('submit', e => {
    e.preventDefault();
    query = input.value;
    applyPanel();
    doSearch();
  });
  for (const b of scopeBtns) b.el.addEventListener('click', () => {
    setScope(b.v);
    if (b.v === 'custom' && panel.hidden) openPanel(true);
    doSearch();
  });
  select.addEventListener('change', () => { syllabiChosen = true; });
  collegeSel.addEventListener('change', () => renderOptions()); // 系所選單只列該學院的系所
  filterBtn.addEventListener('click', () => {
    if (!panel.hidden) restorePanel(); // 沒套用就收起來：放棄草稿
    openPanel(panel.hidden);
  });
  /** 面板底部的「搜尋」與「完成」：和上方搜尋相同（含搜尋框裡的關鍵字），並收起面板 */
  const applyAndClose = () => {
    query = input.value;
    applyPanel();
    doSearch();
    openPanel(false);
  };
  applyBtn.addEventListener('click', applyAndClose);
  doneBtn.addEventListener('click', applyAndClose);
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); restorePanel(); openPanel(false); } });
  helpBtn.addEventListener('click', () => {
    help.hidden = !help.hidden;
    helpBtn.setAttribute('aria-expanded', String(!help.hidden));
  });
  clearBtn.addEventListener('click', clearFilters);
  more.addEventListener('click', renderMore);
  langBtn.addEventListener('click', () => setLang(lang === 'zh' ? 'en' : 'zh'));

  renderChrome();
  setStatus(() => '', x => x.loadingList);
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
      if (!catalog.latest) scope = 'all';
      renderChrome();
      applied = readPanel(); // 課綱全文的預設學期在選項載入後才確定
      return doSearch();
    })
    .catch(e => { setStatus(x => x.listFailed(errText(e))); });
  return {
    root, ready,
    /** 等同在搜尋框輸入 q 並按下搜尋（教師姓名一併採用輸入框目前的內容） */
    search: (q: string) => { input.value = q; query = q; applyPanel(); return doSearch(); },
    setScope: (v: Scope) => { setScope(v); return doSearch(); },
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
