// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { teacherMatcher } from '../src/analytics.ts';
import { bucketize, filterName, rangeDays, reportXlsx, type Report } from '../src/admin-report.ts';
import { readFirstSheet, isXlsx, writeXlsx } from '../src/xlsx.ts';
import { combobox } from '../src/combobox.ts';
import type { CoursesFile } from '../src/catalog.ts';

(window as unknown as { __NSS_NO_AUTOMOUNT__: boolean }).__NSS_NO_AUTOMOUNT__ = true;
const { mount } = await import('../src/widget.ts');

const catalog: CoursesFile = {
  latest: '11520', recentFrom: 113, keepFrom: 106, semesters: ['11520'], syllabusSems: [], offeringSems: ['11520'],
  depts: { CS: { zh: '資訊工程學系', en: 'CS', college: '電機資訊學院', collegeEn: 'EECS' } },
  teacherEn: { 王小明: 'WANG, HSIAO-MING', 林文化: 'LIN, WEN-HUA' },
  courses: [
    { k: 'CS  4601|人工智慧概論', nameEn: 'Introduction to Artificial Intelligence', o: [['11520', '00', '王小明', '3', '中', 'U', 'M3M4']] },
    { k: 'CS  1355|文化與程式', nameEn: 'Linear Culture', o: [['11520', '00', '林文化', '3', '中', 'U', 'T3T4']] },
  ],
};
const API = 'https://stats.example';

let sent: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
let popular: string[] = [];
beforeEach(() => {
  sent = []; popular = ['人工智慧', '王小明'];
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (u: URL | string, init: RequestInit = {}) => {
    const url = String(u);
    if (url === `${API}/popular`) return new Response(JSON.stringify({ words: popular }));
    if (url === `${API}/e`) { sent.push({ url, init, body: JSON.parse(String(init.body)) }); return new Response(null, { status: 204 }); }
    if (url.endsWith('courses.json')) return new Response(JSON.stringify(catalog));
    if (url.endsWith('semesters.json')) return new Response('[]');
    return new Response('', { status: 404 });
  }));
});

async function setup(analytics = API) {
  const host = document.createElement('div');
  document.body.append(host);
  const w = mount(host, { base: 'https://cdn.example/', analytics });
  await w.ready;
  const $ = <T extends HTMLElement>(s: string) => w.root.querySelector(s) as T;
  const input = $<HTMLInputElement>('input[name="q"]');
  const settle = () => new Promise(r => setTimeout(r, 5));
  const submit = async (q: string) => { input.value = q; $('form').dispatchEvent(new Event('submit', { cancelable: true })); await settle(); };
  return { w, $, input, settle, submit };
}

describe('搜尋頁的匿名統計', () => {
  it('沒有設定網址時完全不記錄，也沒有說明與熱門搜尋', async () => {
    const { w, $, input, submit, settle } = await setup('');
    input.focus(); await settle();
    await submit('人工智慧');
    expect(sent).toEqual([]);
    expect($('.suggest')).toBeNull();
    expect(w.root.textContent).not.toContain('匿名統計');
  });
  it('按搜尋才記一次；換開課期間、連按同樣的搜尋不重複計；不帶 cookie', async () => {
    const { w, $, submit, settle } = await setup();
    expect($('.kw-head').textContent).toContain('匿名統計');
    expect(sent).toEqual([]);
    await submit('人工智慧、王小明');
    await submit('人工智慧、王小明');
    await w.setScope('all'); await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0].init.credentials).toBe('omit');
    expect(sent[0].body).toEqual({ t: 'search', q: [{ k: '人工智慧', teacher: false }, { k: '王小明', teacher: true }], popular: false, empty: false, filtered: false, f: ['scope:now'] });
  });
  it('找不到、像學號的內容、教師條件：學號與教師姓名不會離開瀏覽器', async () => {
    const { $, submit } = await setup();
    $<HTMLInputElement>('input[name="teacher"]').value = '王小明';
    await submit('112062123');
    expect(sent[0].body).toMatchObject({ q: [], empty: true, filtered: true, f: ['scope:now', 'teacher:yes'] });
    expect(String(sent[0].init.body)).not.toMatch(/112062123|王小明/);
  });
  it('什麼都沒輸入就按搜尋不記錄', async () => {
    const { w, submit, settle } = await setup();
    await submit('');
    w.search('人工智慧'); await settle();
    expect(sent).toEqual([]);
  });
  it('展開明細記一次點開課程', async () => {
    const { $, submit } = await setup();
    await submit('人工智慧');
    const d = $<HTMLDetailsElement>('details.history');
    for (let i = 0; i < 2; i++) { d.open = true; d.dispatchEvent(new Event('toggle')); }
    expect(sent.slice(1).map(s => s.body)).toEqual([{ t: 'open', k: 'CS  4601|人工智慧概論' }]);
  });
  it('熱門搜尋：點搜尋框才出現、不含教師姓名、打字或 Esc 收起、按了直接搜尋', async () => {
    const { $, input, settle } = await setup();
    const box = $('.suggest');
    expect(box.hidden).toBe(true);
    input.focus(); await settle();
    expect(box.hidden).toBe(false);
    expect([...box.querySelectorAll('button')].map(b => b.textContent)).toEqual(['人工智慧']);
    input.value = 'x'; input.dispatchEvent(new Event('input')); await settle();
    expect(box.hidden).toBe(true);
    input.value = ''; input.dispatchEvent(new Event('input')); await settle();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle();
    expect(box.hidden).toBe(true);
    input.click(); await settle();
    box.querySelector('button')!.click(); await settle();
    expect(input.value).toBe('人工智慧');
    expect(box.hidden).toBe(true);
    expect($('.results').children).toHaveLength(1);
    expect(sent.map(s => s.body.popular)).toEqual([true]);
  });
  it('沒有熱門搜尋（管理者未開啟）時不出現', async () => {
    popular = [];
    const { $, input, settle } = await setup();
    input.focus(); await settle();
    expect($('.suggest').hidden).toBe(true);
  });
});

describe('教師姓名判斷', () => {
  const is = teacherMatcher(catalog);
  it('姓名、部分姓名、英文姓名、加稱謂都算；課名裡的詞不算', () => {
    for (const w of ['王小明', '小明', 'Wang Hsiao-Ming', 'hsiao-ming wang', 'Lin', '王老師', '林文化']) expect([w, is(w)]).toEqual([w, true]);
    for (const w of ['文化', '人工智慧', 'linear', '電影', 'AI', '明']) expect([w, is(w)]).toEqual([w, false]);
  });
});

describe('報表計算', () => {
  it('期間', () => {
    expect(rangeDays('w8', '2026-12-24')).toEqual(['2026-11-02', '2026-12-24']);
    expect(rangeDays('d30', '2026-12-24')).toEqual(['2026-11-25', '2026-12-24']);
    expect(rangeDays('sem', '2026-12-24')[0]).toBe('2026-08-01');
    expect(rangeDays('sem', '2027-01-05')[0]).toBe('2026-08-01');
    expect(rangeDays('sem', '2027-03-05')[0]).toBe('2027-02-01');
  });
  it('直條圖分組，總和不變', () => {
    const days = [{ day: '2026-11-02', searches: 3 }, { day: '2026-11-08', searches: 4 }, { day: '2026-12-24', searches: 5 }];
    const w = bucketize('2026-11-02', '2026-12-24', days);
    expect([w.unit, w.items.length, w.items.map(i => i.n)]).toEqual(['週', 8, [7, 0, 0, 0, 0, 0, 0, 5]]);
    expect(bucketize('2026-12-20', '2026-12-24', days).items.map(i => i.label)).toEqual(['12/20', '12/21', '12/22', '12/23', '12/24']);
    expect(bucketize('2026-08-01', '2026-12-24', days).items.map(i => i.n)).toEqual([0, 0, 0, 7, 5]);
  });
  it('條件名稱', () => {
    expect(filterName('dept:CS', catalog.depts)).toEqual(['系所', 'CS 資訊工程學系']);
    expect(filterName('scope:now')).toEqual(['開課期間', '本學期']);
  });
  it('Excel 可讀回，文字不會變成公式', () => {
    const r: Report = { from: '2026-12-01', to: '2026-12-24', days: [{ day: '2026-12-24', searches: 5, popular: 1, empty: 0 }], opens: 0, keywords: [], courses: [], misses: [], filters: [{ key: 'level:U', n: 2 }], hidden: [], popular: { on: false, words: [] } };
    const bytes = reportXlsx(r, []);
    expect(isXlsx(bytes)).toBe(true);
    expect(readFirstSheet(bytes)).toEqual([['日期', '搜尋次數', '其中點熱門搜尋', '找不到課'], ['2026-12-24', '5', '1', '0']]);
    expect(readFirstSheet(writeXlsx([{ name: 'a', rows: [['=1+1 <b>&"']] }]))).toEqual([['=1+1 <b>&"']]);
  });
});

describe('只點選的下拉選單', () => {
  it('不能打字；點一下開、再點一下關；鍵盤可選', () => {
    document.body.innerHTML = '<select id="s"><option value="a">甲</option><option value="b">乙</option></select>';
    const select = document.querySelector('select')!;
    const c = combobox(select, { noMatch: '' }, { searchable: false });
    const isOpen = () => c.input.getAttribute('aria-expanded') === 'true';
    const key = (k: string) => c.input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    expect(c.input.readOnly).toBe(true);
    c.input.focus(); expect(isOpen()).toBe(false);
    c.input.click(); expect(isOpen()).toBe(true);
    c.input.click(); expect(isOpen()).toBe(false);
    key(' '); expect(isOpen()).toBe(true);
    key('ArrowDown'); key('Enter');
    expect([select.value, c.input.value, isOpen()]).toEqual(['b', '乙', false]);
  });
});
