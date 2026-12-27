// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { buildCatalog } from '../src/catalog.ts';
import { withBriefs, type BriefLike, type Doc } from '../src/search.ts';

(window as unknown as { __NSS_NO_AUTOMOUNT__: boolean }).__NSS_NO_AUTOMOUNT__ = true;
const { mount } = await import('../src/widget.ts');

const BASE = 'https://cdn.example/nss/';
const semesters = [
  { id: '11420', label: '114 學年度第 2 學期', url: 'u2', updatedAt: '2026-11-15T00:00:00Z', count: 2, pdf: 2, textDocs: 1, briefs: 2, noText: 0, failed: 0, failures: [] },
  { id: '11410', label: '114 學年度第 1 學期', url: 'u1', updatedAt: '2026-08-01T00:00:00Z', count: 1, noText: 0, failed: 0, failures: [] },
];
const doc = (code: string, name: string, text: string, nameEn = ''): Doc => ({ code, name, nameEn, teacher: '王老師', time: 'M3M4', pdfUrl: `https://pdf.example/${code}.pdf`, text });
const docs20: Doc[] = [
  // 命中處彼此相距超過前後文長度，才會各自成為一段片段
  { ...doc('11420AAA 100100', '人工智慧導論', Array(5).fill('AI 應用').join('，' + '其他課程內容'.repeat(10) + '，'), 'Introduction to Artificial Intelligence'), credits: '3' },
  doc('11420BBB 200200', '<img src=x onerror="window.__xss=1">', '本課提到 AI 一次'),
  { ...doc('11420CCC 300300', '文字檔的課', '一、課程說明\n永續發展<b>概論</b>'), pdfUrl: '' },
];
const docs10: Doc[] = [doc('11410CCC 300300', '上學期的課', 'AI'), { ...doc('11410AAA 100100', '人工智慧導論', '機器學習'), teacher: '陳老師', time: 'T3T4' }];
const briefs20: BriefLike[] = [
  { code: '11420AAA 100100', name: '人工智慧導論', nameEn: '', teacher: '王老師', lang: '中', tags: '機器學習, 深度學習', desc: '簡'.repeat(150) },
  { code: '11420DDD 400400', name: '只有簡述的課', nameEn: '', teacher: '李老師', lang: '中', tags: '量子計算', desc: '介紹量子位元' },
  // 簡述 Excel 查無此科號（#N/A）、歷年開課資料也沒有：不列入
  { code: '11420FFF 500100', name: '外校課程', nameEn: '', teacher: '', lang: '', tags: '後殖民飲食', desc: '', missing: true },
];
// 課務組的歷年開課資料（沒有上課時間、沒有課綱）
const offerings = {
  offerings: [
    { code: '11010AAA 100100', name: '人工智慧導論', nameEn: 'Introduction to Artificial Intelligence', credits: '3', lang: '英', level: 'U', teacher: '王老師' },
    { code: '11020EEE 500000', name: '古典課程', nameEn: 'Classics', credits: '2', lang: '中', level: 'G', teacher: '林老師' },
    // 新版（110–115）開課資料：有上課時間與備註欄
    { code: '11020GGG 600000', name: '希臘文選讀', nameEn: 'Greek Readings', credits: '2', lang: '中', level: 'G', teacher: '蘇老師', time: 'R7R8',
      xclass: true as const, aia: true as const, remote: '面授+同步', remoteEn: 'In-person / Sync', ge: '*7:選修通識(人文學領域)', geEn: '*7:Elective GE course (Humanities)',
      prereq: '擋修對象：全校；先修科目：希臘文一-成績需C-以上；上述條件一定要有，則不擋修。' },
  ],
  depts: {
    AAA: { zh: '人工智慧學系', en: 'Department of AI', college: '電機資訊學院', collegeEn: 'College of EECS' },
    EEE: { zh: '古典學研究所', en: 'Institute of Classics', college: '人文社會學院', collegeEn: 'College of Humanities' },
  },
};
const catalog = buildCatalog([{ id: '11420', docs: withBriefs(docs20, briefs20) }, { id: '11410', docs: docs10 }], offerings);
const files: Record<string, unknown> = {
  'data/semesters.json': semesters,
  'data/syllabi-11420.json': { docs: docs20 },
  'data/syllabi-11410.json': { docs: docs10 },
  'data/briefs-11420.json': { briefs: briefs20 },
  'data/courses.json': catalog.courses,
  ...Object.fromEntries(catalog.history.map(h => [`data/history/${h.dept}.json`, h])),
};

/** 測試可暫停某個檔案的下載（模擬慢網路） */
const gates = new Map<string, Promise<void>>();
beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(async (u: URL | string) => {
    const key = String(u).replace(BASE, '');
    await gates.get(key);
    return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
  }));
});

beforeEach(() => localStorage.clear());

/** 既有測試以「全部年度」為範圍；預設的「本學期」另有測試 */
async function setup(attrs: Record<string, string> = {}, scope: 'now' | 'all' = 'all') {
  const host = document.createElement('div');
  for (const [k, v] of Object.entries(attrs)) host.setAttribute(k, v);
  document.body.append(host);
  const w = mount(host, BASE);
  await w.ready;
  if (scope !== 'now') await w.setScope(scope);
  const $ = (s: string) => w.root.querySelector(s) as HTMLElement;
  const $$ = (s: string) => [...w.root.querySelectorAll(s)] as HTMLElement[];
  const sel = (name: string) => $(`select[name="${name}"]`) as HTMLSelectElement;
  const check = (name: string, v: string) => { ($(`input[name="${name}"][value="${v}"]`) as HTMLInputElement).checked = true; };
  const titles = () => $$('article h3').map(e => e.textContent);
  return Object.assign(w, { $, $$, sel, check, titles });
}
const texts = (els: Iterable<Element>) => [...els].map(e => e.textContent);

describe('嵌入小工具', () => {
  it('以 Shadow DOM 掛載；課綱全文預設跟著開課期間；註明資料涵蓋期間', async () => {
    const w = await setup();
    expect(w.root).toBeInstanceOf(ShadowRoot);
    expect(texts(w.sel('syllabi').options)).toEqual(['跟著開課期間', '114 學年度第 2 學期', '114 學年度第 1 學期', '所有有課綱的學期', '不搜尋課綱內容']);
    expect(w.sel('syllabi').value).toBe('period');
    expect(w.$('.coverage')).toBeNull();
    expect(w.$('.status').textContent).toBe('110–114 學年度');
  });

  it('搜尋課綱全文：結果卡片有課名、科號、PDF 連結、命中標籤與 <mark>', async () => {
    const w = await setup();
    await w.search('AI');
    expect(w.$('.status').textContent).toBe('110–114 學年度：共 3 門課程符合');
    const first = w.$$('article')[0];
    expect(first.querySelector('h3')!.textContent).toBe('人工智慧導論');
    expect(first.querySelector('.meta')!.textContent).toContain('11420AAA 100100');
    expect(first.querySelector('.chip')!.textContent).toBe('AI · 5 處');
    expect(first.querySelector('mark')!.textContent).toBe('AI');
    expect(first.querySelector('a.pdf')!.getAttribute('href')).toBe('https://pdf.example/11420AAA 100100.pdf');
    expect(first.querySelector('a.pdf')!.getAttribute('rel')).toBe('noopener noreferrer');
    expect(first.querySelector('.hit summary')!.textContent).toBe('再顯示 2 段');
    expect(first.querySelector('.fulltext')).toBeNull(); // PDF 課綱不附全文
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

  it('各學期明細的「文字檔課綱」可點開，在該列下方顯示全文（純文字）', async () => {
    const w = await setup();
    await w.search('永續');
    const box = w.$$('article')[0].querySelector('details.history') as HTMLDetailsElement;
    box.open = true;
    box.dispatchEvent(new Event('toggle'));
    await vi.waitFor(() => expect(box.querySelector('tbody button.linkish')).not.toBeNull());
    const btn = box.querySelector('tbody button.linkish') as HTMLButtonElement;
    expect(btn.textContent).toBe('文字檔課綱');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    btn.click();
    const row = btn.closest('tr')!.nextElementSibling as HTMLElement;
    expect(row.classList.contains('text-row')).toBe(true);
    await vi.waitFor(() => expect(row.querySelector('.fulltext')!.textContent).toBe('一、課程說明\n永續發展<b>概論</b>'));
    expect(row.querySelector('b')).toBeNull();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    btn.click();
    expect(row.hidden).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
  });

  it('卡片顯示 TAG 與簡述；簡述過長先收合，可展開', async () => {
    const w = await setup();
    await w.search('深度學習');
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
    expect(card.querySelector('.desc')!.textContent).toBe('簡述介紹量子位元');
  });

  it('簡述查無資料（#N/A）的科號不會出現在搜尋結果', async () => {
    const w = await setup();
    await w.search('後殖民飲食');
    expect(w.titles()).toEqual([]);
    await w.search('外校課程');
    expect(w.titles()).toEqual([]);
  });

  it('切換課綱學期只搜尋那個學期的課綱；也可以不搜尋課綱', async () => {
    const w = await setup();
    w.sel('syllabi').value = '11410';
    await w.search('AI');
    expect(w.titles()).toEqual(['上學期的課']);
    w.sel('syllabi').value = 'none';
    await w.search('AI');
    expect(w.titles()).toEqual([]);
    expect(w.$('.status').textContent).toBe('110–114 學年度：沒有課程符合這些關鍵字。');
  });

  it('多學期時逐學期顯示：先出最新學期的結果，較早學期載完再更新', async () => {
    let release!: () => void;
    gates.set('data/syllabi-11410.json', new Promise<void>(r => { release = r; }));
    try {
      const w = await setup({}, 'now');
      const status = () => w.$('.status').textContent ?? '';
      const busy = () => (w.$('.loader') as HTMLElement);
      const done = w.search('人工智慧');
      await done;
      // 本學期只要最新學期，不受較早學期影響
      expect(status()).toContain('符合');
      expect(busy().hidden).toBe(true);
      const all = w.setScope('all');
      await vi.waitFor(() => expect(busy().textContent).toBe('還在載入較早學期'));
      expect(busy().hidden).toBe(false);
      expect(status()).toMatch(/目前 \d+ 門課程符合$/);
      expect(w.titles().length).toBeGreaterThan(0);
      release();
      await all;
      expect(busy().hidden).toBe(true);
      expect(status()).toContain('共');
    } finally {
      gates.clear();
    }
  });

  it('資料檔載入失敗時顯示錯誤訊息', async () => {
    const w = await setup();
    files['data/syllabi-11420.json.bak'] = files['data/syllabi-11420.json'];
    Reflect.deleteProperty(files, 'data/syllabi-11420.json');
    await w.search('AI');
    expect(w.$('.status').textContent).toContain('載入失敗');
    files['data/syllabi-11420.json'] = files['data/syllabi-11420.json.bak'];
  });
});

describe('新版搜尋介面', () => {
  it('預設只看本學期，還沒輸入條件時只顯示期間，不列範例關鍵字', async () => {
    const w = await setup({}, 'now');
    expect(w.$('.seg button[aria-pressed="true"]').textContent).toBe('114下');
    expect(w.$('.status').textContent).toBe('114 學年度第 2 學期');
    expect(w.$('.filters').hidden).toBe(true);
    expect(w.$$('.tip')).toHaveLength(0);
    await w.search('永續發展');
    expect(w.titles()).toEqual(['文字檔的課']);
    expect(w.$('.status').textContent).toBe('114 學年度第 2 學期：共 1 門課程符合');
    // 本學期沒開的歷年課程不會列出
    await w.search('古典');
    expect(w.titles()).toEqual([]);
    await w.setScope('all');
    expect(w.titles()).toEqual(['古典課程']);
  });

  it('課綱全文預設跟著開課期間：本學期只搜最新學期，全部年度搜所有學期；自己選了學期就固定', async () => {
    const w = await setup({}, 'now');
    await w.search('AI');
    expect(w.titles()).toEqual(['人工智慧導論', '<img src=x onerror="window.__xss=1">']);
    await w.setScope('all');
    expect(w.titles()).toEqual(['人工智慧導論', '<img src=x onerror="window.__xss=1">', '上學期的課']);
    w.sel('syllabi').value = '11420';
    w.sel('syllabi').dispatchEvent(new Event('change'));
    await w.search('AI');
    expect(w.titles()).toEqual(['人工智慧導論', '<img src=x onerror="window.__xss=1">']);
  });

  it('用教師姓名搜尋只比對開課期間內的授課教師：本學期換人教就不列出', async () => {
    // 人工智慧導論：114下 王老師、114上 陳老師、110上 王老師
    const w = await setup({}, 'now');
    await w.search('陳老師');
    expect(w.titles()).toEqual([]);
    await w.search('王老師');
    expect(w.titles()).toContain('人工智慧導論');
    await w.setScope('all');
    await w.search('陳老師');
    expect(w.titles()).toEqual(['人工智慧導論']);
    // 課名不受影響：不論誰教，課名符合就列出
    await w.setScope('now');
    await w.search('人工智慧導論');
    expect(w.titles()).toEqual(['人工智慧導論']);
  });

  it('用教師姓名搜尋時，卡片顯示該教師授課那一學期的完整科號與課綱', async () => {
    // 人工智慧導論：114下 王老師、114上 陳老師
    const w = await setup();
    await w.search('陳老師');
    const card = w.$$('article')[0];
    expect(card.querySelector('.meta .mono')!.textContent).toBe('11410AAA 100100');
    expect(card.querySelector('.meta')!.textContent).toContain('陳老師');
    expect((card.querySelector('a.pdf') as HTMLAnchorElement).href).toBe('https://pdf.example/11410AAA 100100.pdf'.replace(' ', '%20'));
  });

  const tick = () => new Promise(r => setTimeout(r, 400));
  const submit = (w: Awaited<ReturnType<typeof setup>>) => (w.$('form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));

  it('打字時不搜尋，按搜尋（送出表單）才查詢', async () => {
    const w = await setup();
    const input = w.$('input[name="q"]') as HTMLInputElement;
    input.value = 'AI';
    input.dispatchEvent(new Event('input'));
    await tick();
    expect(w.titles()).toEqual([]);
    submit(w);
    await vi.waitFor(() => expect(w.titles()).toEqual(['人工智慧導論', '<img src=x onerror="window.__xss=1">', '上學期的課']));
  });

  it('篩選面板裡的選單、勾選與教師姓名都要按面板底部的「搜尋」才生效', async () => {
    const w = await setup();
    (w.$('.filter-toggle') as HTMLButtonElement).click();
    w.sel('dept').value = 'CCC';
    w.sel('dept').dispatchEvent(new Event('change'));
    w.check('day', 'M');
    w.$('input[name="day"][value="M"]').dispatchEvent(new Event('change'));
    (w.$('input[name="teacher"]') as HTMLInputElement).value = '王';
    await tick();
    expect(w.titles()).toEqual([]);
    expect(w.$('.chips').hidden).toBe(true);
    expect(w.$('button.apply').textContent).toBe('搜尋');
    (w.$('button.apply') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(texts(w.$$('.chip-btn'))).toEqual(['CCC×', '教師：王×', '週一×']));
    expect(w.$('.filters').hidden).toBe(true);
    await vi.waitFor(() => expect(w.titles().sort()).toEqual(['上學期的課', '文字檔的課'])); // 都是 CCC、王老師、M3M4
  });

  it('按「搜尋」也會一併套用面板上的條件', async () => {
    const w = await setup();
    w.sel('dept').value = 'EEE';
    w.sel('dept').dispatchEvent(new Event('change'));
    submit(w);
    await vi.waitFor(() => expect(w.titles()).toEqual(['古典課程']));
  });

  it('面板底部的「搜尋」也會用上搜尋框裡新打的關鍵字', async () => {
    const w = await setup();
    (w.$('.filter-toggle') as HTMLButtonElement).click();
    (w.$('.input-wrap input') as HTMLInputElement).value = '古典';
    (w.$('button.apply') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(w.titles()).toEqual(['古典課程']));
    expect(w.$('.filters').hidden).toBe(true);
  });

  it('不套用就關閉面板時放棄草稿', async () => {
    const w = await setup();
    const toggle = w.$('.filter-toggle') as HTMLButtonElement;
    toggle.click();
    w.sel('dept').value = 'EEE';
    w.check('day', 'M');
    w.$('.filters').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(w.$('.filters').hidden).toBe(true);
    expect(w.sel('dept').value).toBe('');
    expect((w.$('input[name="day"][value="M"]') as HTMLInputElement).checked).toBe(false);
    toggle.click();
    w.sel('level').value = 'G';
    toggle.click(); // 再按一次「篩選」收起來
    expect(w.sel('level').value).toBe('');
    await tick();
    expect(w.titles()).toEqual([]);
  });

  it('套用的條件以標籤列出，按一下即可移除並重新搜尋', async () => {
    const w = await setup();
    w.sel('dept').value = 'CCC';
    (w.$('button.apply') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(w.titles().sort()).toEqual(['上學期的課', '文字檔的課']));
    expect(w.$('.filter-toggle .count').textContent).toBe('1');
    (w.$$('.chip-btn')[0] as HTMLButtonElement).click();
    await vi.waitFor(() => expect(w.$('.chips').hidden).toBe(true));
    expect(w.sel('dept').value).toBe('');
    expect(w.titles()).toEqual([]);
  });

  it('套用學年度或學期時切到「自訂」並列為一個條件；移除後回到本學期', async () => {
    const w = await setup();
    w.check('term', '1');
    (w.$('button.apply') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(w.titles().sort()).toEqual(['上學期的課', '人工智慧導論']));
    expect(w.$('.seg button[aria-pressed="true"]').textContent).toBe('自訂');
    expect(texts(w.$$('.chip-btn'))).toEqual(['110–114 學年度 上學期×']);
    (w.$$('.chip-btn')[0] as HTMLButtonElement).click();
    await vi.waitFor(() => expect(w.$('.seg button[aria-pressed="true"]').textContent).toBe('114下'));
    expect((w.$('input[name="term"][value="1"]') as HTMLInputElement).checked).toBe(false);
  });
});

describe('歷年開課紀錄', () => {
  it('用課名、教師搜得到沒有課綱的歷年課程，標示非近期開設與開課紀錄', async () => {
    const w = await setup();
    await w.search('古典');
    expect(w.titles()).toEqual(['古典課程']);
    const card = w.$$('article')[0];
    expect(texts(card.querySelectorAll('.badge'))).toEqual(['非近期開設']);
    expect(card.querySelector('.last')!.textContent).toBe('最近 110下 · 1 個學期');
    expect(card.querySelector('.strip')!.getAttribute('aria-label')).toBe('開課紀錄（1 個學期）：110下');
    expect(card.querySelectorAll('.strip .cell.on')).toHaveLength(1);
    expect(card.querySelector('.meta')!.textContent).toBe('古典學研究所11020EEE 500000林老師2 學分中文授課研究所');
    expect(card.querySelector('a.pdf, .kind')).toBeNull();
    await w.search('林老師');
    expect(w.titles()).toEqual(['古典課程']);
  });

  it('同一門課的不同學期合併成一列，列出各學期並附最近的課綱', async () => {
    const w = await setup();
    await w.search('人工智慧導論');
    expect(w.$('.status').textContent).toBe('110–114 學年度：共 1 門課程符合');
    const card = w.$$('article')[0];
    expect(card.querySelector('.strip')!.getAttribute('aria-label')).toBe('開課紀錄（3 個學期）：110上、114上、114下');
    // 114下是最新學期：標示本學期開設，學期條的最新一格加框
    expect(texts(card.querySelectorAll('.badge'))).toEqual(['本學期開設']);
    expect(card.querySelectorAll('.strip .cell.cur')).toHaveLength(1);
    expect(card.querySelector('.last')!.textContent).toBe('最近 114下 · 3 個學期');
    expect(card.querySelector('.syl-sem')!.textContent).toBe('114下課綱');
    expect(card.querySelector('.time')!.textContent).toBe('週一 3–4');
    expect(card.querySelector('.time')!.getAttribute('title')).toBe('M3M4');
    expect(card.querySelector('.meta')!.textContent).toContain('人工智慧學系');
    expect(card.querySelector('.meta')!.textContent).toContain('大學部');
  });

  it('展開「各學期明細」才載入該系所的檔案，附「僅供參考」說明', async () => {
    const w = await setup();
    await w.search('人工智慧導論');
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    const before = fetchMock.mock.calls.filter(c => String(c[0]).includes('history/')).length;
    const box = w.$$('article')[0].querySelector('details.history') as HTMLDetailsElement;
    box.open = true;
    box.dispatchEvent(new Event('toggle'));
    await vi.waitFor(() => expect(box.querySelectorAll('tbody tr')).toHaveLength(3));
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('history/')).length).toBe(before + 1);
    expect([...box.querySelectorAll('tbody tr')].map(tr => texts(tr.querySelectorAll('td')))).toEqual([
      ['114 學年度第 2 學期', 'AAA 100100', '王老師', 'M3M4', '3', 'PDF'],
      ['114 學年度第 1 學期', 'AAA 100100', '陳老師', 'T3T4', '3', 'PDF'],
      ['110 學年度第 1 學期', 'AAA 100100', '王老師', '', '3', '—'],
    ]);
    expect(box.querySelector('.hint')!.textContent).toBe('歷年開課紀錄供參，未來實際開設情形仍以各學期公告為準。');
  });
});

describe('新版開課資料的備註', () => {
  it('卡片列出 AIA、X-Class、遠距、通識類別；擋修資訊依課務組要求暫不顯示', async () => {
    const w = await setup();
    await w.search('希臘文選讀');
    const card = w.$$('article')[0];
    expect(texts(card.querySelectorAll('.meta .tag'))).toEqual(['AIA 課程', 'X-Class', '遠距：面授+同步', '選修通識(人文學領域)']);
    expect(card.querySelector('.time')!.textContent).toBe('週四 7–8');
    const box = card.querySelector('details.history') as HTMLDetailsElement;
    box.open = true;
    box.dispatchEvent(new Event('toggle'));
    await vi.waitFor(() => expect(box.querySelector('.note-row')).not.toBeNull());
    expect(box.querySelector('.note-row')!.textContent).toBe('AIA 課程 · X-Class · 遠距：面授+同步 · 選修通識(人文學領域)');
    expect(box.textContent).not.toContain('擋修');
  });

  it('英文模式用英文的遠距與通識類別', async () => {
    const w = await setup({ 'data-lang': 'en' });
    await w.search('希臘文選讀');
    const card = w.$$('article')[0];
    expect(texts(card.querySelectorAll('.meta .tag'))).toEqual(['AIA course', 'X-Class', 'Distance learning: In-person / Sync', 'Elective GE course (Humanities)']);
    const box = card.querySelector('details.history') as HTMLDetailsElement;
    box.open = true;
    box.dispatchEvent(new Event('toggle'));
    await vi.waitFor(() => expect(box.querySelector('.note-row')).not.toBeNull());
    expect(box.querySelector('.note-row')!.textContent).toBe('AIA course · X-Class · Distance learning: In-person / Sync · Elective GE course (Humanities)');
  });
});

describe('進階篩選', () => {
  it('沒有關鍵字也能只用篩選條件列出課程', async () => {
    const w = await setup();
    w.sel('dept').value = 'CCC';
    await w.search('');
    expect(w.titles().sort()).toEqual(['上學期的課', '文字檔的課']);
    expect(w.$('.filter-toggle .count').textContent).toBe('1');
    expect(texts(w.$$('.chip-btn'))).toEqual(['CCC×']);
  });

  it('學院：系所選單只列該學院的系所', async () => {
    const w = await setup();
    w.sel('college').value = '人文社會學院';
    w.sel('college').dispatchEvent(new Event('change'));
    await w.search('');
    expect(texts(w.sel('dept').options)).toEqual(['全部系所', 'EEE 古典學研究所']);
    expect(w.titles()).toEqual(['古典課程']);
  });

  it('學年度範圍與學期', async () => {
    const w = await setup();
    w.sel('from').value = '114';
    w.sel('from').dispatchEvent(new Event('change')); // 改學年度時開課期間切到「自訂」
    await w.search('古典');
    expect(w.$('.status').textContent).toBe('114 學年度：沒有課程符合這些關鍵字。');
    w.sel('from').value = '';
    w.check('term', '1');
    await w.search('古典');
    expect(w.titles()).toEqual([]);
    w.check('term', '2');
    await w.search('古典');
    expect(w.titles()).toEqual(['古典課程']);
  });

  it('學制、授課語言、學分、教師', async () => {
    const w = await setup();
    expect(texts(w.sel('level').options)).toEqual(['不限', '大學部', '研究所']);
    w.sel('level').value = 'G';
    await w.search('人工智慧導論, 古典');
    expect(w.titles()).toEqual(['古典課程']);
    w.sel('level').value = '';
    w.sel('lang').value = '英';
    await w.search('人工智慧導論, 古典');
    expect(w.titles()).toEqual(['人工智慧導論']);
    w.sel('lang').value = '';
    w.sel('credits').value = '2';
    await w.search('人工智慧導論, 古典');
    expect(w.titles()).toEqual(['古典課程']);
    w.sel('credits').value = '';
    (w.$('input[name="teacher"]') as HTMLInputElement).value = '陳';
    await w.search('人工智慧導論, 古典');
    expect(w.titles()).toEqual(['人工智慧導論']);
  });

  it('星期、時段：只有已公告課綱的學期有上課時間', async () => {
    const w = await setup();
    w.check('day', 'T');
    await w.search('人工智慧導論, 古典');
    expect(w.titles()).toEqual(['人工智慧導論']); // 114 上學期 T3T4
    w.check('part', 'evening');
    await w.search('人工智慧導論, 古典');
    expect(w.titles()).toEqual([]);
  });

  it('清除篩選', async () => {
    const w = await setup();
    w.sel('dept').value = 'EEE';
    w.check('day', 'M');
    await w.search('AI');
    (w.$('button.clear') as HTMLButtonElement).click();
    await w.search('AI');
    expect(w.$('.status').textContent).toBe('110–114 學年度：共 3 門課程符合');
    expect(w.$('.filter-toggle .count').hidden).toBe(true);
    expect(w.$('.chips').hidden).toBe(true);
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
    expect(w.$('label').textContent).toBe('Keywords');
    expect(w.$('button.btn').textContent).toBe('Search');
    expect(texts(w.sel('syllabi').options)).toEqual(['Same as course period', 'Spring 2026', 'Fall 2025', 'All semesters with syllabi', 'Do not search syllabi']);
    expect(w.$('.status').textContent).toBe('2021–2026: 3 courses match');
    const [first, second] = w.$$('article');
    expect(first.querySelector('h3')!.textContent).toBe('Introduction to Artificial Intelligence');
    expect(first.querySelector('.alt-name')!.textContent).toBe('人工智慧導論');
    expect(first.querySelector('a.pdf')!.textContent).toBe('Open PDF');
    expect(first.querySelector('.chip')!.textContent).toBe('AI · 5 matches');
    expect(first.querySelector('.desc .label')!.textContent).toBe('Description');
    expect(texts(first.querySelectorAll('.badge'))).toEqual(['Offered this semester']);
    expect(first.querySelector('.syl-sem')!.textContent).toBe('Spring 2026 syllabus');
    expect(first.querySelector('.time')!.textContent).toBe('Mon 3–4');
    expect(first.querySelector('.strip')!.getAttribute('aria-label')).toBe('Offered in 3 semesters: Fall 2021, Fall 2025, Spring 2026');
    expect(first.querySelector('.meta')!.textContent).toContain('Department of AI');
    // 沒有英文課名的課退回中文課名
    expect(second.querySelector('h3')!.textContent).toBe('<img src=x onerror="window.__xss=1">');
    expect(second.querySelector('.alt-name')).toBeNull();
    expect(w.$('.filter-toggle').textContent).toBe('Filters');
    expect(texts(w.$$('.seg button'))).toEqual(['Spring 2026', 'Last 3 years', 'All years', 'Custom']);
    expect(texts(w.sel('from').options)).toEqual(['—', '2025–26', '2021–22']);
  });

  it('切回中文後恢復原本的介面', async () => {
    const w = await setup();
    await w.search('AI');
    w.setLang('en');
    w.setLang('zh');
    expect(w.$('.status').textContent).toBe('110–114 學年度：共 3 門課程符合');
    expect(w.$$('article')[0].querySelector('h3')!.textContent).toBe('人工智慧導論');
    // 中文介面也同步顯示英文課名（中文為主、英文為輔）
    expect(w.$$('article')[0].querySelector('.alt-name')!.textContent).toBe('Introduction to Artificial Intelligence');
    expect(w.$$('article')[0].querySelector('.alt-name')!.getAttribute('lang')).toBe('en');
    // 沒有英文課名的課只顯示中文
    expect(w.$$('article')[1].querySelector('.alt-name')).toBeNull();
  });

  it('記住選擇：下次載入沿用上次的語言', async () => {
    (await setup()).setLang('en');
    const w = await setup();
    expect(w.lang).toBe('en');
    expect(w.$('.status').textContent).toBe('2021–2026');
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

  it('首頁版面：語言由外層按鈕切換，沒搜尋時不顯示學期標題，並通知外層是否有搜尋條件', async () => {
    const seen: boolean[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail.active);
    document.body.addEventListener('nss-searchchange', listen);
    const w = await setup({ 'data-layout': 'home' });
    expect(w.$('.lang-bar')).toBeNull();
    expect(w.$('.status').textContent).toBe('');
    (w.root as ShadowRoot).host.dispatchEvent(new CustomEvent('nss-setlang', { detail: { lang: 'en' } }));
    expect(w.lang).toBe('en');
    expect(seen.at(-1)).toBe(false);
    await w.search('人工智慧');
    expect(seen.at(-1)).toBe(true);
    expect(w.$('.status').textContent).not.toBe('');
    document.body.removeEventListener('nss-searchchange', listen);
  });

  it('嵌入版不受首頁版面影響', async () => {
    const w = await setup();
    expect(w.$('.lang-bar .lang-toggle')).not.toBeNull();
    expect(w.$('.status').textContent).not.toBe('');
  });
});
