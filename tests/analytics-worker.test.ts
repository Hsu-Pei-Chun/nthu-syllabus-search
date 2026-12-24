import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
// @ts-expect-error 純 JS 的 Worker，沒有型別
import worker, { countsOf, taipeiDay } from '../worker/analytics/index.js';
import { cleanKeyword } from '../src/keyword.ts';

/** 以真正的 SQLite 模擬 D1 */
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('worker/analytics/schema.sql', 'utf8'));
  const stmt = (sql: string, args: (string | number)[] = []) => ({
    bind: (...a: (string | number)[]) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => { db.prepare(sql).run(...args); },
  });
  return { db, prepare: (sql: string) => stmt(sql), batch: (list: ReturnType<typeof stmt>[]) => Promise.all(list.map(s => s.all())) };
}

const ORIGIN = 'https://curricul.site.nthu.edu.tw';
const AUTH = { fetch: async (_: string, init: { headers: { Authorization: string } }) => new Response('', { status: init.headers.Authorization === 'Bearer good' ? 200 : 401 }) };
let env: { DB: ReturnType<typeof d1>; AUTH: typeof AUTH; LIMIT?: object };
const call = (path: string, init: RequestInit = {}) =>
  worker.fetch(new Request(`https://w.example${path}`, { ...init, headers: { Origin: ORIGIN, ...(init.headers ?? {}) } }), env) as Promise<Response>;
const send = (event: unknown, headers = {}) => call('/e', { method: 'POST', body: JSON.stringify(event), headers });
const admin = (path: string, body?: object) => call(path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { Authorization: 'Bearer good' } });
const search = (k: string, o: object = {}) => send({ t: 'search', q: [{ k }], f: ['scope:now'], ...o });
const times = async (n: number, f: () => Promise<unknown>) => { for (let i = 0; i < n; i++) await f(); };
const rows = () => env.DB.db.prepare('SELECT kind, day, key, n FROM counts ORDER BY kind, key').all() as { kind: string; day: string; key: string; n: number }[];

beforeEach(() => { env = { DB: d1(), AUTH }; vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T17:30:00Z') }); });
afterEach(() => { vi.useRealTimers(); });

describe('關鍵字清理', () => {
  it('整理空白與全形，保留一般關鍵字與科號', () => {
    expect(cleanKeyword('  ＡＩ　 導論 ')).toBe('AI 導論');
    expect(cleanKeyword('11520CS 135501')).toBe('11520CS 135501');
  });
  it('像個人資料、網址或太長的內容不列入', () => {
    for (const k of ['someone@example.com', '112062123', 'A123456789', '0912-345-678', '+886 912 345 678', 'https://example.com', '字'.repeat(41), ' ']) expect(cleanKeyword(k)).toBe('');
  });
});

describe('收統計', () => {
  it('加總成台灣日期的每日次數，沒有逐筆紀錄', async () => {
    expect(taipeiDay(Date.now())).toBe('2026-12-25');
    await search('Python');
    await search('python', { empty: true });
    expect(rows()).toEqual([
      { kind: 'f', day: '2026-12-25', key: 'scope:now', n: 2 },
      { kind: 'q', day: '2026-12-25', key: 'Python', n: 2 },
      { kind: 'q0', day: '2026-12-25', key: 'python', n: 1 },
      { kind: 's', day: '2026-12-25', key: '', n: 2 },
      { kind: 's0', day: '2026-12-25', key: '', n: 1 },
    ]);
  });
  it('個人資料只計搜尋次數，不存內容；熱門搜尋點進來的分開計', () => {
    expect(countsOf({ t: 'search', q: [{ k: '112062123' }] })).toEqual([['s', '']]);
    expect(countsOf({ t: 'search', q: [{ k: '統計' }], popular: true })).toEqual([['s', ''], ['sp', ''], ['qp', '統計']]);
  });
  it('另外設了篩選條件而找不到時，不算「搜了卻找不到」', () => {
    expect(countsOf({ t: 'search', q: [{ k: '統計' }], empty: true, filtered: true }).map((x: string[]) => x[0])).toEqual(['s', 's0', 'q']);
  });
  it('點開課程只收課程鍵格式；亂填的內容不存', () => {
    expect(countsOf({ t: 'open', k: 'CS  4601|人工智慧概論' })).toEqual([['c', 'CS  4601|人工智慧概論']]);
    for (const e of [{ t: 'open', k: '<script>' }, { t: 'open' }, { t: 'x' }, null, 5]) expect(countsOf(e)).toEqual([]);
    expect(countsOf({ t: 'search', q: 'x', f: ['<b>', 3, 'dept:CS', 'dept:CS'] })).toEqual([['s', ''], ['f', 'dept:CS']]);
  });
  it('其他網站、壞掉的內容、超過流量上限時拒絕', async () => {
    expect((await send({ t: 'search' }, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await call('/e', { method: 'POST', body: '{' })).status).toBe(400);
    expect((await call('/e', { method: 'POST', body: JSON.stringify({ t: 'search', x: 'a'.repeat(2000) }) })).status).toBe(400);
    env.LIMIT = { limit: async () => ({ success: false }) };
    expect((await search('統計')).status).toBe(429);
    expect(rows()).toEqual([]);
  });
});

describe('熱門搜尋', () => {
  const words = async () => ((await (await call('/popular')).json()) as { words: string[] }).words;
  beforeEach(async () => {
    await times(12, () => search('統計'));
    await times(11, () => search('潛水', { empty: true }));
    await times(14, () => send({ t: 'search', q: [{ k: '王小明', teacher: true }] }));
    await times(10, () => search('電影'));
    await times(9, () => search('冷門'));
  });
  it('預設關閉；開啟後不含教師姓名、找不到課與次數不足的', async () => {
    expect(await words()).toEqual([]);
    await admin('/popular', { on: true });
    expect(await words()).toEqual(['統計', '電影']);
  });
  it('隱藏後立即拿掉，可以恢復', async () => {
    await admin('/popular', { on: true });
    await admin('/hidden', { word: '統計', hidden: true });
    expect(await words()).toEqual(['電影']);
    await admin('/hidden', { word: '統計', hidden: false });
    expect(await words()).toEqual(['統計', '電影']);
  });
  it('一小時內用算好的結果，之後重算', async () => {
    await admin('/popular', { on: true });
    await times(20, () => search('日文'));
    expect(await words()).toEqual(['統計', '電影']);
    vi.setSystemTime(Date.now() + 3600_001);
    expect(await words()).toEqual(['日文', '統計', '電影']);
  });
});

describe('報表', () => {
  it('沒登入或登入過期時看不到，也不能改設定', async () => {
    for (const [path, method] of [['/report?from=2026-12-01&to=2026-12-25', 'GET'], ['/hidden', 'POST'], ['/popular', 'POST']]) {
      expect((await call(path, { method })).status).toBe(401);
      expect((await call(path, { method, headers: { Authorization: 'Bearer bad' } })).status).toBe(401);
    }
  });
  it('依期間加總；少於 5 次的關鍵字不列出', async () => {
    vi.setSystemTime(new Date('2026-11-01T04:00:00Z'));
    await times(6, () => search('舊的'));
    vi.setSystemTime(new Date('2026-12-24T04:00:00Z'));
    await times(6, () => search('統計'));
    await times(5, () => search('潛水', { empty: true }));
    await times(4, () => search('少見'));
    await times(5, () => send({ t: 'search', q: [{ k: '王小明', teacher: true }] }));
    await search('統計', { popular: true });
    await send({ t: 'open', k: 'CS  4601|人工智慧概論' });
    const r = await (await admin('/report?from=2026-12-01&to=2026-12-31')).json();
    expect(r).toMatchObject({
      days: [{ day: '2026-12-24', searches: 21, popular: 1, empty: 5 }], opens: 1,
      keywords: [{ key: '統計', n: 6, teacher: false }, { key: '潛水', n: 5, teacher: false }, { key: '王小明', n: 5, teacher: true }],
      courses: [{ key: 'CS  4601|人工智慧概論', n: 1 }], misses: [{ key: '潛水', n: 5 }], hidden: [], popular: { on: false },
    });
    expect((await admin('/report?from=2026-12-31&to=2026-12-01')).status).toBe(400);
    expect((await admin('/report?from=x&to=y')).status).toBe(400);
  });
  it('每天刪除超過一年的統計', async () => {
    vi.setSystemTime(new Date('2025-12-01T04:00:00Z'));
    await search('舊的');
    vi.setSystemTime(new Date('2026-12-24T04:00:00Z'));
    await search('新的');
    await worker.scheduled({}, env);
    expect(rows().filter(r => r.kind === 'q').map(r => r.key)).toEqual(['新的']);
  });
});
