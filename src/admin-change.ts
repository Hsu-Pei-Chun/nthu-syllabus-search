// 課程異動申請單（上傳頁的頁籤）：選課 → 勾選並填寫異動項目 → 檢查 → 產生 A4 申請單，用瀏覽器列印或另存 PDF。
// 填寫內容只留在這個分頁，不會送出或儲存。資料解析與檢查規則在 src/course-change.ts。
import * as ui from './admin-ui.ts';
import { esc } from './admin-ui.ts';
import { deptOf } from './catalog.ts';
import { semesterLabel } from './semester.ts';
import {
  COURSE_DATA_URL, CONFIRM, FIELDS, LANGS, MAX_LENGTH, changeItems, deptsOf, halfWidth, needsClash, newChange, normalizeTime, parseCourses,
  searchCourses, timeConfirmation, timeText, toggleField, validate, type Change, type Course, type Field, type Problem,
} from './course-change.ts';

type Entry = { course: Course; change: Change; problems: Problem[] };
/** 搜尋結果最多列幾門，太多時請使用者打更完整的關鍵字 */
const MAX_RESULTS = 30;

const taipei = (d: Date) => new Date(d.getTime() + 8 * 3600_000).toISOString();
/** 送件日期（台灣日期 YYYY-MM-DD） */
const today = () => taipei(new Date()).slice(0, 10);
const rocDate = (day: string) => `${Number(day.slice(0, 4)) - 1911} 年 ${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`;
const rocTime = (d: Date) => `${rocDate(taipei(d))} ${taipei(d).slice(11, 16)}`;
const summary = (c: Course) => [c.teachers.map(t => t.zh).join('、'), c.slots.map(s => `${s.time} ${s.room}`).join('、')].filter(Boolean).join('｜');

export function createChangeForm(root: HTMLElement, sheet: HTMLElement) {
  let courses: Course[] = [];
  let depts: Record<string, string> = {};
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
      const [res, names] = await Promise.all([
        fetch(COURSE_DATA_URL, { cache: 'no-store' }),
        fetch('data/depts.json').then(r => (r.ok ? r.json() as Promise<Record<string, string>> : {})).catch(() => ({})),
      ]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      courses = parseCourses(await res.json());
      if (!courses.length) throw new Error('課程資料是空的');
      depts = names;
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
    const rooms = [...new Set(courses.flatMap(c => c.slots.map(s => s.room)))].sort();
    const teachers = [...new Set(courses.flatMap(c => c.teachers.map(t => t.zh)))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    root.innerHTML = `${head()}
      <div id="change-body">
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
      </div>
      <div id="change-preview" hidden>${ui.actions(ui.button('列印或存成 PDF', { action: 'print' }), ui.button('返回修改', { variant: 'secondary', action: 'back' }))}
        ${ui.hint('要存成 PDF 時，在列印視窗的「目的地」選「另存為 PDF」。課程較多時會自動換頁。')}</div>`;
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

  const counter = (text: string, max: number) => `<span class="count${halfWidth(text) > max ? ' over' : ''}">${countText(text, max)}</span>`;
  const countText = (text: string, max: number) => `${halfWidth(text)}／${max} 個半形字元${halfWidth(text) > max ? '，超過公開資料的欄位長度，內容可能被截斷' : ''}`;

  const problemsHtml = (problems: Problem[]) => (problems.length ? ui.problems('請先修正', problems.map(p => p.text)) : '');

  function entryHtml({ course: c, change: ch, problems }: Entry, i: number): string {
    const k = (key: string, extra: Record<string, string | boolean | undefined> = {}) => ({ 'data-k': key, ...extra });
    const block = (title: string, was: string[], now: string) =>
      `<div class="edit"><h3>${esc(title)}</h3><div class="was"><p>原始資料</p>${(was.some(Boolean) ? was : ['（無）']).map(w => `<p>${esc(w)}</p>`).join('')}</div><div class="now">${now}</div></div>`;
    const long = (key: 'limit' | 'note') => ui.textarea(ch[key], k(key, { 'aria-label': FIELDS[key], 'data-max': String(MAX_LENGTH[key]) })) + counter(ch[key], MAX_LENGTH[key]);
    const parts: string[] = [];

    if (ch.on.room || ch.on.time) {
      const slots = ch.slots.map((s, j) => `<div class="row">
          ${ui.field('上課時間', ui.input(s.time, k('slot-time', { 'data-i': String(j), disabled: !ch.on.time, placeholder: '例如 M3M4' })) + `<span class="count" data-time="${j}">${esc(timeText(normalizeTime(s.time)))}</span>`)}
          ${ui.field('教室', ui.input(s.room, k('slot-room', { 'data-i': String(j), disabled: !ch.on.room && s.from !== null, list: 'change-rooms' })))}
          ${ch.on.time && ch.slots.length > 1 ? ui.button('刪除', { variant: 'secondary', action: 'slot-del', data: { i: String(j) } }) : ''}
        </div>`).join('');
      parts.push(block(ch.on.room && ch.on.time ? '上課時間與教室' : ch.on.time ? FIELDS.time : FIELDS.room, c.slots.map(s => `${s.time}（${timeText(s.time)}） ${s.room}`),
        slots + (ch.on.time ? ui.hint('星期 M T W R F S U（一到日），節次 1–4、n、5–9、a–d。') + ui.actions(ui.button('新增一組時間', { variant: 'secondary', small: true, action: 'slot-add' })) : '')));
    }
    if (ch.on.time) {
      parts.push(`<div class="edit"><h3>時間異動確認</h3><div class="confirm">
        <p><b>必選修說明</b>　${esc(c.required.join('、') || '無資料')}</p><p><b>第一二專長對應</b>　${esc(c.specialty.join('、') || '無資料')}</p>
        ${ui.check(CONFIRM.attr, ch.attr, k('attr'))}
        ${ui.radios('學生通知情形', `notice-${i}`, Object.entries(CONFIRM.notice), ch.notice, k('notice'))}
        ${needsClash(today()) ? ui.radios('衝堂與協調情形', `clash-${i}`, Object.entries(CONFIRM.clash), ch.clash, k('clash')) + (ch.clash === 'settled' ? ui.field('協調情形說明', ui.input(ch.clashNote, k('clashNote'))) : '') : ''}
      </div></div>`);
    }
    if (ch.on.teacher) {
      parts.push(block(FIELDS.teacher, [c.teachers.map(t => t.zh).join('、')], ch.teachers.map((t, j) => `<div class="row">${ui.input(t, k('teacher', { 'data-i': String(j), list: 'change-teachers', 'aria-label': `教師 ${j + 1}` }))}${ch.teachers.length > 1 ? ui.button('刪除', { variant: 'secondary', action: 'teacher-del', data: { i: String(j) } }) : ''}</div>`).join('')
        + ui.actions(ui.button('新增教師', { variant: 'secondary', small: true, action: 'teacher-add' }))));
    }
    if (ch.on.cap) parts.push(block(FIELDS.cap, [c.cap ? `${c.cap} 人` : '無人數限制'], ui.input(ch.cap, k('cap', { inputmode: 'numeric', 'aria-label': '新的人限', disabled: ch.noCap })) + ui.check('無人數限制', ch.noCap, k('noCap'))));
    if (ch.on.limit) parts.push(block(FIELDS.limit, [c.limit], long('limit')));
    if (ch.on.note) parts.push(block(FIELDS.note, [c.note], long('note')));
    if (ch.on.lang) parts.push(block(FIELDS.lang, [c.lang], ui.radios('改為', `lang-${i}`, LANGS.map(l => [l, l]), ch.lang, k('lang')) + (c.lang === '英' ? ui.hint('學校公開資料只標「英」，無法分辨目前是英語授課或條件式英語授課。') : '')));
    if (ch.on.credits) parts.push(block(FIELDS.credits, [c.credits], ui.input(ch.credits, k('credits', { inputmode: 'decimal', 'aria-label': '新的學分數' }))));
    if (ch.on.name) {
      parts.push(block(FIELDS.name, [c.nameZh, c.nameEn], (['nameZh', 'nameEn'] as const).map(key =>
        ui.field(key === 'nameZh' ? '中文課名' : '英文課名', ui.input(ch[key], k(key, { 'data-max': String(MAX_LENGTH[key]) })) + counter(ch[key], MAX_LENGTH[key]))).join('')));
    }

    return `<div class="change-head"><div><h2><span class="code">${esc(c.code)}</span> ${esc(c.nameZh)}</h2><p>${esc(summary(c))}</p></div>${ui.button('移除', { variant: 'secondary', small: true, action: 'remove' })}</div>
      ${c.stopped ? ui.warning('這門課已標示停開', '請確認是否仍要申請異動。') : ''}
      <fieldset class="picks"><legend>異動項目</legend>${(Object.keys(FIELDS) as Field[]).map(f => ui.check(FIELDS[f], !!ch.on[f], k('on', { 'data-i': f }))).join('')}</fieldset>
      <div data-problems>${problemsHtml(problems)}</div>
      ${parts.join('')}`;
  }

  function sheetHtml(day: string): string {
    const lines = (a: string[]) => a.map(x => `<p>${esc(x)}</p>`).join('');
    const body = entries.map(({ course: c, change: ch }) => {
      const items = changeItems(c, ch), confirm = timeConfirmation(c, ch, day);
      const first = `<td rowspan="${items.length + (confirm.length ? 1 : 0)}"><p class="code">${esc(c.code)}</p><p>${esc(c.nameZh)}</p></td>`;
      return `<tbody>${items.map((it, i) => `<tr>${i ? '' : first}<td>${it.before.length > 1 ? `<p>${esc(it.label)}：</p>${lines(it.before)}` : lines([`${it.label}：${it.before[0]}`])}</td><td class="after">${lines(it.after)}</td></tr>`).join('')}
        ${confirm.length ? `<tr><td class="extra" colspan="2">${confirm.map(x => `<p><b>${esc(x.label)}</b>：${esc(x.text)}</p>`).join('')}</td></tr>` : ''}</tbody>`;
    }).join('');
    const terms = [...new Set(entries.map(e => semesterLabel(e.course.code.slice(0, 5))))];
    return `<article class="sheet"><h1>${esc(terms.join('、'))}課程異動申請單</h1>
      <div class="meta"><span>開課單位：${esc(form.unit)}</span><small>課程資料擷取時間：${rocTime(fetchedAt)}</small></div>
      <table><colgroup><col style="width:22%"><col style="width:27.3%"><col style="width:50.7%"></colgroup>
      <thead><tr><th>科號／課名</th><th>原始資料</th><th>擬異動內容</th></tr></thead>${body}</table>
      <div class="sign"><div><span>系所主管簽章：<i></i></span></div>
      <div><span>單位聯絡人：<i>${esc(form.contact)}</i></span><span>分機：<i>${esc(form.ext)}</i></span><span>送件日期：${rocDate(day)}</span></div></div></article>`;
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
      case 'teacher-add': ch.teachers.push(''); renderEntry(at); break;
      case 'teacher-del': ch.teachers.splice(i, 1); renderEntry(at); break;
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
      case 'on': toggleField(entry.course, ch, el.dataset.i as Field, el.checked); entry.problems = []; renderEntry(at); return;
      case 'noCap': ch.noCap = el.checked; renderEntry(at); return;
      case 'clash': ch.clash = el.value as Change['clash']; renderEntry(at); return;
      case 'attr': ch.attr = el.checked; return;
      case 'notice': ch.notice = el.value as Change['notice']; return;
      case 'slot-time':
        ch.slots[i].time = el.value;
        el.closest('.now')!.querySelector(`[data-time="${i}"]`)!.textContent = timeText(normalizeTime(el.value));
        return;
      case 'slot-room': ch.slots[i].room = el.value; return;
      case 'teacher': ch.teachers[i] = el.value; return;
      default: ch[key as 'cap' | 'limit' | 'note' | 'lang' | 'credits' | 'nameZh' | 'nameEn' | 'clashNote'] = el.value;
    }
    const max = Number(el.dataset.max), count = el.parentElement?.querySelector('.count');
    if (max && count) { count.textContent = countText(el.value, max); count.classList.toggle('over', halfWidth(el.value) > max); }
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
