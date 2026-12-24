// Cloudflare Worker：搜尋統計。
//
// 搜尋頁（公開）：
//   POST /e        記一次搜尋或一次點開課程（內容見 countsOf）
//   GET  /popular  熱門搜尋的關鍵字；管理者沒有開啟時是空的
// 管理者（登入憑證由上傳服務 nthu-syllabus-upload 驗證）：
//   GET  /report?from=YYYY-MM-DD&to=YYYY-MM-DD
//   POST /hidden   { word, hidden }
//   POST /popular  { on }
//
// 隱私：收到後直接加總成「某天某項目幾次」，不存逐筆紀錄，也不讀取或儲存 IP、瀏覽器資訊。
// 部署：見 README「搜尋分析」一節。（這個檔只能 export 函式，Workers 不接受其他型別。）
import { cleanKeyword } from '../../src/keyword.ts';

const DEFAULT_ORIGINS = 'https://hsu-pei-chun.github.io https://curricul.site.nthu.edu.tw';
const KEEP_DAYS = 365;
/** 少於這個次數的關鍵字不列入報表，避免列出只有一兩個人搜的內容 */
const MIN_REPORT = 5;
/** 熱門搜尋：近 30 天、至少 10 次、最多 8 個 */
const POPULAR = { days: 30, min: 10, max: 8, refreshMs: 3600_000 };

const KIND = {
  search: 's', popularSearch: 'sp', emptySearch: 's0', open: 'c', // 合計（key 為空字串）；open 的 key 是課程
  keyword: 'q', keywordEmpty: 'q0', keywordTeacher: 'qt', keywordPopular: 'qp',
  filter: 'f',
};

export const taipeiDay = (ms) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** 一個事件要加 1 的項目 [kind, key]；格式不對時是空陣列 */
export function countsOf(e) {
  if (e?.t === 'open') {
    // 課程鍵：課號（系所 4 碼＋編號）|課名
    const k = typeof e.k === 'string' ? e.k : '';
    return /^[A-Z][A-Z ]{3}[\w ]{1,8}\|[^\p{Cc}<>]{1,100}$/u.test(k) ? [[KIND.open, k]] : [];
  }
  if (e?.t !== 'search') return [];
  const out = [[KIND.search, '']];
  if (e.popular === true) out.push([KIND.popularSearch, '']);
  if (e.empty === true) out.push([KIND.emptySearch, '']);
  const seen = new Set();
  for (const w of Array.isArray(e.q) ? e.q.slice(0, 5) : []) {
    const k = typeof w?.k === 'string' ? cleanKeyword(w.k) : '';
    if (!k || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    // 從熱門搜尋點進來的另外計，才不會越熱門越熱門
    if (e.popular === true) { out.push([KIND.keywordPopular, k]); continue; }
    out.push([KIND.keyword, k]);
    // 另外設了篩選條件而找不到時，不代表沒有這門課
    if (e.empty === true && e.filtered !== true) out.push([KIND.keywordEmpty, k]);
    if (w.teacher === true) out.push([KIND.keywordTeacher, k]);
  }
  for (const f of new Set(Array.isArray(e.f) ? e.f.slice(0, 20) : [])) {
    if (typeof f === 'string' && /^[a-z]+:[\p{L}\p{N} _-]{0,30}$/u.test(f)) out.push([KIND.filter, f]);
  }
  return out;
}

async function record(env, event) {
  const day = taipeiDay(Date.now());
  const items = countsOf(event);
  if (!items.length) return;
  const add = env.DB.prepare('INSERT INTO counts (kind, day, key, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (kind, day, key) DO UPDATE SET n = n + 1');
  await env.DB.batch(items.map(([kind, key]) => add.bind(kind, day, key)));
}

const setting = async (env, key) => (await env.DB.prepare('SELECT value FROM settings WHERE key = ?1').bind(key).first())?.value;
const saveSetting = (env, key, value) => env.DB.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2').bind(key, value).run();

/** 依目前的統計重算熱門搜尋：排除管理者隱藏的、教師姓名、多半找不到課的 */
async function computePopular(env) {
  const from = addDays(taipeiDay(Date.now()), 1 - POPULAR.days);
  const { results } = await env.DB.prepare(`
    SELECT q.key AS word FROM (SELECT key, SUM(n) AS n FROM counts WHERE kind = 'q' AND day >= ?1 GROUP BY key) q
    LEFT JOIN (SELECT key, SUM(n) AS n FROM counts WHERE kind = 'q0' AND day >= ?1 GROUP BY key) z ON z.key = q.key
    LEFT JOIN (SELECT key, SUM(n) AS n FROM counts WHERE kind = 'qt' AND day >= ?1 GROUP BY key) t ON t.key = q.key
    WHERE q.n >= ?2 AND COALESCE(z.n, 0) * 2 < q.n AND COALESCE(t.n, 0) * 2 < q.n
      AND NOT EXISTS (SELECT 1 FROM hidden h WHERE h.word = q.key)
    ORDER BY q.n DESC, q.key LIMIT ?3`).bind(from, POPULAR.min, POPULAR.max).all();
  const words = results.map(r => r.word);
  await saveSetting(env, 'popular', JSON.stringify({ at: Date.now(), words }));
  return words;
}

async function popularWords(env) {
  if (await setting(env, 'popular_on') !== '1') return [];
  const saved = JSON.parse(await setting(env, 'popular') ?? 'null');
  return saved && Date.now() - saved.at < POPULAR.refreshMs ? saved.words : computePopular(env);
}

async function report(env, from, to) {
  const top = (kind, min, limit) => env.DB.prepare(
    'SELECT key, SUM(n) AS n FROM counts WHERE kind = ?1 AND day BETWEEN ?2 AND ?3 GROUP BY key HAVING SUM(n) >= ?4 ORDER BY SUM(n) DESC, key LIMIT ?5',
  ).bind(kind, from, to, min, limit);
  const [days, opens, keywords, teachers, courses, misses, filters, hidden] = (await env.DB.batch([
    env.DB.prepare("SELECT day, kind, n FROM counts WHERE kind IN ('s', 'sp', 's0') AND day BETWEEN ?1 AND ?2 ORDER BY day").bind(from, to),
    env.DB.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM counts WHERE kind = 'c' AND day BETWEEN ?1 AND ?2").bind(from, to),
    top(KIND.keyword, MIN_REPORT, 200),
    top(KIND.keywordTeacher, 1, 1000),
    top(KIND.open, 1, 200),
    top(KIND.keywordEmpty, MIN_REPORT, 100),
    top(KIND.filter, 1, 200),
    env.DB.prepare('SELECT word FROM hidden ORDER BY word'),
  ])).map(r => r.results);
  const teacherN = new Map(teachers.map(r => [r.key.toLowerCase(), r.n]));
  const byDay = new Map();
  for (const r of days) {
    const d = byDay.get(r.day) ?? { day: r.day, searches: 0, popular: 0, empty: 0 };
    d[{ s: 'searches', sp: 'popular', s0: 'empty' }[r.kind]] = r.n;
    byDay.set(r.day, d);
  }
  const rows = (list) => list.map(r => ({ key: r.key, n: r.n }));
  return {
    from, to,
    days: [...byDay.values()],
    opens: opens[0].n,
    keywords: keywords.map(r => ({ key: r.key, n: r.n, teacher: (teacherN.get(r.key.toLowerCase()) ?? 0) * 2 >= r.n })),
    courses: rows(courses), misses: rows(misses), filters: rows(filters),
    hidden: hidden.map(r => r.word),
    popular: { on: await setting(env, 'popular_on') === '1', words: await computePopular(env) },
  };
}

function cors(env, request) {
  const allowed = String(env.ALLOWED_ORIGIN || DEFAULT_ORIGINS).split(/[\s,]+/);
  const origin = request.headers.get('Origin') ?? '';
  return {
    ok: allowed.includes(origin),
    headers: {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  };
}
const json = (headers, body, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } });

async function signedIn(env, request) {
  const auth = request.headers.get('Authorization');
  if (!auth) return false;
  return (await env.AUTH.fetch('https://auth/me', { headers: { Authorization: auth } })).ok;
}

export default {
  async fetch(request, env) {
    const { ok, headers: h } = cors(env, request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const { pathname, searchParams } = new URL(request.url);
    const route = `${request.method} ${pathname}`;

    if (route === 'POST /e') {
      if (!ok) return json(h, { message: '不允許的來源' }, 403);
      if (env.LIMIT && !(await env.LIMIT.limit({ key: 'all' })).success) return json(h, { message: '流量過大' }, 429);
      const text = await request.text();
      let event;
      try { event = text.length <= 2000 ? JSON.parse(text) : null; } catch { event = null; }
      if (!event) return json(h, { message: '格式不對' }, 400);
      await record(env, event);
      return new Response(null, { status: 204, headers: h });
    }
    if (route === 'GET /popular') return json(h, { words: await popularWords(env) }, 200, 'public, max-age=600');

    if (!['GET /report', 'POST /hidden', 'POST /popular'].includes(route)) return json(h, { message: 'not found' }, 404);
    if (!await signedIn(env, request)) return json(h, { message: '請重新登入' }, 401);

    if (route === 'GET /report') {
      const from = searchParams.get('from'), to = searchParams.get('to');
      if (!isDay(from) || !isDay(to) || from > to) return json(h, { message: '日期不對' }, 400);
      return json(h, await report(env, from, to));
    }
    const body = await request.json().catch(() => null);
    if (route === 'POST /hidden') {
      const word = typeof body?.word === 'string' ? cleanKeyword(body.word) : '';
      if (!word || typeof body.hidden !== 'boolean') return json(h, { message: '格式不對' }, 400);
      await env.DB.prepare(body.hidden ? 'INSERT OR IGNORE INTO hidden (word) VALUES (?1)' : 'DELETE FROM hidden WHERE word = ?1').bind(word).run();
    } else {
      if (typeof body?.on !== 'boolean') return json(h, { message: '格式不對' }, 400);
      await saveSetting(env, 'popular_on', body.on ? '1' : '0');
    }
    return json(h, { words: await computePopular(env) });
  },

  async scheduled(_event, env) {
    await env.DB.prepare('DELETE FROM counts WHERE day < ?1').bind(addDays(taipeiDay(Date.now()), -KEEP_DAYS)).run();
  },
};
