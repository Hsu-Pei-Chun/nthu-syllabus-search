import { describe, it, expect } from 'vitest';
import { buildCatalog, courseKey, courseNoOf, deptOf, groupByCourse, isActive, matches, parseTime, statusOf } from '../src/catalog.ts';
import { prepare, search, type Doc } from '../src/search.ts';

const doc = (code: string, name: string, extra: Partial<Doc> = {}): Doc =>
  ({ code, name, nameEn: '', teacher: '王老師', time: 'M3M4', pdfUrl: '', text: '', ...extra });

describe('科號拆解', () => {
  it('系所、課號與同一門課的識別', () => {
    expect(deptOf('11510AES 450100')).toBe('AES');
    expect(deptOf('11510CS  135501')).toBe('CS');
    expect(courseNoOf('11510CS  135501')).toBe('CS  1355');
    // 不同學期、不同班，課名相同 → 同一門課；課名不同 → 不同門
    expect(courseKey('11510CS  135501', '計算機程式設計一')).toBe(courseKey('11420CS  135500', '計算機程式設計一'));
    expect(courseKey('11510CS  135501', 'A')).not.toBe(courseKey('11510CS  135501', 'B'));
  });
});

describe('上課時間', () => {
  it('拆成星期與節次，並歸類時段', () => {
    expect(parseTime('W2W3W4')).toEqual([
      { day: 'W', period: '2', part: 'morning' }, { day: 'W', period: '3', part: 'morning' }, { day: 'W', period: '4', part: 'morning' },
    ]);
    expect(parseTime('Mn T5 Ra').map(s => s.part)).toEqual(['noon', 'afternoon', 'evening']);
    expect(parseTime('')).toEqual([]);
  });
});

describe('篩選', () => {
  const d = doc('11510CS  135501', '程式設計', { teacher: '胡敏君,羅婈', time: 'M7M8R6', credits: '3', lang: '英' });

  it('系所、教師（部分符合）、學分、授課語言', () => {
    expect(matches(d, { dept: 'CS' })).toBe(true);
    expect(matches(d, { dept: 'EE' })).toBe(false);
    expect(matches(d, { teacher: '羅' })).toBe(true);
    expect(matches(d, { teacher: '陳' })).toBe(false);
    expect(matches(d, { credits: '3' })).toBe(true);
    expect(matches(d, { credits: '2' })).toBe(false);
    expect(matches(d, { lang: '英' })).toBe(true);
    expect(matches(d, { lang: '中' })).toBe(false);
  });

  it('星期、時段：上課時間要全部落在所選範圍內', () => {
    expect(matches(d, { days: ['M', 'R'] })).toBe(true);
    expect(matches(d, { days: ['M'] })).toBe(false); // 週四也有課
    expect(matches(d, { parts: ['afternoon'] })).toBe(true);
    expect(matches(d, { parts: ['morning'] })).toBe(false);
    expect(matches({ ...d, time: '' }, { days: ['M'] })).toBe(false);
  });

  it('沒有任何條件時不算啟用', () => {
    expect(isActive({})).toBe(false);
    expect(isActive({ teacher: '  ', days: [] })).toBe(false);
    expect(isActive({ parts: ['noon'] })).toBe(true);
  });

  it('搜尋時套用篩選；沒有關鍵字但有篩選時列出所有符合的課', () => {
    const index = prepare([d, doc('11510EE  200000', '電路學', { text: '程式' })]);
    expect(search(index, '程式', x => matches(x, { dept: 'EE' })).results.map(r => r.code)).toEqual(['11510EE  200000']);
    expect(search(index, '', x => matches(x, { dept: 'CS' })).results.map(r => [r.code, r.total])).toEqual([['11510CS  135501', 0]]);
    expect(search(index, '').results).toEqual([]);
  });
});

describe('跨學期彙整', () => {
  const sems = [
    { id: '11510', docs: [doc('11510CS  135501', '程式設計', { teacher: '甲', pdfUrl: 'https://p/1.pdf' }), doc('11510CS  135502', '程式設計', { teacher: '乙', text: '全文' })] },
    { id: '11420', docs: [doc('11420CS  135500', '程式設計', { teacher: '甲', credits: '3' })] },
    { id: '11210', docs: [doc('11210EE  100000', '電路學')] },
    // 超過 10 個學年度的不收
    { id: '10510', docs: [doc('10510EE  100000', '電路學')] },
  ];
  const { courses, history } = buildCatalog(sems);

  it('只收最近 10 個學年度；每門課記下開過的學期（新到舊，同學期多班只算一次）', () => {
    expect(courses).toMatchObject({ latest: '11510', recentFrom: 113, keepFrom: 106, semesters: ['11510', '11420', '11210'] });
    expect(courses.courses).toEqual([
      { k: 'CS  1355|程式設計', nameEn: '', sems: ['11510', '11420'] },
      { k: 'EE  1000|電路學', nameEn: '', sems: ['11210'] },
    ]);
  });

  it('各系所一個歷年明細檔，每次開課一筆（新到舊）', () => {
    expect(history.map(h => h.dept)).toEqual(['CS', 'EE']);
    expect(history[0].courses['CS  1355|程式設計']).toEqual([
      { sem: '11510', code: '11510CS  135501', teacher: '甲', time: 'M3M4', credits: '', pdfUrl: 'https://p/1.pdf', text: false },
      { sem: '11510', code: '11510CS  135502', teacher: '乙', time: 'M3M4', credits: '', pdfUrl: '', text: true },
      { sem: '11420', code: '11420CS  135500', teacher: '甲', time: 'M3M4', credits: '3', pdfUrl: '', text: false },
    ]);
  });

  it('開課概況：最近開課學期、開過幾個學期、近 3 年是否開過', () => {
    expect(statusOf(courses.courses[0], courses)).toEqual({ latest: '11510', times: 2, recent: true });
    expect(statusOf(courses.courses[1], courses)).toEqual({ latest: '11210', times: 1, recent: false });
    expect(statusOf(undefined, courses)).toBeNull();
  });

  it('多學期的搜尋結果依同一門課合併，以命中最多的一筆為代表', () => {
    const r = (code: string, name: string, total: number) => ({ code, name, total });
    const rows = groupByCourse([
      { sem: '11510', results: [r('11510CS  135501', 'A', 1), r('11510CS  135502', 'A', 1), r('11510EE  100000', 'B', 2)] },
      { sem: '11420', results: [r('11420CS  135500', 'A', 5)] },
    ]);
    expect(rows.map(x => [x.key, x.best.code, x.sems])).toEqual([
      ['CS  1355|A', '11420CS  135500', ['11510', '11420']],
      ['EE  1000|B', '11510EE  100000', ['11510']],
    ]);
    expect(rows[0].items).toHaveLength(3);
  });
});
