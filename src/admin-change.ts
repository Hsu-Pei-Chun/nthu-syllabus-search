// 課程異動申請單（上傳頁的頁籤）：選課 → 勾選並填寫異動項目 → 檢查 → 產生 A4 申請單，用瀏覽器列印或另存 PDF。
// 填寫內容只留在這個分頁，不會送出或儲存。資料解析與檢查規則在 src/course-change.ts。
import * as ui from './admin-ui.ts';
import { esc } from './admin-ui.ts';
import { deptOf } from './catalog.ts';
import { semesterLabel } from './semester.ts';
import {
  COURSE_DATA_URL, CONFIRM, FIELDS, GE_TARGETS, GUIDES, LANGS, MAX_LENGTH, SHEET_TITLES, SIGNERS, TEXTS, addedItems, capCrosses, changeItems, codePart, deptsOf,
  extraLines, fullCode, geTargetText, isGe, stopRows, halfWidth, needsClash, newAdded, newChange, normalizeTime, otherTerms, parseCourses, programLines, requiredBy, searchCourses,
  sheetNotes, splitSheets, timeText, toggleField, toggleMajor, validate, validateAdded,
  type Added, type Change, type Course, type Field, type Item, type ListField, type Meeting, type Problem, type Sheet,
} from './course-change.ts';
import { attachSuggest } from './suggest.ts';
import { SETTINGS_URL, deadlinesFor, electionPhase, parseSettings } from './change-settings.ts';
import { mountSettings, type SettingsStore } from './admin-change-settings.ts';

/** added：增開的課程才有，沒有原始資料 */
/** open：增開課程展開了哪些選填項目 */
type Entry = { course: Course; change: Change; problems: Problem[]; added?: Added; open?: Set<string> };
/** 搜尋結果最多列幾門，太多時請使用者打更完整的關鍵字 */
const MAX_RESULTS = 30;
const OVER_FIELD = '超過公開資料的欄位長度，內容可能被截斷', OVER_NAME = '超過上限，請縮短';

const taipei = (d: Date) => new Date(d.getTime() + 8 * 3600_000).toISOString();
/** 送件日期（台灣日期 YYYY-MM-DD） */
const today = () => taipei(new Date()).slice(0, 10);
const rocDate = (day: string) => `${Number(day.slice(0, 4)) - 1911} 年 ${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`;
const rocTime = (d: Date) => `${rocDate(taipei(d))} ${taipei(d).slice(11, 16)}`;
/** 台灣時間 YYYY-MM-DDTHH:mm，和選課起訖時間比對用 */
const nowMinute = () => taipei(new Date()).slice(0, 16);
const entriesOf = <K extends string>(o: Record<K, string>) => Object.entries(o) as [K, string][];
const summary = (c: Course) => [c.teachers.map(t => t.zh).join('、'), c.slots.map(s => `${s.time} ${s.room}`).join('、')].filter(Boolean).join('｜');

/** store 只有後台會給，有給時顯示「時間異動期限」的設定 */
export function createChangeForm(root: HTMLElement, sheet: HTMLElement, store?: SettingsStore) {
  let courses: Course[] = [];
  let depts: Record<string, string> = {};
  let settings = parseSettings(null);
  let fetchedAt = new Date();
  const entries: Entry[] = [];
  /** 剛移除的課，可以復原到原來的位置 */
  let removed: { entry: Entry; at: number } | null = null;
  const form = { unit: '', contact: '', ext: '' };
  /** 使用者改過開課單位之後，不再依第一門課自動帶入 */
  let unitEdited = false;
  let query = '';
  /** 各欄位的輸入建議（公開資料裡已有的值），名稱對應 data-suggest */
  let suggest: Record<string, string[]> = {};
  /** 增開課程的開課單位由科號的代碼決定；查不到是空字串 */
  const addedUnit = (a: Added) => depts[a.code.dept] ?? '';
  /** 帶入的單位；查不到時用卡片裡填的 */
  const ownUnit = (a: Added) => addedUnit(a) || a.unit.trim();
  /** 一張申請表的開課單位：增開課程看自己的代碼，使用者改過就一律照填的 */
  const sheetUnit = (s: Sheet) => (!unitEdited && s.added && ownUnit(s.added)) || form.unit.trim();
  /** 依清單裡第一門對得到單位的課帶入開課單位 */
  function fillUnit() {
    if (unitEdited) return;
    form.unit = entries.map(e => (e.added ? ownUnit(e.added) : depts[deptOf(e.course.code)] ?? '')).find(Boolean) ?? '';
    $<HTMLInputElement>('[data-form="unit"]').value = form.unit;
    unitNote();
  }
  const unitNote = () => { $('[data-unit-note]').textContent = form.unit && !unitEdited ? '已自動帶入，可修改。' : ''; };
  const semester = () => courses[0].code.slice(0, 5);
  let state: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  let previewing = false;
  let visible = false;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;

  async function load() {
    state = 'loading';
    root.innerHTML = head() + ui.hint('載入學校課程資料中') + ui.progressBar();
    try {
      const [res, names, published, saved] = await Promise.all([
        fetch(COURSE_DATA_URL, { cache: 'no-store' }),
        fetch('data/depts.json').then(r => (r.ok ? r.json() as Promise<Record<string, string>> : {})).catch(() => ({})),
        fetch(SETTINGS_URL, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null),
        store?.read().catch(() => null) ?? null,
      ]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      courses = parseCourses(await res.json());
      if (!courses.length) throw new Error('課程資料是空的');
      depts = names;
      settings = saved ?? parseSettings(published);
      fetchedAt = new Date();
      state = 'ready';
      mount();
    } catch (e) {
      state = 'error';
      root.innerHTML = head() + ui.message(`課程資料載入失敗：${e instanceof TypeError ? '連不到課程資料服務，請稍後再試。' : e instanceof Error ? e.message : String(e)}`, 'error')
        + ui.actions(ui.button('重試', { action: 'reload' }));
    }
  }

  const head = () => `<div class="top"><div><h1>課程異動申請單</h1><p class="lead">填寫內容不會儲存，離開或重新整理後就會清空。</p></div></div>`;

  function mount() {
    const distinct = (of: (c: Course) => string[]) => [...new Set(courses.flatMap(of))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    suggest = {
      room: distinct(c => c.slots.map(s => s.room)), teachers: distinct(c => c.teachers.map(t => t.zh)), geCategory: distinct(c => [c.geCategory]),
      required: distinct(c => c.required), specialty: distinct(c => c.specialty), programs: distinct(c => c.programs),
    };
    root.innerHTML = `${head()}
      <div id="change-body">
        ${store ? '<div id="change-settings"></div>' : ''}
        <section class="panel"><h2>選擇課程</h2>
          <div class="pick-bar">${ui.input(query, { id: 'change-q', type: 'text', placeholder: '異動既有課程：輸入科號、課名、教師或教室', 'aria-label': '搜尋要異動的課程' })}
            <span>或</span>${ui.button('增開課程', { variant: 'secondary', action: 'add-new' })}</div>
          <div id="change-results" aria-live="polite"></div>
          ${ui.hint(`學校公開課程資料，共 ${courses.length.toLocaleString('en-US')} 門，${rocTime(fetchedAt)} 擷取。學校每天更新一次。`)}
        </section>
        <div class="change-list" id="change-list"></div>
        <section class="panel"><h2>申請單資料</h2>
          ${ui.formRow(
            ui.field('開課單位', ui.input(form.unit, { 'data-form': 'unit' }) + '<span class="count" data-unit-note></span>', '', true),
            ui.field('單位聯絡人', ui.input(form.contact, { 'data-form': 'contact' }), 'm'),
            ui.field('分機', ui.input(form.ext, { 'data-form': 'ext', inputmode: 'numeric' }), 's'))}
          ${ui.hint('聯絡人和分機可以先空著，列印後手寫。送件日期會自動帶入產生當天的日期。')}
          <div id="change-msg"></div>
        </section>
        <div id="change-bar"></div>
      </div>
      <div id="change-preview" hidden><div id="change-preview-top"></div>
        ${ui.hint('要存成 PDF 時，在列印視窗的「目的地」選「另存為 PDF」。課程較多時會自動換頁。')}</div>`;
    if (store) mountSettings($('#change-settings'), semester(), settings, store, s => { settings = s; entries.forEach((_, i) => renderEntry(i)); }, iso => rocTime(new Date(iso)));
    renderResults();
    renderList();
  }

  function renderResults() {
    const found = searchCourses(courses, query);
    const added = new Set(entries.filter(e => !e.added).map(e => e.course.code));
    $('#change-results').innerHTML = !query.trim() ? ''
      : !found.length ? ui.hint('找不到符合的課程。')
        : `<ul class="results">${found.slice(0, MAX_RESULTS).map(c => `<li><span class="c"><span class="code">${esc(c.code)}</span> <b>${esc(c.nameZh)}</b>${c.stopped ? '（已停開）' : ''}<small>${esc(summary(c))}</small></span>${ui.button(added.has(c.code) ? '已加入' : '加入', { small: true, variant: 'secondary', action: 'add', disabled: added.has(c.code), ariaLabel: `${added.has(c.code) ? '已加入' : '加入'} ${c.nameZh}`, data: { code: c.code } })}</li>`).join('')}</ul>`
          + (found.length > MAX_RESULTS ? ui.hint(`共 ${found.length} 門，只列出前 ${MAX_RESULTS} 門，請輸入更完整的關鍵字。`) : '');
  }

  function renderList() {
    fillUnit();
    const cards = entries.map((e, i) => `<section class="panel" data-entry="${i}">${entryHtml(e, i)}</section>`);
    if (removed) cards.splice(removed.at, 0, ui.undo(`已移除「${titleOf(removed.entry)}」`, 'undo'));
    $('#change-list').innerHTML = cards.length ? cards.join('')
      : `<section class="panel">${ui.hint('還沒有加入課程。先在上方搜尋，再按「加入」；要開新的課時按「增開課程」。')}</section>`;
    entries.forEach((e, i) => mark($(`[data-entry="${i}"]`), e.problems));
    renderNote();
    renderBar();
  }
  const titleOf = (e: Entry) => (e.added ? e.change.nameZh.trim() || '增開課程' : e.course.nameZh);

  /** 底部列：有幾門課、還差幾項 */
  function renderBar() {
    const added = entries.filter(e => e.added).length, left = entries.reduce((n, e) => n + check(e, today()).length, 0);
    const what = [entries.length - added && `${entries.length - added} 門異動課程`, added && `${added} 門增開課程`].filter(Boolean).join('、');
    const state = left ? `<b class="bad">還有 ${left} 項要填</b>` : !splitSheets(entries).every(sheetUnit) ? '<b class="bad">還沒填開課單位</b>' : '<b>都填好了</b>';
    const bar = $('#change-bar');
    if (!entries.length) { bar.innerHTML = ''; return; }
    // 只換文字，不重畫按鈕，打字時按鈕才不會失去焦點
    if (!bar.firstElementChild) bar.innerHTML = ui.stickyBar('', ui.button('產生申請單', { action: 'make' }));
    const p = bar.querySelector('p')!, html = `${what}，${state}`;
    if (p.innerHTML !== html) p.innerHTML = html;
  }

  /** 有問題的欄位標紅框並附一行說明；同一欄只標第一個問題 */
  function mark(card: HTMLElement, problems: Problem[]) {
    for (const p of problems) {
      const el = p.at && card.querySelector<HTMLInputElement>(p.at);
      if (!el) continue;
      const group = el.type === 'radio' || el.type === 'checkbox' ? el.closest('fieldset') : null, host = group ?? el;
      if ('marked' in host.dataset) continue;
      host.dataset.marked = '';
      if (group) group.classList.add('bad'); else el.setAttribute('aria-invalid', 'true');
      const note = ui.fieldError(p.note ?? p.text).replace('<span', '<span data-err');
      if (group) group.insertAdjacentHTML('beforeend', note); else el.insertAdjacentHTML('afterend', note);
    }
  }
  function unmark(card: HTMLElement) {
    card.querySelectorAll('[data-err]').forEach(x => x.remove());
    card.querySelectorAll<HTMLElement>('[data-marked]').forEach(x => { delete x.dataset.marked; x.removeAttribute('aria-invalid'); x.classList.remove('bad'); });
  }

  /** 重畫一張課程卡片，並把焦點留在原本的欄位 */
  function renderEntry(i: number) {
    const el = $(`[data-entry="${i}"]`);
    const focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-entry] :is([data-k], [data-a])')?.dataset;
    el.innerHTML = entryHtml(entries[i], i);
    mark(el, entries[i].problems);
    renderBar();
    if (focus) [...el.querySelectorAll<HTMLInputElement>('[data-k], [data-a]')].find(x => (['k', 'a', 'm', 'i'] as const).every(d => x.dataset[d] === focus[d]) && (x.type !== 'radio' || x.checked))?.focus();
  }

  /** 不同系所代碼的課放在同一張時提醒（只提醒，不擋） */
  function renderNote(error = '') {
    const codes = deptsOf(entries.filter(e => !e.added).map(e => e.course));
    $('#change-msg').innerHTML = (error ? ui.message(error, 'error') : '')
      + (codes.length > 1 ? ui.warning('清單裡有不同單位的課', `目前包含 ${codes.map(c => depts[c] ?? c).join('、')}。請確認是否要分開送件。`) : '');
  }

  const problemsHtml = (problems: Problem[]) => (problems.length ? ui.problems(`還有 ${problems.length} 項要填或修正，點一下跳到欄位`, problems.map(p => p.text), 'jump') : '');

  /** 時間異動要另外確認的事項：依必選修說明有沒有列入科系必修，分成兩種 */
  function timeHtml(c: Course, ch: Change, i: number): string {
    const k = (key: string) => ({ 'data-k': key });
    const deadlines = deadlinesFor(settings, c.code.slice(0, 5)), required = requiredBy(c);
    return (deadlines.length ? ui.stack(`<b>時間異動期限</b>${ui.defs(deadlines)}`, true) : '')
      + ui.defs([['必選修說明', c.required.join('、') || '無資料'], ['第一二專長對應', c.specialty.join('、') || '無資料']])
      + (required.length
        ? `${ui.stack(`<b>有大學部班級列為必修：${esc(required.join('、'))}</b>${ui.defs([['申請流程', TEXTS.flow], ['提出日期', TEXTS.flowDate]])}`, true)}
          <div class="pair">
            ${ui.checkGroup('專長必修', entriesOf(CONFIRM.majors), ch.majors, k('majors'))}
            ${ui.radios('開課學期', `move-${i}`, [['', '不異動'], ...otherTerms(c).map(([t, label]) => [t, `改為${label}`] as [string, string])], ch.moveTo, k('moveTo'))}
            ${ui.formRow(ui.field('適用學年度', ui.input(ch.applyYear, { ...k('applyYear'), inputmode: 'numeric' }), 's'), ui.radios('開始適用的學期', `apply-${i}`, entriesOf(CONFIRM.terms), ch.applyTerm, k('applyTerm')))}
            ${ui.checkGroup('應檢附資料', entriesOf(CONFIRM.attach), ch.attach, k('attach'))}
          </div>
          ${ui.stack(ui.checkGroup('增列衝堂檢核', entriesOf(CONFIRM.checks), ch.checks, k('checks')) + ui.hint(`可利用此網頁確認：${ui.link(TEXTS.clashPage, TEXTS.clashPage, { external: true })}`), true)}
          ${ui.field('異動原因說明', ui.textarea(ch.reason, { ...k('reason'), rows: '2' }))}`
        : ui.radios('課程屬性', `kind-${i}`, entriesOf(CONFIRM.kind), ch.kind, k('kind')))
      + ui.radios('學生通知情形', `notice-${i}`, entriesOf(CONFIRM.notice), ch.notice, k('notice'))
      + (needsClash(today()) ? ui.radios('衝堂與協調情形', `clash-${i}`, entriesOf(CONFIRM.clash), ch.clash, k('clash')) + (ch.clash === 'settled' ? ui.field('協調情形說明', ui.input(ch.clashNote, k('clashNote'))) : '') : '');
  }

  /** 各欄位的輸入元件；異動和增開課程共用 */
  function controls(c: Course, ch: Change, i: number, isNew: boolean) {
    const k = (key: string, extra: Record<string, string | boolean | undefined> = {}) => ({ 'data-k': key, ...extra });
    /** 異動時區塊標題就是欄位名稱，不再重複標籤；增開時一塊裡有好幾個欄位，各自要有標籤 */
    const label = (f: Field) => (isNew ? FIELDS[f] : '');
    const long = (key: 'limit' | 'note') => ui.field(label(key), ui.textarea(ch[key], k(key, { 'aria-label': FIELDS[key], 'data-max': String(MAX_LENGTH[key]), 'data-over': OVER_FIELD })) + ui.counter(halfWidth(ch[key]), MAX_LENGTH[key], OVER_FIELD));
    const number = (key: 'cap' | 'reserve' | 'credits', a: Record<string, string | boolean> = {}) => ui.field(label(key), ui.input(ch[key], k(key, { inputmode: 'numeric', 'aria-label': isNew ? FIELDS[key] : `新的${FIELDS[key]}`, ...a })), 's', isNew && key !== 'reserve');
    const name = (key: 'nameZh' | 'nameEn') => ui.field(label(key), ui.input(ch[key], k(key, { 'aria-label': isNew ? FIELDS[key] : `新的${FIELDS[key]}`, 'data-max': String(MAX_LENGTH[key]), 'data-over': OVER_NAME })) + ui.counter(halfWidth(ch[key]), MAX_LENGTH[key], OVER_NAME) + `<span class="count">${esc(TEXTS[key])}</span>`, '', isNew);
    /** 多筆的欄位（教師、必選修、專長、學分學程）用同一種清單 */
    const list = (f: ListField) => ui.rowList(ch[f].map((v, j) => ui.field(isNew && f === 'teachers' && !j ? FIELDS.teachers : '', ui.input(v, k(f, { 'data-i': String(j), 'data-suggest': f, 'aria-label': `${FIELDS[f]} ${j + 1}` })), f === 'teachers' ? 'm' : '', true)),
      { action: 'list', data: { list: f }, addLabel: f === 'teachers' ? '新增教師' : '新增一筆', canDelete: ch[f].length > 1 || (!isNew && f !== 'teachers') });
    const editTime = isNew || !!ch.on.time, editRoom = isNew || !!ch.on.room;
    return {
      slots: () => ui.rowList(ch.slots.map((s, j) =>
        ui.field(editTime ? '上課時間（限標準化時間）' : FIELDS.time, ui.input(s.time, k('slot-time', { 'data-i': String(j), disabled: !editTime, placeholder: '例如 M3M4' })) + `<span class="count" data-time="${j}">${esc(timeText(normalizeTime(s.time)))}</span>`, 'm')
        + ui.field('教室', ui.input(s.room, k('slot-room', { 'data-i': String(j), 'data-suggest': 'room', disabled: !editRoom && s.from !== null })))),
      { action: 'slot', addLabel: '新增一組時間', canAdd: editTime, canDelete: editTime && ch.slots.length > 1, note: editTime ? '星期 M T W R F S U（一到日），節次 1–4、n、5–9、a–d。' : '' }),
      cap: () => ui.stack(number('cap', { disabled: ch.noCap }) + ui.check('無人數限制', ch.noCap, k('noCap')), true),
      reserve: () => number('reserve'),
      credits: () => number('credits', { inputmode: 'decimal' }),
      limit: () => long('limit'),
      note: () => long('note'),
      lang: () => ui.radios(FIELDS.lang, `lang-${i}`, LANGS.map(l => [l, l]), ch.lang, k('lang'), true) + (c.lang === '英' ? ui.hint('學校公開資料只標「英」，無法分辨目前是英語授課或條件式英語授課。') : ''),
      nameZh: () => name('nameZh'), nameEn: () => name('nameEn'),
      geTarget: () => ui.radios(FIELDS.geTarget, `target-${i}`, [...Object.keys(GE_TARGETS).map(t => [t, geTargetText(t)] as [string, string]), ['none', isNew ? '非通識課程' : '刪除通識對象']], ch.geTarget, k('geTarget'), !isNew),
      geCategory: () => (isNew ? '' : ui.warning(TEXTS.category)) + ui.field(label('geCategory'), ui.input(ch.geCategory, k('geCategory', { 'data-suggest': 'geCategory', 'aria-label': isNew ? FIELDS.geCategory : `新的${FIELDS.geCategory}` })) + (isNew ? `<span class="count">${esc(TEXTS.categoryNew)}</span>` : ui.hint('清空等於刪除。'))),
      teachers: () => list('teachers'), required: () => list('required'), specialty: () => list('specialty'),
      programs: () => list('programs') + (isNew ? '' : `<div data-programs>${programsHtml(c, ch)}</div>`),
    };
  }
  /** 學分學程在申請表上會印成什麼 */
  function programsHtml(c: Course, ch: Change): string {
    const lines = programLines(c, ch);
    return lines.length ? ui.box(`<b>申請表會列出</b>${lines.map(l => `<p>${esc(l)}</p>`).join('')}`) : '';
  }

  const cardHead = (title: string, sub: string) => `<div class="change-head"><div><h2>${title}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${ui.button('移除', { variant: 'secondary', small: true, action: 'remove' })}</div>`;

  function entryHtml(e: Entry, i: number): string {
    if (e.added) return addedHtml(e, e.added, i);
    const { course: c, change: ch, problems } = e, edit = controls(c, ch, i, false);
    const parts: string[] = [];
    const part = (f: Field, was: string[], now: string, nowLabel?: string) => { if (ch.on[f]) parts.push(ui.editBlock(FIELDS[f], was, now, nowLabel)); };

    if (ch.on.room || ch.on.time) {
      parts.push(ui.editBlock(ch.on.room && ch.on.time ? '上課時間與教室' : ch.on.time ? FIELDS.time : FIELDS.room, c.slots.map(s => `${s.time}（${timeText(s.time)}） ${s.room}`), edit.slots()));
    }
    if (ch.on.time) parts.push(`<div class="edit"><h3>時間異動確認</h3><div class="confirm">${timeHtml(c, ch, i)}</div></div>`);
    part('teachers', [c.teachers.map(t => t.zh).join('、')], edit.teachers());
    const phase = electionPhase(settings, semester(), nowMinute());
    part('cap', [c.cap ? `${c.cap} 人` : '無人數限制'], (phase && capCrosses(c, ch) ? ui.warning(`現在是${phase}期間`, TEXTS.cap) : '') + edit.cap());
    part('reserve', [`${c.reserve} 人`], edit.reserve());
    part('limit', [c.limit], edit.limit());
    part('note', [c.note], edit.note());
    part('lang', [c.lang], edit.lang());
    part('credits', [c.credits], edit.credits());
    part('nameZh', [c.nameZh], edit.nameZh());
    part('nameEn', [c.nameEn], edit.nameEn());
    part('geTarget', [geTargetText(c.geTarget)], edit.geTarget());
    part('geCategory', [c.geCategory], edit.geCategory());
    part('specialty', c.specialty, edit.specialty());
    part('programs', c.programs, edit.programs());
    for (const f of ['prereq', 'noExtra'] as const) part(f, c[f].split('\n'), ui.warning(GUIDES[f]!.title, GUIDES[f]!.text), '辦理方式');
    part('required', c.required, edit.required());
    part('stop', [c.stopped ? '已停開' : '未停開'], ui.box(TEXTS.stop.map(t => `<p>${esc(t)}</p>`).join('') + ui.defs([['必選修說明', c.required.join('、') || '無資料']]))
      + `<div class="pair">${c.teachers.map((t, j) => ui.radios(c.teachers.length > 1 ? `教師專兼別：${t.zh}` : '教師專兼別', `staff-${i}-${j}`, entriesOf(CONFIRM.stopStaff), ch.stopStaff[j], { 'data-k': 'stopStaff', 'data-i': String(j) })).join('')}
        ${ui.radios('課程屬性', `level-${i}`, entriesOf(CONFIRM.stopLevel), ch.stopLevel, { 'data-k': 'stopLevel' })}${ui.radios('課程必選別', `need-${i}`, entriesOf(CONFIRM.stopNeed), ch.stopNeed, { 'data-k': 'stopNeed' })}</div>`
      + ui.stack(`<p>${esc(TEXTS.stopNotify)}</p>${ui.radios('通知修課學生的情形', `stop-${i}`, entriesOf(CONFIRM.stopNotice), ch.stopNotice, { 'data-k': 'stopNotice' })}`)
      + (ch.stopNotice === 'told' ? ui.field('目前修課人數', ui.input(ch.stopCount, { 'data-k': 'stopCount', inputmode: 'numeric' }), 's') : '')
      + ui.field('停開理由', ui.textarea(ch.stopReason, { 'data-k': 'stopReason', rows: '2' })), '停開資料');

    return `${cardHead(`<span class="code">${esc(c.code)}</span> ${esc(c.nameZh)}`, summary(c))}
      ${c.stopped ? ui.warning('這門課已標示停開', '請確認是否仍要申請異動。') : ''}
      ${ui.picks('異動項目', Object.entries(FIELDS), (Object.keys(FIELDS) as Field[]).filter(f => ch.on[f]), { 'data-k': 'on' })}
      <div data-problems>${problemsHtml(problems)}</div>
      ${parts.join('')}`;
  }

  /** 科號完整但查不到開課單位；還在打的時候不算 */
  const unknownDept = (a: Added) => !!fullCode(a.code) && !addedUnit(a);
  const deptNote = (a: Added) => (unknownDept(a) ? ui.fieldError('找不到這個代碼') : ui.fieldNote('1–4 碼英文'));
  /** 組合出來的完整科號和開課單位，邊打邊更新；查不到單位時就地填 */
  function codeHtml(a: Added): string {
    const code = fullCode(a.code), unit = addedUnit(a);
    const items: [string, string][] = [];
    if (code) items.push(['完整科號', code]);
    if (unit) items.push(['開課單位（依代碼帶入）', unit]);
    return ui.stack((items.length ? ui.summary(items) : '')
      + (unknownDept(a) ? ui.field('開課單位', ui.input(a.unit, { 'data-a': 'unit' }) + ui.fieldNote('請確認代碼；若是新代碼，請自行填寫單位。'), '', true) : ''));
  }

  /** 增開課程的填寫畫面；data-a 是 Added 的欄位，data-m 是哪一個課委會 */
  function addedHtml({ course: c, change: ch, problems, open }: Entry, a: Added, i: number): string {
    const filledText = (x: string) => !!x.trim();
    const fold = (key: string, title: string, control: () => string, filled: boolean, sub?: string) => ui.fold(title, open?.has(key) ? control() : '', { key, open: !!open?.has(key), filled, sub });
    const edit = controls(c, ch, i, true);
    const meeting = (who: 'dept' | 'college', label: string) => {
      const m = a[who], at = (key: keyof Meeting) => ({ 'data-m': who, 'data-a': key });
      return ui.stack(`<b>${label}</b>${ui.formRow(ui.field('學年度', ui.input(m.year, { ...at('year'), inputmode: 'numeric', placeholder: '例如 115' }), 's'), ui.radios('學期', `${who}-${i}`, entriesOf(CONFIRM.terms), m.term, at('term')), ui.field('第幾次', ui.input(m.no, { ...at('no'), inputmode: 'numeric' }), 's'))}`, true);
    };
    return `${cardHead('增開課程', '標示「必填」的都要填；其他欄位沒填就不列在申請表。')}
      <div data-problems>${problemsHtml(problems)}</div>
      ${ui.formBlock('課程性質', ui.radios('課程性質', `nature-${i}`, entriesOf(CONFIRM.nature), a.nature, { 'data-a': 'nature' }, true)
        + (a.nature === 'first' ? `<div class="confirm"><b>首次開設新課，請填寫課委會通過的紀錄</b><div class="pair">${meeting('dept', '系(班)課委會')}${meeting('college', '院課委會')}</div>${ui.check('院課委會通過紀錄擬補送', a.later, { 'data-a': 'later' })}</div>` : ''), true)}
      ${ui.formBlock('科號與開課單位', ui.formRow(
        ui.field('學年期', ui.input(a.code.sem, { disabled: true }) + ui.fieldNote('自動帶入'), 's'),
        ui.field('代碼', ui.input(a.code.dept, { 'data-a': 'dept', maxlength: '4', autocapitalize: 'characters', spellcheck: 'false', 'aria-invalid': unknownDept(a) ? 'true' : undefined }) + `<span class="count" data-dept-note>${deptNote(a)}</span>`, 's'),
        ui.field('科號', ui.input(a.code.no, { 'data-a': 'no', maxlength: '4', inputmode: 'numeric' }) + ui.fieldNote('4 碼數字'), 's'),
        ui.field('組別', ui.input(a.code.group, { 'data-a': 'group', maxlength: '2', inputmode: 'numeric' }) + ui.fieldNote('2 碼，預設 00'), 's'),
        `<div class="grow" data-code>${codeHtml(a)}</div>`), true)}
      ${ui.formBlock('課程名稱', ui.formRow(edit.nameZh(), edit.nameEn()))}
      ${ui.formBlock('學分與人數', ui.formRow(edit.credits(), edit.cap(), edit.reserve()))}
      ${ui.formBlock('上課時間、教室與教師', `<div class="split">${edit.slots()}${edit.teachers()}</div>`)}
      ${ui.formBlock(FIELDS.lang, edit.lang(), true)}
      ${ui.formBlock('選填項目', [
        fold('required', `${FIELDS.required}(可下拉選擇欲加入之科系班別)`, edit.required, ch.required.some(filledText)),
        fold('notes', '限制條件與備註', () => ui.formRow(edit.limit(), edit.note()), filledText(ch.limit + ch.note)),
        fold('specialty', FIELDS.specialty, edit.specialty, ch.specialty.some(filledText)),
        fold('programs', FIELDS.programs, edit.programs, ch.programs.some(filledText)),
        fold('ge', '通識', () => edit.geTarget() + (isGe(ch) ? edit.geCategory() : ''), !!ch.geTarget, '通識對象與類別'),
      ].join(''))}
      ${ui.hint(`擋修說明：${esc(GUIDES.prereq!.title)}。不可加簽說明：${esc(GUIDES.noExtra!.text)}`)}`;
  }

  function sheetHtml(s: Sheet, day: string): string {
    const lines = (a: string[]) => a.map(x => `<p>${esc(x)}</p>`).join('');
    const after = (it: Item) => `<td class="after">${lines(it.after)}${it.note ? `<p class="small">${esc(it.note)}</p>` : ''}</td>`;
    const extraPart = (list: { label: string; text: string }[], cls: string) => (list.length ? `<div class="${cls}">${list.map(x => `<p><b>${esc(x.label)}</b>：${esc(x.text)}</p>`).join('')}</div>` : '');
    const courseCell = (c: Course) => `<p class="code">${esc(c.code)}</p><p>${esc(c.nameZh)}</p>`;
    const phase = electionPhase(settings, semester(), nowMinute());
    const body = s.added
      ? `<tbody>${addedItems(s.list[0].change, s.added).map(it => `<tr><td>${esc(it.label)}</td>${after(it)}</tr>`).join('')}</tbody>`
      : s.list.map(({ course: c, change: ch }) => {
        const items = changeItems(c, ch), extra = extraLines(c, ch, day, phase);
        const first = `<td class="course" rowspan="${items.length + (extra.length ? 1 : 0)}">${courseCell(c)}</td>`;
        return `<tbody>${items.map((it, i) => `<tr>${i ? '' : first}<td>${it.before.length > 1 ? `<p>${esc(it.label)}：</p>${lines(it.before)}` : lines([`${it.label}：${it.before[0]}`])}</td>${after(it)}</tr>`).join('')}
          ${extra.length ? `<tr><td class="extra" colspan="2">${extraPart(extra.filter(x => x.auto), 'auto')}${extraPart(extra.filter(x => !x.auto), 'chosen')}</td></tr>` : ''}</tbody>`;
      }).join('');
    const [widths, heads] = s.added ? [[27, 73], ['欄位', '內容']] : [[33, 23.5, 43.5], ['科號／課名', '原始資料', '擬異動內容']];
    const cols = (w: number[]) => `<colgroup>${w.map(x => `<col style="width:${x}%">`).join('')}</colgroup>`;
    // 停開：一門課一個表格，左欄是項目、右欄是內容
    const tables = s.kind === 'stop'
      ? s.list.map(({ course: c, change: ch }) => `<table class="stop">${cols([18, 82])}<tbody>${stopRows(c, ch).map(x => `<tr${x.strong ? ' class="strong"' : ''}><td>${esc(x.label)}</td><td>${lines(x.text.split('\n'))}</td></tr>`).join('')}</tbody></table>`).join('')
      : `<table>${cols(widths)}<thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead>${body}</table>`;
    const terms = [...new Set(s.list.map(e => semesterLabel(e.course.code.slice(0, 5))))];
    return `<article class="sheet"><h1>${esc(terms.join('、'))}${SHEET_TITLES[s.kind]}</h1>
      <p class="unit">開課單位：${esc(sheetUnit(s))}</p>
      ${s.added ? '' : `<p class="fetched">課程資料擷取時間：${rocTime(fetchedAt)}</p>`}
      ${tables}
      <div class="notes">${sheetNotes(s).map(x => `<p>${x.label ? `<b>${esc(x.label)}</b>：` : ''}${esc(x.text)}</p>`).join('')}</div>
      <div class="sign"><div>${SIGNERS[s.kind].map(x => `<span>${esc(x)}：<i></i></span>`).join('')}</div>
      <div><span>單位聯絡人：<i>${esc(form.contact)}</i></span><span>分機：<i>${esc(form.ext)}</i></span><span>送件日期：${rocDate(day)}</span></div>
      <footer>${lines([...TEXTS.contact, ...(s.added ? [TEXTS.added] : [])])}<p class="receive"><span>課務組受理：<i></i></span><span>日期：<i></i></span></p></footer></div></article>`;
  }

  function check(e: Entry, day: string): Problem[] {
    if (!e.added) return validate(e.course, e.change, day);
    const out = validateAdded(e.change, e.added);
    if (unknownDept(e.added) && !e.added.unit.trim() && !unitEdited) out.push({ text: '查不到代碼的開課單位，請確認代碼或填寫開課單位。', at: '[data-a="unit"]', note: '請填寫開課單位' });
    return out;
  }

  function make() {
    if (!entries.length) return renderNote('請先加入要異動的課程。');
    const day = today();
    entries.forEach((e, i) => { e.problems = check(e, day); renderEntry(i); });
    const wrong = entries.findIndex(e => e.problems.length);
    if (wrong >= 0) {
      renderNote();
      const box = $(`[data-entry="${wrong}"] .problems`);
      box.focus({ preventScroll: true });
      box.scrollIntoView({ block: 'center' });
      return;
    }
    sheets = splitSheets(entries);
    if (!sheets.every(sheetUnit)) {
      renderNote('請填寫開課單位。');
      const unit = $('[data-form="unit"]');
      unit.setAttribute('aria-invalid', 'true');
      unit.focus();
      return;
    }
    renderNote();
    const many = sheets.length > 1;
    $('#change-preview-top').innerHTML = (many ? ui.message(`共 ${sheets.length} 張申請表，簽章不同，請分開送件。`) : '')
      + ui.actions(ui.button(many ? '全部列印' : '列印或存成 PDF', { action: 'print' }), ui.button('返回修改', { variant: 'secondary', action: 'back' }));
    sheet.innerHTML = sheets.map((s, i) => `<section class="sheet-item">${many ? `<div class="sheet-bar"><h2>${i + 1}. ${esc(sheetName(s))}</h2>${ui.button('列印這一張', { variant: 'secondary', small: true, action: 'print-one', data: { i: String(i) } })}</div>` : ''}${sheetHtml(s, day)}</section>`).join('');
    setPreview(true);
  }

  function setPreview(on: boolean) {
    previewing = on;
    $('#change-body').hidden = on;
    $('#change-preview').hidden = !on;
    syncSheet();
    scrollTo(0, 0);
  }
  function syncSheet() {
    sheet.hidden = !(visible && previewing);
    document.body.classList.toggle('sheet-open', !sheet.hidden);
  }

  let sheets: Sheet[] = [];
  /** 申請表名稱；一門課一張的加上課名 */
  const sheetName = (s: Sheet) => SHEET_TITLES[s.kind] + (s.kind === 'time' ? ` ${s.list[0].course.nameZh}` : s.added ? ` ${s.list[0].change.nameZh.trim()}` : '');

  /** 列印全部或其中一張；檔名（另存 PDF 的預設檔名）取自頁面標題 */
  function print(only = -1) {
    const title = document.title, one = only >= 0 ? sheets[only] : sheets.length === 1 ? sheets[0] : null;
    document.title = [one ? sheetName(one) : '課程異動申請單', one ? sheetUnit(one) : form.unit.trim(), today().replace(/-/g, '')].map(x => x.replace(/[\\/:*?"<>|\s]+/g, '_')).join('_');
    sheet.querySelectorAll('.sheet-item').forEach((el, i) => el.classList.toggle('only', i === only));
    document.body.classList.toggle('print-one', only >= 0);
    // 一次印好幾張時不印頁碼，否則不同申請表會連在一起編號
    document.body.classList.toggle('print-many', !one);
    addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  }
  sheet.addEventListener('click', ev => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-action="print-one"]');
    if (b) print(Number(b.dataset.i));
  });
  attachSuggest(root, () => suggest);

  root.addEventListener('click', ev => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    if (!b) return;
    const at = Number(b.closest<HTMLElement>('[data-entry]')?.dataset.entry ?? -1), i = Number(b.dataset.i), ch = entries[at]?.change;
    if (['add', 'add-new', 'make'].includes(b.dataset.action!)) removed = null;
    switch (b.dataset.action) {
      case 'reload': void load(); break;
      case 'add': {
        const c = courses.find(x => x.code === b.dataset.code);
        if (c && !entries.some(e => e.course === c)) entries.push({ course: c, change: newChange(c), problems: [] });
        renderResults(); renderList();
        break;
      }
      case 'add-new': {
        entries.push({ ...newAdded(semester()), problems: [] });
        renderList();
        const card = $(`[data-entry="${entries.length - 1}"]`);
        card.scrollIntoView({ block: 'start' });
        card.querySelector('input')!.focus({ preventScroll: true });
        break;
      }
      case 'remove':
        removed = { entry: entries.splice(at, 1)[0], at };
        renderResults(); renderList();
        $('[data-action="undo"]').focus();
        break;
      case 'undo':
        if (!removed) break;
        entries.splice(removed.at, 0, removed.entry);
        { const back = removed.at; removed = null; renderResults(); renderList(); $(`[data-entry="${back}"] [data-action="remove"]`).focus(); }
        break;
      case 'jump': {
        const to = entries[at].problems[i]?.at, el = to && $(`[data-entry="${at}"]`).querySelector<HTMLElement>(to);
        if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }); }
        break;
      }
      case 'fold': {
        const open = entries[at].open ??= new Set(), key = b.dataset.i!, on = !open.delete(key);
        if (on) open.add(key);
        renderEntry(at);
        const row = $(`[data-entry="${at}"] [data-action="fold"][data-i="${key}"]`);
        (on ? row.closest('.fold')!.querySelector<HTMLElement>('input, textarea') : row)?.focus();
        break;
      }
      case 'slot-add': ch.slots.push({ room: '', time: '', from: null }); renderEntry(at); break;
      case 'slot-del': ch.slots.splice(i, 1); renderEntry(at); break;
      case 'list-add': ch[b.dataset.list as ListField].push(''); renderEntry(at); break;
      case 'list-del': ch[b.dataset.list as ListField].splice(i, 1); renderEntry(at); break;
      case 'make': make(); break;
      case 'back': setPreview(false); break;
      case 'print': print(); break;
    }
  });

  // 打字時只更新資料與字數，不重畫（重畫會打斷中文輸入）
  root.addEventListener('input', ev => {
    const card = (ev.target as HTMLElement).closest<HTMLElement>('[data-entry]'), entry = entries[Number(card?.dataset.entry ?? -1)];
    if (card) unmark(card); // 先拿掉舊的標示，再更新資料（字數、代碼查詢會改同一個位置）
    onInput(ev);
    if ((ev.target as HTMLElement).id !== 'change-q') renderBar();
    // 檢查過有問題的課程，邊改邊更新紅字說明
    if (!card || !entry?.problems.length) return;
    entry.problems = check(entry, today());
    unmark(card);
    mark(card, entry.problems);
    card.querySelector('[data-problems]')!.innerHTML = problemsHtml(entry.problems);
    if (entries.every(e => !e.problems.length)) renderNote();
  });
  /** 增開課程才有的欄位 */
  function onAdded(a: Added, el: HTMLInputElement, at: number, composing: boolean) {
    const key = el.dataset.a!, who = el.dataset.m as 'dept' | 'college' | undefined;
    if (who) (a[who] as Record<string, string>)[key] = el.value;
    else if (key === 'later') a.later = el.checked;
    else if (key === 'dept' || key === 'no' || key === 'group') {
      const v = a.code[key] = codePart(el.value), caret = el.selectionStart;
      if (!composing && el.value !== v) { el.value = v; el.setSelectionRange(caret, caret); }
      const card = el.closest('[data-entry]')!, dept = card.querySelector('[data-a="dept"]')!;
      card.querySelector('[data-code]')!.innerHTML = codeHtml(a);
      card.querySelector('[data-dept-note]')!.innerHTML = deptNote(a);
      if (unknownDept(a)) dept.setAttribute('aria-invalid', 'true'); else dept.removeAttribute('aria-invalid');
      fillUnit();
    } else if (key === 'unit') { a.unit = el.value; fillUnit(); }
    else (a as unknown as Record<string, string>)[key] = el.value;
    if (key === 'nature') renderEntry(at);
  }
  function onInput(ev: Event) {
    const el = ev.target as HTMLInputElement;
    if (el.id === 'change-q') { query = el.value; renderResults(); return; }
    if (el.dataset.form) { form[el.dataset.form as keyof typeof form] = el.value; if (el.dataset.form === 'unit') { unitEdited = !!el.value.trim(); unitNote(); el.removeAttribute('aria-invalid'); renderNote(); } return; }
    const at = Number(el.closest<HTMLElement>('[data-entry]')?.dataset.entry ?? -1), entry = entries[at], key = el.dataset.k;
    if (entry?.added && el.dataset.a) return onAdded(entry.added, el, at, (ev as InputEvent).isComposing);
    if (!entry || !key) return;
    const ch = entry.change, i = Number(el.dataset.i);
    switch (key) {
      case 'on': toggleField(entry.course, ch, el.dataset.i as Field, el.checked); entry.problems = []; renderEntry(at); if (entries.every(e => !e.problems.length)) renderNote(); return;
      case 'noCap': ch.noCap = el.checked; renderEntry(at); return;
      case 'stopNotice': ch.stopNotice = el.value as Change['stopNotice']; if (ch.stopNotice !== 'told') ch.stopCount = ''; renderEntry(at); return;
      case 'geTarget': ch.geTarget = el.value; if (entry.added && !isGe(ch)) ch.geCategory = ''; if (entry.added) renderEntry(at); return;
      case 'clash': ch.clash = el.value as Change['clash']; renderEntry(at); return;
      case 'majors': toggleMajor(ch, el.dataset.i as Change['majors'][number], el.checked); renderEntry(at); return;
      case 'checks': case 'attach': {
        const list = ch[key] as string[], v = el.dataset.i!;
        if (el.checked) list.push(v); else list.splice(list.indexOf(v), 1);
        return;
      }
      case 'slot-time':
        ch.slots[i].time = el.value;
        el.closest('[data-entry]')!.querySelector(`[data-time="${i}"]`)!.textContent = timeText(normalizeTime(el.value));
        return;
      case 'stopStaff': ch.stopStaff[i] = el.value as Change['stopStaff'][number]; return;
      case 'slot-room': ch.slots[i].room = el.value; return;
      case 'teachers': case 'required': case 'specialty': case 'programs': ch[key][i] = el.value;
        if (key === 'programs' && !entry.added) el.closest('.now')!.querySelector('[data-programs]')!.innerHTML = programsHtml(entry.course, ch);
        return;
      default: (ch as unknown as Record<string, string>)[key] = el.value; // 其餘都是單一文字或單選值
    }
    const max = Number(el.dataset.max), count = el.parentElement?.querySelector('.count');
    if (max && count) { count.textContent = ui.counterText(halfWidth(el.value), max, el.dataset.over ?? ''); count.classList.toggle('over', halfWidth(el.value) > max); }
  }

  addEventListener('beforeunload', e => { if (entries.length) e.preventDefault(); });

  return {
    /** 切到或離開這個頁籤；第一次切進來時才下載課程資料 */
    setVisible(on: boolean) {
      visible = on;
      root.hidden = !on;
      syncSheet();
      if (on && state === 'idle') void load();
    },
  };
}
