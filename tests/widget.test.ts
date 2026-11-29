// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

(window as unknown as { __NSS_NO_AUTOMOUNT__: boolean }).__NSS_NO_AUTOMOUNT__ = true;
const { mount } = await import('../src/widget.ts');

const BASE = 'https://cdn.example/nss/';
const semesters = [
  { id: '11420', label: '114 學年度第 2 學期', url: 'u2', updatedAt: '2026-11-15T00:00:00Z', count: 2, pdf: 2, textDocs: 1, briefs: 2, noText: 0, failed: 0, failures: [] },
  { id: '11410', label: '114 學年度第 1 學期', url: 'u1', updatedAt: '2026-08-01T00:00:00Z', count: 1, noText: 0, failed: 0, failures: [] },
];
const doc = (code: string, name: string, text: string, nameEn = '') => ({ code, name, nameEn, teacher: '王老師', time: 'M3M4', pdfUrl: `https://pdf.example/${code}.pdf`, text });
const files: Record<string, unknown> = {
  'data/semesters.json': semesters,
  'data/syllabi-11420.json': { docs: [
    // 命中處彼此相距超過前後文長度，才會各自成為一段片段
    doc('11420AAA 100100', '人工智慧導論', Array(5).fill('AI 應用').join('，' + '其他課程內容'.repeat(10) + '，'), 'Introduction to Artificial Intelligence'),
    doc('11420BBB 200200', '<img src=x onerror="window.__xss=1">', '本課提到 AI 一次'),
    { ...doc('11420CCC 300300', '文字檔的課', '一、課程說明\n永續發展<b>概論</b>'), pdfUrl: '' },
  ] },
  'data/syllabi-11410.json': { docs: [doc('11410CCC 300300', '上學期的課', 'AI')] },
  'data/briefs-11420.json': { briefs: [
    { code: '11420AAA 100100', name: '人工智慧導論', nameEn: '', teacher: '王老師', lang: '中', tags: '機器學習, 深度學習', desc: '簡'.repeat(150) },
    { code: '11420DDD 400400', name: '只有簡述的課', nameEn: '', teacher: '李老師', lang: '中', tags: '量子計算', desc: '介紹量子位元' },
  ] },
};

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(async (u: URL | string) => {
    const key = String(u).replace(BASE, '');
    return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
  }));
});

beforeEach(() => localStorage.clear());

async function setup(attrs: Record<string, string> = {}) {
  const host = document.createElement('div');
  for (const [k, v] of Object.entries(attrs)) host.setAttribute(k, v);
  document.body.append(host);
  const w = mount(host, BASE);
  await w.ready;
  return Object.assign(w, { $: (s: string) => w.root.querySelector(s) as HTMLElement, $$: (s: string) => [...w.root.querySelectorAll(s)] as HTMLElement[] });
}

describe('嵌入小工具', () => {
  it('以 Shadow DOM 掛載，學期選單列出各學期（新學期在前），預設顯示資料筆數與更新日期', async () => {
    const w = await setup();
    expect(w.root).toBeInstanceOf(ShadowRoot);
    expect(w.$$('select[id^="sem-"] option').map(o => o.textContent)).toEqual(['114 學年度第 2 學期（2 門）', '114 學年度第 1 學期（1 門）']);
    expect(w.$('.status').textContent).toContain('資料更新：2026-11-15');
  });

  it('搜尋後列出結果卡片：課名、科號、PDF 連結、命中標籤與 <mark>', async () => {
    const w = await setup();
    await w.search('AI');
    expect(w.$('.status').textContent).toBe('114 學年度第 2 學期：共 2 門課程符合');
    const first = w.$$('article')[0];
    expect(first.querySelector('h3')!.textContent).toBe('人工智慧導論');
    expect(first.querySelector('.chip')!.textContent).toBe('AI · 5 處');
    expect(first.querySelector('mark')!.textContent).toBe('AI');
    expect(first.querySelector('a.pdf')!.getAttribute('href')).toBe('https://pdf.example/11420AAA 100100.pdf');
    expect(first.querySelector('a.pdf')!.getAttribute('rel')).toBe('noopener noreferrer');
    expect(first.querySelector('summary')!.textContent).toBe('再顯示 2 段');
  });

  it('課綱內容一律當純文字顯示，不會被當成 HTML 執行', async () => {
    const w = await setup();
    await w.search('AI');
    const second = w.$$('article')[1];
    expect(second.querySelector('h3')!.textContent).toBe('<img src=x onerror="window.__xss=1">');
    expect(second.querySelector('img')).toBeNull();
  });

  it('文字檔課綱沒有 PDF：顯示「文字檔課綱」，可展開完整課綱（純文字、保留換行）', async () => {
    const w = await setup();
    await w.search('永續');
    const card = w.$$('article')[0];
    expect(card.querySelector('h3')!.textContent).toBe('文字檔的課');
    expect(card.querySelector('a.pdf')).toBeNull();
    expect(card.querySelector('.kind')!.textContent).toBe('文字檔課綱');
    expect(card.querySelector('details.full summary')!.textContent).toBe('查看完整課綱');
    expect(card.querySelector('.fulltext')!.textContent).toBe('一、課程說明\n永續發展<b>概論</b>');
    expect(card.querySelector('.fulltext b')).toBeNull();
  });

  it('卡片顯示 TAG 與簡述；簡述過長先收合，可展開', async () => {
    const w = await setup();
    await w.search('人工智慧導論');
    const card = w.$$('article')[0];
    expect(card.querySelector('.tags')!.textContent).toBe('TAG機器學習, 深度學習');
    const desc = card.querySelector('.desc')!;
    expect(desc.classList.contains('folded')).toBe(true);
    const toggle = card.querySelector('button.linkish') as HTMLButtonElement;
    expect(toggle.textContent).toBe('展開簡述');
    toggle.click();
    expect(desc.classList.contains('folded')).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('收合簡述');
  });

  it('用 TAG 搜得到；只有簡述、沒有課綱的課標示「尚無課綱」', async () => {
    const w = await setup();
    await w.search('量子計算');
    const card = w.$$('article')[0];
    expect(card.querySelector('h3')!.textContent).toBe('只有簡述的課');
    expect(card.querySelector('.kind')!.textContent).toBe('尚無課綱');
    expect(card.querySelector('.fulltext')).toBeNull();
    expect(card.querySelector('.desc')!.textContent).toBe('簡述介紹量子位元');
    expect(card.querySelector('button.linkish')).toBeNull();
  });

  it('PDF 課綱的卡片不附全文', async () => {
    const w = await setup();
    await w.search('AI');
    expect(w.$$('article')[0].querySelector('.fulltext')).toBeNull();
  });

  it('切換學期只載入該學期的資料檔', async () => {
    const w = await setup();
    const sel = w.$('select') as HTMLSelectElement;
    sel.value = '11410';
    await w.search('AI');
    expect(w.$$('article h3').map(e => e.textContent)).toEqual(['上學期的課']);
  });

  it('資料檔載入失敗時顯示錯誤訊息', async () => {
    files['data/semesters.json'] = [{ ...semesters[0], id: '99999' }];
    const w = await setup();
    expect(w.$('.status').textContent).toContain('載入失敗');
    files['data/semesters.json'] = semesters;
  });
});

describe('中英雙語', () => {
  it('預設繁體中文；按切換鈕改成英文介面，英文課名為主、中文課名為輔', async () => {
    const w = await setup();
    const toggle = w.$('.lang-toggle') as HTMLButtonElement;
    expect(toggle.textContent).toBe('English');
    expect(w.$('.wrap').getAttribute('lang')).toBe('zh-Hant');
    await w.search('AI');
    toggle.click();
    expect(w.lang).toBe('en');
    expect(w.$('.wrap').getAttribute('lang')).toBe('en');
    expect(toggle.textContent).toBe('中文');
    expect(w.$('label').textContent).toBe('Semester');
    expect(w.$('button.btn').textContent).toBe('Search');
    expect(w.$$('select[id^="sem-"] option').map(o => o.textContent)).toEqual(['Spring 2026 (2 courses)', 'Fall 2025 (1 course)']);
    expect(w.$('.status').textContent).toBe('Spring 2026: 2 courses match');
    const [first, second] = w.$$('article');
    expect(first.querySelector('h3')!.textContent).toBe('Introduction to Artificial Intelligence');
    expect(first.querySelector('.alt-name')!.textContent).toBe('人工智慧導論');
    expect(first.querySelector('a.pdf')!.textContent).toBe('Open PDF');
    expect(first.querySelector('.chip')!.textContent).toBe('AI · 5 matches');
    expect(first.querySelector('.desc .label')!.textContent).toBe('Description');
    // 沒有英文課名的課退回中文課名
    expect(second.querySelector('h3')!.textContent).toBe('<img src=x onerror="window.__xss=1">');
    expect(second.querySelector('.alt-name')).toBeNull();
  });

  it('切回中文後恢復原本的介面', async () => {
    const w = await setup();
    await w.search('AI');
    w.setLang('en');
    w.setLang('zh');
    expect(w.$('.status').textContent).toBe('114 學年度第 2 學期：共 2 門課程符合');
    expect(w.$$('article')[0].querySelector('h3')!.textContent).toBe('人工智慧導論');
    expect(w.$$('article')[0].querySelector('.alt-name')).toBeNull();
  });

  it('記住選擇：下次載入沿用上次的語言', async () => {
    (await setup()).setLang('en');
    const w = await setup();
    expect(w.lang).toBe('en');
    expect(w.$('.status').textContent).toBe('Spring 2026: 2 syllabi (updated 2026-11-15). Enter keywords to search.');
  });

  it('CMS 可用 data-lang 指定預設語言，但使用者的選擇優先', async () => {
    expect((await setup({ 'data-lang': 'en' })).lang).toBe('en');
    localStorage.setItem('nthu-syllabus-search:lang', 'zh');
    expect((await setup({ 'data-lang': 'en' })).lang).toBe('zh');
  });

  it('切換時通知外層頁面', async () => {
    const w = await setup();
    const seen: string[] = [];
    document.body.addEventListener('nss-langchange', e => seen.push((e as CustomEvent).detail.lang));
    w.setLang('en');
    expect(seen).toEqual(['en']);
  });
});

describe('進階篩選與跨學期彙整', () => {
  const courses = {
    latest: '11420', recentFrom: 112, keepFrom: 105, semesters: ['11420', '11410'],
    courses: [
      { k: 'AAA 1001|人工智慧導論', nameEn: '', sems: ['11420', '11410'] },
      { k: 'BBB 2002|<img src=x onerror="window.__xss=1">', nameEn: '', sems: ['10910'] },
      { k: 'CCC 3003|上學期的課', nameEn: '', sems: ['11410'] },
      { k: 'CCC 3003|文字檔的課', nameEn: '', sems: ['11420'] },
    ],
  };
  const history = { dept: 'AAA', courses: { 'AAA 1001|人工智慧導論': [
    { sem: '11420', code: '11420AAA 100100', teacher: '王老師', time: 'M3M4', credits: '3', pdfUrl: 'https://pdf.example/a.pdf', text: false },
    { sem: '11410', code: '11410AAA 100100', teacher: '陳老師', time: 'T3T4', credits: '3', pdfUrl: '', text: true },
  ] } };
  const saved = { ...files };
  beforeAll(() => {
    files['data/courses.json'] = courses;
    files['data/history/AAA.json'] = history;
    const s20 = files['data/syllabi-11420.json'] as { docs: Record<string, unknown>[] };
    files['data/syllabi-11420.json'] = { docs: s20.docs.map((d, i) => (i === 0 ? { ...d, credits: '3' } : d)) };
    files['data/syllabi-11410.json'] = { docs: [doc('11410CCC 300300', '上學期的課', 'AI'), { ...doc('11410AAA 100100', '人工智慧導論', '機器學習'), teacher: '陳老師', time: 'T3T4' }] };
  });
  afterAll(() => {
    for (const k of Object.keys(files)) if (!(k in saved)) Reflect.deleteProperty(files, k);
    Object.assign(files, saved);
  });

  const sel = (w: Awaited<ReturnType<typeof setup>>, name: string) => w.$(`select[name="${name}"]`) as HTMLSelectElement;

  it('卡片標示近 3 年曾開設／非近期開設、最近開課學期與開過幾個學期', async () => {
    const w = await setup();
    await w.search('AI');
    const [first, second] = w.$$('article');
    expect([...first.querySelectorAll('.badge')].map(b => b.textContent)).toEqual(['近 3 年曾開設', '最近開課：114 學年度第 2 學期', '114 學年度開過 2 個學期']);
    expect(second.querySelector('.badge.old')!.textContent).toBe('非近期開設');
    expect(first.querySelector('.meta')!.textContent).toContain('3 學分');
  });

  it('展開「歷年開課紀錄」才載入該系所的明細，附「僅供參考」說明', async () => {
    const w = await setup();
    await w.search('AI');
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('history/'))).toHaveLength(0);
    const box = w.$$('article')[0].querySelector('details.history') as HTMLDetailsElement;
    box.open = true;
    box.dispatchEvent(new Event('toggle'));
    await vi.waitFor(() => expect(box.querySelectorAll('tbody tr')).toHaveLength(2));
    const cells = [...box.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent));
    expect(cells).toEqual([
      ['114 學年度第 2 學期', 'AAA 100100', '王老師', 'M3M4', '3', 'PDF'],
      ['114 學年度第 1 學期', 'AAA 100100', '陳老師', 'T3T4', '3', '文字檔課綱'],
    ]);
    expect(box.querySelector('.hint')!.textContent).toContain('不代表未來一定會開設');
  });

  it('沒有關鍵字也能只用篩選條件列出課程', async () => {
    const w = await setup();
    sel(w, 'dept').value = 'CCC';
    await w.search('');
    expect(w.$('.status').textContent).toBe('114 學年度第 2 學期：共 1 門課程符合');
    expect(w.$$('article h3').map(e => e.textContent)).toEqual(['文字檔的課']);
    expect(w.$('details.adv summary').textContent).toBe('進階篩選（已套用 1 項）');
  });

  it('教師、星期、時段、學分篩選', async () => {
    const w = await setup();
    const teacher = w.$('input[name="teacher"]') as HTMLInputElement;
    const check = (name: string, v: string) => { (w.$(`input[name="${name}"][value="${v}"]`) as HTMLInputElement).checked = true; };
    teacher.value = '李';
    await w.search('AI');
    expect(w.$('.status').textContent).toBe('114 學年度第 2 學期：沒有課綱包含這些關鍵字。');
    teacher.value = '';
    check('day', 'T');
    await w.search('AI');
    expect(w.$$('article')).toHaveLength(0);
    check('day', 'M');
    check('part', 'morning');
    await w.search('AI');
    expect(w.$$('article')).toHaveLength(2);
    expect(sel(w, 'credits').disabled).toBe(false);
    expect([...sel(w, 'credits').options].map(o => o.textContent)).toEqual(['不限', '3 學分']);
    sel(w, 'credits').value = '3';
    await w.search('AI');
    expect(w.$$('article h3').map(e => e.textContent)).toEqual(['人工智慧導論']);
  });

  it('設定學年度範圍時搜尋範圍內所有學期，同一門課合併成一列', async () => {
    const w = await setup();
    sel(w, 'from').value = '114';
    await w.search('人工智慧導論');
    expect((w.$('select[id^="sem-"]') as HTMLSelectElement).disabled).toBe(true);
    expect(w.$('.status').textContent).toBe('114 學年度（2 個學期）：共 1 門課程符合');
    const card = w.$$('article')[0];
    expect(card.querySelector('.meta')!.textContent).toContain('114 學年度第 2 學期');
    expect([...card.querySelectorAll('.badge')].map(b => b.textContent)).toContain('範圍內 2 個學期符合');
    await w.search('AI');
    expect(w.$$('article h3').map(e => e.textContent).sort()).toEqual(['<img src=x onerror="window.__xss=1">', '上學期的課', '人工智慧導論'].sort());
  });

  it('清除篩選後恢復只搜尋上方選的學期', async () => {
    const w = await setup();
    sel(w, 'from').value = '114';
    sel(w, 'dept').value = 'AAA';
    await w.search('AI');
    (w.$('details.adv button') as HTMLButtonElement).click();
    await w.search('AI');
    expect(w.$('.status').textContent).toBe('114 學年度第 2 學期：共 2 門課程符合');
    expect(w.$('details.adv summary').textContent).toBe('進階篩選');
  });

  it('英文介面的標示與篩選選項', async () => {
    const w = await setup();
    w.setLang('en');
    await w.search('AI');
    expect([...w.$$('article')[0].querySelectorAll('.badge')].map(b => b.textContent)).toEqual(['Offered in last 3 years', 'Last offered: Spring 2026', 'Offered in 2 semesters (2025–2026)']);
    expect(w.$('details.adv summary').textContent).toBe('Advanced filters');
    expect([...sel(w, 'from').options].map(o => o.textContent)).toEqual(['—', '2025–26']);
  });
});
