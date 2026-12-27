// 搜尋分析（上傳頁的第二個頁籤）：讀 worker/analytics 的每日統計，畫成報表，也可下載 Excel。
import { ANALYTICS_URL } from './analytics.ts';
import * as ui from './admin-ui.ts';
import { esc } from './admin-ui.ts';
import { combobox } from './combobox.ts';
import { attachDatePickers } from './date-picker.ts';
import { courseNoOfKey, nameOfKey, type CoursesFile } from './catalog.ts';
import { MESSAGES } from './i18n.ts';
import { writeXlsx } from './xlsx.ts';

type Count = { key: string; n: number };
export type Report = {
  from: string; to: string;
  days: { day: string; searches: number; popular: number; empty: number }[];
  opens: number;
  keywords: (Count & { teacher: boolean })[];
  courses: Count[]; misses: Count[]; filters: Count[];
  hidden: string[];
  popular: { on: boolean; words: string[] };
};

const RANGES = { w8: '最近 8 週', d30: '最近 30 天', sem: '本學期', custom: '自訂日期' };
type Range = keyof typeof RANGES;
/** 畫面上各清單的筆數；完整的在 Excel */
const TOP = { keywords: 20, courses: 10, misses: 10 };

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10); // 台灣日期
const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`;

export function rangeDays(range: Exclude<Range, 'custom'>, now: string): [from: string, to: string] {
  if (range === 'w8') return [addDays(mondayOf(now), -49), now];
  if (range === 'd30') return [addDays(now, -29), now];
  // 上學期 8–1 月、下學期 2–7 月
  const year = Number(now.slice(0, 4)), month = Number(now.slice(5, 7));
  return [month >= 8 ? `${year}-08-01` : month === 1 ? `${year - 1}-08-01` : `${year}-02-01`, now];
}

/** 直條圖的分組：兩週內逐日，12 週內逐週，更長逐月；沒有搜尋的日子補 0 */
export function bucketize(from: string, to: string, days: { day: string; searches: number }[]) {
  const span = (Date.parse(to) - Date.parse(from)) / 86400_000 + 1;
  const unit = span <= 14 ? '日' : span <= 84 ? '週' : '月';
  const keyOf = (d: string) => (unit === '日' ? d : unit === '週' ? mondayOf(d) : d.slice(0, 7));
  const out = new Map<string, { label: string; title: string; n: number }>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k = keyOf(d);
    if (out.has(k)) continue;
    out.set(k, unit === '日' ? { label: md(d), title: md(d), n: 0 }
      : unit === '週' ? { label: md(k), title: `${md(k)}–${md(addDays(k, 6))}`, n: 0 }
        : { label: `${Number(k.slice(5))}月`, title: k.replace('-', '/'), n: 0 });
  }
  for (const d of days) { const b = out.get(keyOf(d.day)); if (b) b.n += d.searches; }
  return { unit, items: [...out.values()] };
}

/** 條件代碼（例如 dept:CS）換成中文 */
export function filterName(key: string, depts: CoursesFile['depts'] = {}): [kind: string, value: string] {
  const t = MESSAGES.zh;
  const [kind, v] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  switch (kind) {
    case 'scope': return ['開課期間', ({ now: '本學期', recent: t.scopeRecent, all: t.scopeAll, custom: t.scopeCustom } as Record<string, string>)[v] ?? v];
    case 'college': return [t.college, v];
    case 'dept': return [t.dept, depts[v] ? `${v} ${depts[v].zh}` : v];
    case 'level': return [t.level, t.levelNames[v] ?? v];
    case 'lang': return [t.lang, t.langOption(v)];
    case 'credits': return [t.credits, t.creditsOption(v)];
    case 'teacher': return [t.teacher, '有輸入教師姓名'];
    case 'day': return [t.days, t.dayNames[v] ? t.dayChip(t.dayNames[v]) : v];
    case 'part': return [t.parts, t.partNames[v] ?? v];
    default: return [kind, v];
  }
}

export function reportXlsx(r: Report, courses: Count[], depts: CoursesFile['depts'] = {}): Uint8Array {
  const misses = new Map(r.misses.map(m => [m.key.toLowerCase(), m.n]));
  return writeXlsx([
    { name: '每日次數', widths: [14, 12, 18, 14], rows: [['日期', '搜尋次數', '其中點熱門搜尋', '找不到課'], ...r.days.map(d => [d.day, d.searches, d.popular, d.empty])] },
    { name: '熱門關鍵字', widths: [8, 32, 10, 12, 12], rows: [['名次', '關鍵字', '次數', '其中找不到', '教師姓名'], ...r.keywords.map((k, i) => [i + 1, k.key, k.n, misses.get(k.key.toLowerCase()) ?? 0, k.teacher ? '是' : ''])] },
    { name: '最常點開的課', widths: [8, 14, 40, 10], rows: [['名次', '課號', '課名', '次數'], ...courses.map((c, i) => [i + 1, courseNoOfKey(c.key).replace(/\s+/g, ' '), nameOfKey(c.key), c.n])] },
    { name: '搜了卻找不到', widths: [32, 10], rows: [['關鍵字', '次數'], ...r.misses.map(m => [m.key, m.n])] },
    { name: '使用的條件', widths: [14, 32, 10], rows: [['條件', '內容', '次數'], ...r.filters.map(f => [...filterName(f.key, depts), f.n])] },
  ]);
}

export function createReport(root: HTMLElement, auth: { token: () => string; onExpired: () => void }) {
  let range: Range = 'w8';
  let custom: [string, string] = rangeDays('d30', today());
  let data: Report | null = null;
  let catalog: Pick<CoursesFile, 'courses' | 'depts'> | null = null;
  let mounted = false;
  let run = 0;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;

  async function api<T>(path: string, body?: object): Promise<T> {
    const res = await fetch(`${ANALYTICS_URL.replace(/\/+$/, '')}${path}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${auth.token()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (res.status === 401) { auth.onExpired(); throw new Error('登入已過期，請重新登入'); }
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message || `HTTP ${res.status}`);
    return res.json() as Promise<T>;
  }

  /** 只列出課程資料裡真的有的課（統計服務是公開的，可能收到亂填的內容） */
  function knownCourses(): Count[] {
    if (!data) return [];
    if (!catalog) return data.courses;
    const keys = new Set(catalog.courses.map(c => c.k));
    return data.courses.filter(c => keys.has(c.key));
  }

  function mount() {
    mounted = true;
    root.innerHTML = `
      <div class="top">
        <div><h1>搜尋分析</h1><p class="lead">匿名統計，顯示的是次數，不是人數。</p></div>
        <div class="tools">
          <label for="range">期間</label>
          <select id="range">${Object.entries(RANGES).map(([v, label]) => `<option value="${v}">${label}</option>`).join('')}</select>
          <span class="dates" hidden>${ui.dateInput(custom[0], {}, { id: 'from', 'aria-label': '開始日期' })} 至 ${ui.dateInput(custom[1], {}, { id: 'to', 'aria-label': '結束日期' })}</span>
          ${ui.button('下載 Excel', { id: 'export', disabled: true })}
        </div>
      </div>
      <div id="report-body"></div>`;
    const select = $<HTMLSelectElement>('#range');
    combobox(select, { noMatch: '', listLabel: '期間' }, { searchable: false });
    const from = $<HTMLInputElement>('#from'), to = $<HTMLInputElement>('#to');
    attachDatePickers($('.dates'));
    select.addEventListener('change', () => {
      range = select.value as Range;
      $('.dates').hidden = range !== 'custom';
      void load();
    });
    for (const el of [from, to]) {
      el.addEventListener('change', () => {
        if (!from.value || !to.value) return; // 清除其中一格時維持原本的統計
        custom = from.value <= to.value ? [from.value, to.value] : [to.value, from.value];
        void load();
      });
    }
    $('#export').addEventListener('click', download);
    $('#report-body').addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-word]');
      if (b) void change(b, '/hidden', { word: b.dataset.word, hidden: b.dataset.hide === '1' });
    });
    $('#report-body').addEventListener('change', e => {
      const box = e.target as HTMLInputElement;
      if (box.dataset.action === 'popular') void change(box, '/popular', { on: box.checked });
    });
  }

  async function change(control: HTMLButtonElement | HTMLInputElement, path: string, body: object) {
    control.disabled = true;
    try {
      await api(path, body);
      await load(true);
    } catch (e) {
      if (!auth.token()) return;
      render();
      $('#report-msg').innerHTML = ui.message(`沒有存成功：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }

  async function load(quiet = false) {
    const mine = ++run;
    const [from, to] = range === 'custom' ? custom : rangeDays(range, today());
    if (!quiet) $('#report-body').innerHTML = ui.hint('載入中') + ui.progressBar();
    $<HTMLButtonElement>('#export').disabled = true;
    try {
      const [r, c] = await Promise.all([
        api<Report>(`/report?from=${from}&to=${to}`),
        catalog ?? fetch('data/courses.json').then(x => (x.ok ? x.json() as Promise<CoursesFile> : null)).catch(() => null),
      ]);
      if (mine !== run) return;
      data = r; catalog = c;
      render();
    } catch (e) {
      if (mine !== run || !auth.token()) return;
      $('#report-body').innerHTML = ui.message(`搜尋統計載入失敗：${e instanceof TypeError ? '連不到統計服務，請稍後再試。' : e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }

  function render() {
    if (!data) return;
    const r = data;
    const num = (x: number) => x.toLocaleString('en-US');
    const sum = (k: 'searches' | 'popular' | 'empty') => r.days.reduce((a, d) => a + d[k], 0);
    const searches = sum('searches');
    const { unit, items } = bucketize(r.from, r.to, r.days);
    const low = (s: string) => s.toLowerCase();
    const hidden = new Set(r.hidden.map(low)), shown = new Set(r.popular.words.map(low));
    const max = r.keywords[0]?.n ?? 1;
    const top = r.keywords.slice(0, TOP.keywords);
    // 已隱藏但不在畫面上的字也列出來，才有地方恢復
    const others = r.hidden.filter(w => !top.some(k => low(k.key) === low(w)))
      .map(w => ({ key: w, n: r.keywords.find(k => low(k.key) === low(w))?.n ?? 0, teacher: false }));
    const row = (k: Report['keywords'][number], i: number | '') => {
      const off = hidden.has(low(k.key)), on = r.popular.on && shown.has(low(k.key));
      const state = off ? '已隱藏' : k.teacher ? '教師姓名' : on ? '公開中' : '';
      return `<span class="i">${i}</span>${ui.meter(k.key, k.n, max)}<span class="state${on && !off ? ' on' : ''}">${state}</span>`
        + (k.teacher && !off ? '<span class="act"></span>' : ui.rowAction(off ? '恢復' : '隱藏', `${off ? '恢復' : '隱藏'}${k.key}`, { word: k.key, hide: off ? '0' : '1' }));
    };
    const courses = knownCourses();
    const none = ui.hint('這段期間還沒有資料。');
    $('#report-body').innerHTML = `
      <div id="report-msg" role="status"></div>
      <section class="panel overview" aria-label="總覽">
        <div class="stats">
          ${ui.stat('搜尋次數', num(searches), `其中 ${num(sum('popular'))} 次是點熱門搜尋`)}
          ${ui.stat('點開課程', num(r.opens), '展開明細或開啟課綱')}
          ${ui.stat('找不到課的搜尋', num(sum('empty')), searches ? `佔全部搜尋的 ${(sum('empty') / searches * 100).toFixed(1)}%` : '')}
        </div>
        <div class="chart"><h2>每${unit}搜尋次數</h2>${searches ? ui.columns(items) : none}</div>
      </section>
      <div class="two">
        <section class="panel"><h2>熱門關鍵字</h2>
          ${ui.hint('只計學生自己輸入的次數，少於 5 次的不列出。')}
          <label class="check"><input type="checkbox" data-action="popular"${r.popular.on ? ' checked' : ''}><span>在搜尋頁公開熱門搜尋（近 30 天前 8 名，不含教師姓名）</span></label>
          ${top.length || others.length ? ui.rankList([...top.map((k, i) => row(k, i + 1)), ...others.map(k => row(k, ''))]) : none}
        </section>
        <div>
          <section class="panel"><h2>最常點開的課</h2>${courses.length ? ui.rankList(courses.slice(0, TOP.courses).map(c => ui.meter(nameOfKey(c.key), c.n, courses[0].n, courseNoOfKey(c.key).replace(/\s+/g, ' ')))) : none}</section>
          <section class="panel"><h2>搜了卻找不到</h2>${ui.hint('可參考是否要補開課資訊或調整課程 TAG。')}${r.misses.length ? ui.rankList(r.misses.slice(0, TOP.misses).map(m => `<span>${esc(m.key)}</span><b>${num(m.n)}</b>`), 'plain') : none}</section>
        </div>
      </div>
      ${ui.hint('像學號、電話、email 的內容不會儲存。統計保留一年後刪除。')}`;
    $<HTMLButtonElement>('#export').disabled = !searches && !r.opens;
  }

  function download() {
    if (!data) return;
    const blob = new Blob([reportXlsx(data, knownCourses(), catalog?.depts) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `搜尋分析_${data.from}_${data.to}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }

  return {
    async show() {
      if (!ANALYTICS_URL) {
        root.innerHTML = `<div class="top"><div><h1>搜尋分析</h1><p class="lead">尚未啟用。啟用後會從當天開始累積搜尋次數。</p></div></div>`;
        return;
      }
      if (!mounted) mount();
      await load();
    },
  };
}
