// 課程異動申請單（上傳頁的頁籤）：選課 → 勾選並填寫異動項目 → 檢查 → 產生 A4 申請單，用瀏覽器列印或另存 PDF。
// 填寫內容只留在這個分頁，不會送出或儲存。資料解析與檢查規則在 src/course-change.ts。
import * as ui from './admin-ui.ts';
import { esc } from './admin-ui.ts';
import { deptOf } from './catalog.ts';
import { semesterLabel } from './semester.ts';
import {
  COURSE_DATA_URL, CONFIRM, FIELDS, LANGS, LIST_FIELDS, MAX_LENGTH, NO_EXTRA, TEXTS, changeItems, deptsOf, extraLines, halfWidth, needsClash, newChange,
  normalizeTime, otherTerms, parseCourses, requiredBy, searchCourses, sheetNotes, signers, timeText, toggleField, toggleMajor, validate,
  type Change, type Course, type Field, type ListField, type Problem,
} from './course-change.ts';
import { SETTINGS_URL, deadlinesFor, electionPhase, parseSettings } from './change-settings.ts';
import { mountSettings, type SettingsStore } from './admin-change-settings.ts';

type Entry = { course: Course; change: Change; problems: Problem[] };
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
const summary = (c: Course) => [c.teachers.map(t => t.zh).join('、'), c.slots.map(s => `${s.time} ${s.room}`).join('、')].filter(Boolean).join('｜');

/** store 只有後台會給，有給時顯示「時間異動期限」的設定 */
export function createChangeForm(root: HTMLElement, sheet: HTMLElement, store?: SettingsStore) {
  let courses: Course[] = [];
  let depts: Record<string, string> = {};
  let settings = parseSettings(null);
  let fetchedAt = new Date();
  const entries: Entry[] = [];
  const form = { unit: '', contact: '', ext: '' };
  /** 使用者改過開課單位之後，不再依第一門課自動帶入 */
  let unitEdited = false;
  let query = '';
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

  const head = () => `<div class="top"><div><h1>課程異動申請單</h1><p class="lead">選課後只填要異動的項目，再產生 A4 申請單列印或存成 PDF。填寫內容不會儲存，離開或重新整理後就會清空。</p></div></div>`;

  function mount() {
    const distinct = (of: (c: Course) => string[]) => [...new Set(courses.flatMap(of))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    const rooms = distinct(c => c.slots.map(s => s.room)), teachers = distinct(c => c.teachers.map(t => t.zh));
    root.innerHTML = `${head()}
      <div id="change-body">
        ${store ? '<div id="change-settings"></div>' : ''}
        <section class="panel"><h2>選擇課程</h2>
          ${ui.field('科號、課名、教師或教室', ui.input(query, { id: 'change-q', type: 'text', placeholder: '例如 CS 135500、微積分、王小明' }))}
          <div id="change-results" aria-live="polite"></div>
          ${ui.hint(`學校公開課程資料，共 ${courses.length.toLocaleString('en-US')} 門，${rocTime(fetchedAt)} 擷取。學校每天更新一次。`)}
        </section>
        <div class="change-list" id="change-list"></div>
        <section class="panel"><h2>申請單資料</h2>
          <div class="fields">
            ${ui.field('開課單位', ui.input(form.unit, { 'data-form': 'unit' }))}
            ${ui.field('單位聯絡人', ui.input(form.contact, { 'data-form': 'contact' }))}
            ${ui.field('分機', ui.input(form.ext, { 'data-form': 'ext', inputmode: 'numeric' }))}
          </div>
          ${ui.hint('聯絡人和分機可以先空著，列印後手寫。送件日期會自動帶入產生當天的日期。')}
          <div id="change-msg"></div>
          ${ui.actions(ui.button('產生申請單', { action: 'make' }))}
        </section>
        ${ui.datalist('change-rooms', rooms)}${ui.datalist('change-teachers', teachers)}
        ${(['geTarget', 'geCategory'] as const).map(f => ui.datalist(`change-${f}`, distinct(c => [c[f]]))).join('')}
        ${(['required', 'specialty', 'programs'] as const).map(f => ui.datalist(`change-${f}`, distinct(c => c[f]))).join('')}
      </div>
      <div id="change-preview" hidden>${ui.actions(ui.button('列印或存成 PDF', { action: 'print' }), ui.button('返回修改', { variant: 'secondary', action: 'back' }))}
        ${ui.hint('要存成 PDF 時，在列印視窗的「目的地」選「另存為 PDF」。課程較多時會自動換頁。')}</div>`;
    if (store) mountSettings($('#change-settings'), courses[0].code.slice(0, 5), settings, store, s => { settings = s; entries.forEach((_, i) => renderEntry(i)); }, iso => rocTime(new Date(iso)));
    renderResults();
    renderList();
  }

  function renderResults() {
    const found = searchCourses(courses, query);
    const added = new Set(entries.map(e => e.course.code));
    $('#change-results').innerHTML = !query.trim() ? ''
      : !found.length ? ui.hint('找不到符合的課程。')
        : `<ul class="results">${found.slice(0, MAX_RESULTS).map(c => `<li><span class="c"><span class="code">${esc(c.code)}</span> <b>${esc(c.nameZh)}</b>${c.stopped ? '（已停開）' : ''}<small>${esc(summary(c))}</small></span>${ui.button(added.has(c.code) ? '已加入' : '加入', { small: true, variant: 'secondary', action: 'add', disabled: added.has(c.code), ariaLabel: `${added.has(c.code) ? '已加入' : '加入'} ${c.nameZh}`, data: { code: c.code } })}</li>`).join('')}</ul>`
          + (found.length > MAX_RESULTS ? ui.hint(`共 ${found.length} 門，只列出前 ${MAX_RESULTS} 門，請輸入更完整的關鍵字。`) : '');
  }

  function renderList() {
    if (!unitEdited) {
      form.unit = entries.length ? depts[deptOf(entries[0].course.code)] ?? '' : '';
      $<HTMLInputElement>('[data-form="unit"]').value = form.unit;
    }
    $('#change-list').innerHTML = entries.length ? entries.map((e, i) => `<section class="panel" data-entry="${i}">${entryHtml(e, i)}</section>`).join('')
      : `<section class="panel">${ui.hint('還沒有加入課程。先在上方搜尋，再按「加入」。')}</section>`;
    renderNote();
  }

  /** 重畫一張課程卡片，並把焦點留在原本的欄位 */
  function renderEntry(i: number) {
    const el = $(`[data-entry="${i}"]`);
    const focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-entry] [data-k]')?.dataset;
    el.innerHTML = entryHtml(entries[i], i);
    if (focus) [...el.querySelectorAll<HTMLInputElement>('[data-k]')].find(x => x.dataset.k === focus.k && x.dataset.i === focus.i && (x.type !== 'radio' || x.checked))?.focus();
  }

  /** 不同系所代碼的課放在同一張時提醒（只提醒，不擋） */
  function renderNote(error = '') {
    const codes = deptsOf(entries.map(e => e.course));
    $('#change-msg').innerHTML = (error ? ui.message(error, 'error') : '')
      + (codes.length > 1 ? ui.warning('這張申請單有不同單位的課', `目前包含 ${codes.map(c => depts[c] ?? c).join('、')}。請確認是否要分開送件。`) : '');
  }

  const problemsHtml = (problems: Problem[]) => (problems.length ? ui.problems('請先修正', problems.map(p => p.text)) : '');

  /** 時間異動要另外確認的事項：依必選修說明有沒有列入科系必修，分成兩種 */
  function timeHtml(c: Course, ch: Change, i: number): string {
    const k = (key: string) => ({ 'data-k': key });
    const deadlines = deadlinesFor(settings, c.code.slice(0, 5)), required = requiredBy(c);
    const entriesOf = <K extends string>(o: Record<K, string>) => Object.entries(o) as [K, string][];
    return (deadlines.length ? `<b>時間異動期限</b>${ui.defs(deadlines)}` : '')
      + ui.defs([['必選修說明', c.required.join('、') || '無資料'], ['第一二專長對應', c.specialty.join('、') || '無資料']])
      + (required.length
        ? `<b>這門課列為必修：${esc(required.join('、'))}</b>${ui.defs([['申請流程', TEXTS.flow], ['提出日期', TEXTS.flowDate]])}
          <div class="pair">
            ${ui.checkGroup('專長必修', entriesOf(CONFIRM.majors), ch.majors, k('majors'))}
            ${ui.radios('開課學期', `move-${i}`, [['', '不異動'], ...otherTerms(c).map(([t, label]) => [t, `改為${label}`] as [string, string])], ch.moveTo, k('moveTo'))}
            <div>${ui.field('適用學期（學年度）', ui.input(ch.applyYear, { ...k('applyYear'), inputmode: 'numeric' }))}${ui.radios('開始適用的學期', `apply-${i}`, entriesOf(CONFIRM.terms), ch.applyTerm, k('applyTerm'))}</div>
            ${ui.checkGroup('應檢附資料', entriesOf(CONFIRM.attach), ch.attach, k('attach'))}
          </div>
          ${ui.checkGroup('增列衝堂檢核', entriesOf(CONFIRM.checks), ch.checks, k('checks'))}
          ${ui.hint(`可利用此網頁確認：${ui.link(TEXTS.clashPage, TEXTS.clashPage, { external: true })}`)}
          ${ui.field('異動原因說明', ui.textarea(ch.reason, { ...k('reason'), rows: '2' }))}`
        : ui.radios('課程屬性', `kind-${i}`, entriesOf(CONFIRM.kind), ch.kind, k('kind')))
      + ui.radios('學生通知情形', `notice-${i}`, entriesOf(CONFIRM.notice), ch.notice, k('notice'))
      + (needsClash(today()) ? ui.radios('衝堂與協調情形', `clash-${i}`, entriesOf(CONFIRM.clash), ch.clash, k('clash')) + (ch.clash === 'settled' ? ui.field('協調情形說明', ui.input(ch.clashNote, k('clashNote'))) : '') : '');
  }

  function entryHtml({ course: c, change: ch, problems }: Entry, i: number): string {
    const k = (key: string, extra: Record<string, string | boolean | undefined> = {}) => ({ 'data-k': key, ...extra });
    const long = (key: 'limit' | 'note') => ui.textarea(ch[key], k(key, { 'aria-label': FIELDS[key], 'data-max': String(MAX_LENGTH[key]), 'data-over': OVER_FIELD })) + ui.counter(halfWidth(ch[key]), MAX_LENGTH[key], OVER_FIELD);
    const number = (key: 'cap' | 'reserve' | 'credits', a: Record<string, string | boolean> = {}) => ui.input(ch[key], k(key, { inputmode: 'numeric', 'aria-label': `新的${FIELDS[key]}`, ...a }));
    /** 多筆的欄位（教師、必選修、專長、學分學程）用同一種清單 */
    const list = (f: ListField) => ui.editBlock(FIELDS[f], f === 'teachers' ? [c.teachers.map(t => t.zh).join('、')] : c[f],
      ui.rowList(ch[f].map((v, j) => ui.input(v, k(f, { 'data-i': String(j), list: `change-${f}`, 'aria-label': `${FIELDS[f]} ${j + 1}` }))),
        { action: 'list', data: { list: f }, addLabel: f === 'teachers' ? '新增教師' : '新增一筆', canDelete: f !== 'teachers' || ch[f].length > 1 }));
    const parts: string[] = [];

    if (ch.on.room || ch.on.time) {
      const rows = ch.slots.map((s, j) => ui.field(ch.on.time ? '新時間（限標準化時間）' : FIELDS.time, ui.input(s.time, k('slot-time', { 'data-i': String(j), disabled: !ch.on.time, placeholder: '例如 M3M4' })) + `<span class="count" data-time="${j}">${esc(timeText(normalizeTime(s.time)))}</span>`)
        + ui.field('教室', ui.input(s.room, k('slot-room', { 'data-i': String(j), disabled: !ch.on.room && s.from !== null, list: 'change-rooms' }))));
      parts.push(ui.editBlock(ch.on.room && ch.on.time ? '上課時間與教室' : ch.on.time ? FIELDS.time : FIELDS.room, c.slots.map(s => `${s.time}（${timeText(s.time)}） ${s.room}`),
        ui.rowList(rows, { action: 'slot', addLabel: '新增一組時間', canAdd: !!ch.on.time, canDelete: !!ch.on.time && rows.length > 1, note: ch.on.time ? '星期 M T W R F S U（一到日），節次 1–4、n、5–9、a–d。' : '' })));
    }
    if (ch.on.time) parts.push(`<div class="edit"><h3>時間異動確認</h3><div class="confirm">${timeHtml(c, ch, i)}</div></div>`);
    if (ch.on.teachers) parts.push(list('teachers'));
    if (ch.on.cap) {
      const phase = electionPhase(settings, c.code.slice(0, 5), nowMinute());
      parts.push(ui.editBlock(FIELDS.cap, [c.cap ? `${c.cap} 人` : '無人數限制'], (phase ? ui.warning(`現在是${phase}期間`, TEXTS.cap) : ui.hint(esc(TEXTS.cap)))
        + number('cap', { disabled: ch.noCap }) + ui.check('無人數限制', ch.noCap, k('noCap'))));
    }
    if (ch.on.reserve) parts.push(ui.editBlock(FIELDS.reserve, [`${c.reserve} 人`], number('reserve')));
    if (ch.on.limit) parts.push(ui.editBlock(FIELDS.limit, [c.limit], long('limit')));
    if (ch.on.note) parts.push(ui.editBlock(FIELDS.note, [c.note], long('note')));
    if (ch.on.lang) parts.push(ui.editBlock(FIELDS.lang, [c.lang], ui.radios('改為', `lang-${i}`, LANGS.map(l => [l, l]), ch.lang, k('lang')) + (c.lang === '英' ? ui.hint('學校公開資料只標「英」，無法分辨目前是英語授課或條件式英語授課。') : '')));
    if (ch.on.credits) parts.push(ui.editBlock(FIELDS.credits, [c.credits], number('credits', { inputmode: 'decimal' })));
    if (ch.on.name) {
      parts.push(ui.editBlock(FIELDS.name, [c.nameZh, c.nameEn], (['nameZh', 'nameEn'] as const).map(key =>
        ui.field(key === 'nameZh' ? '中文課名' : '英文課名', ui.input(ch[key], k(key, { 'data-max': String(MAX_LENGTH[key]), 'data-over': OVER_NAME })) + ui.counter(halfWidth(ch[key]), MAX_LENGTH[key], OVER_NAME))
        + ui.hint(esc(TEXTS[key]))).join('')));
    }
    for (const f of ['geTarget', 'geCategory'] as const) if (ch.on[f]) parts.push(ui.editBlock(FIELDS[f], [c[f]], ui.input(ch[f], k(f, { list: `change-${f}`, 'aria-label': `新的${FIELDS[f]}` })) + ui.hint('清空等於刪除。')));
    for (const f of LIST_FIELDS) if (f !== 'teachers' && f !== 'required' && ch.on[f]) parts.push(list(f));
    if (ch.on.prereq) parts.push(ui.editBlock(FIELDS.prereq, c.prereq.split('\n'), ui.textarea(ch.prereq, k('prereq', { 'aria-label': FIELDS.prereq, rows: String(Math.min(12, Math.max(4, ch.prereq.split('\n').length))) })) + ui.hint('清空等於刪除。')));
    if (ch.on.noExtra) parts.push(ui.editBlock(FIELDS.noExtra, [c.noExtra], ui.radios('改為', `extra-${i}`, [['yes', NO_EXTRA], ['no', '刪除說明，可加簽']], ch.noExtra, k('noExtra'))));
    if (ch.on.required) parts.push(list('required'));
    if (ch.on.stop) {
      parts.push(ui.editBlock(FIELDS.stop, [c.stopped ? '已停開' : '未停開'], ui.box(TEXTS.stop.map(t => `<p>${esc(t)}</p>`).join('') + ui.defs([['必選修說明', c.required.join('、') || '無資料']]))
        + ui.field('停開理由', ui.textarea(ch.stopReason, k('stopReason', { rows: '2' })))));
    }

    return `<div class="change-head"><div><h2><span class="code">${esc(c.code)}</span> ${esc(c.nameZh)}</h2><p>${esc(summary(c))}</p></div>${ui.button('移除', { variant: 'secondary', small: true, action: 'remove' })}</div>
      ${c.stopped ? ui.warning('這門課已標示停開', '請確認是否仍要申請異動。') : ''}
      ${ui.checkGroup('異動項目', Object.entries(FIELDS), (Object.keys(FIELDS) as Field[]).filter(f => ch.on[f]), k('on'), 'picks')}
      <div data-problems>${problemsHtml(problems)}</div>
      ${parts.join('')}`;
  }

  function sheetHtml(day: string): string {
    const filled = entries.map(({ course, change }) => ({ course, change }));
    const lines = (a: string[]) => a.map(x => `<p>${esc(x)}</p>`).join('');
    const body = entries.map(({ course: c, change: ch }) => {
      const items = changeItems(c, ch), confirm = extraLines(c, ch, day);
      const first = `<td rowspan="${items.length + (confirm.length ? 1 : 0)}"><p class="code">${esc(c.code)}</p><p>${esc(c.nameZh)}</p></td>`;
      return `<tbody>${items.map((it, i) => `<tr>${i ? '' : first}<td>${it.before.length > 1 ? `<p>${esc(it.label)}：</p>${lines(it.before)}` : lines([`${it.label}：${it.before[0]}`])}</td><td class="after">${lines(it.after)}</td></tr>`).join('')}
        ${confirm.length ? `<tr><td class="extra" colspan="2">${confirm.map(x => `<p><b>${esc(x.label)}</b>：${esc(x.text)}</p>`).join('')}</td></tr>` : ''}</tbody>`;
    }).join('');
    const terms = [...new Set(entries.map(e => semesterLabel(e.course.code.slice(0, 5))))];
    return `<article class="sheet"><h1>${esc(terms.join('、'))}課程異動申請單</h1>
      <div class="meta"><span>開課單位：${esc(form.unit)}</span><small>課程資料擷取時間：${rocTime(fetchedAt)}</small></div>
      <table><colgroup><col style="width:22%"><col style="width:27.3%"><col style="width:50.7%"></colgroup>
      <thead><tr><th>科號／課名</th><th>原始資料</th><th>擬異動內容</th></tr></thead>${body}</table>
      <div class="notes">${sheetNotes(filled).map(x => `<p>${x.label ? `<b>${esc(x.label)}</b>：` : ''}${esc(x.text)}</p>`).join('')}</div>
      <div class="sign"><div>${signers(filled).map(s => `<span>${esc(s)}：<i></i></span>`).join('')}</div>
      <div><span>單位聯絡人：<i>${esc(form.contact)}</i></span><span>分機：<i>${esc(form.ext)}</i></span><span>送件日期：${rocDate(day)}</span></div>
      <footer>${lines([...TEXTS.contact])}</footer></div></article>`;
  }

  function make() {
    if (!entries.length) return renderNote('請先加入要異動的課程。');
    const day = today();
    entries.forEach((e, i) => { e.problems = validate(e.course, e.change, day); renderEntry(i); });
    const wrong = entries.findIndex(e => e.problems.length);
    if (wrong >= 0) {
      renderNote('有課程還沒填完整，請看各課程的紅字說明。');
      $(`[data-entry="${wrong}"]`).scrollIntoView({ block: 'start' });
      return;
    }
    if (!form.unit.trim()) return renderNote('請填寫開課單位。');
    renderNote();
    sheet.innerHTML = sheetHtml(day);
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

  /** 列印；檔名（另存 PDF 的預設檔名）取自頁面標題 */
  function print() {
    const title = document.title;
    document.title = `課程異動申請單_${form.unit.trim().replace(/[\\/:*?"<>|\s]+/g, '_')}_${today().replace(/-/g, '')}`;
    addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  }

  root.addEventListener('click', ev => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    if (!b) return;
    const at = Number(b.closest<HTMLElement>('[data-entry]')?.dataset.entry ?? -1), i = Number(b.dataset.i), ch = entries[at]?.change;
    switch (b.dataset.action) {
      case 'reload': void load(); break;
      case 'add': {
        const c = courses.find(x => x.code === b.dataset.code);
        if (c && !entries.some(e => e.course === c)) entries.push({ course: c, change: newChange(c), problems: [] });
        renderResults(); renderList();
        break;
      }
      case 'remove': entries.splice(at, 1); renderResults(); renderList(); break;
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
    onInput(ev);
    // 檢查過有問題的課程，邊改邊更新紅字說明
    const card = (ev.target as HTMLElement).closest<HTMLElement>('[data-entry]'), entry = entries[Number(card?.dataset.entry ?? -1)];
    if (!card || !entry?.problems.length) return;
    entry.problems = validate(entry.course, entry.change, today());
    card.querySelector('[data-problems]')!.innerHTML = problemsHtml(entry.problems);
    if (entries.every(e => !e.problems.length)) renderNote();
  });
  function onInput(ev: Event) {
    const el = ev.target as HTMLInputElement;
    if (el.id === 'change-q') { query = el.value; renderResults(); return; }
    if (el.dataset.form) { form[el.dataset.form as keyof typeof form] = el.value; if (el.dataset.form === 'unit') unitEdited = true; return; }
    const at = Number(el.closest<HTMLElement>('[data-entry]')?.dataset.entry ?? -1), entry = entries[at], key = el.dataset.k;
    if (!entry || !key) return;
    const ch = entry.change, i = Number(el.dataset.i);
    switch (key) {
      case 'on': toggleField(entry.course, ch, el.dataset.i as Field, el.checked); entry.problems = []; renderEntry(at); if (entries.every(e => !e.problems.length)) renderNote(); return;
      case 'noCap': ch.noCap = el.checked; renderEntry(at); return;
      case 'clash': ch.clash = el.value as Change['clash']; renderEntry(at); return;
      case 'majors': toggleMajor(ch, el.dataset.i as Change['majors'][number], el.checked); renderEntry(at); return;
      case 'checks': case 'attach': {
        const list = ch[key] as string[], v = el.dataset.i!;
        if (el.checked) list.push(v); else list.splice(list.indexOf(v), 1);
        return;
      }
      case 'slot-time':
        ch.slots[i].time = el.value;
        el.closest('.now')!.querySelector(`[data-time="${i}"]`)!.textContent = timeText(normalizeTime(el.value));
        return;
      case 'slot-room': ch.slots[i].room = el.value; return;
      case 'teachers': case 'required': case 'specialty': case 'programs': ch[key][i] = el.value; return;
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
