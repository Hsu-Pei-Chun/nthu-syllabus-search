// Cloudflare Worker：上傳頁（admin.html）的小後端。
//
// 為什麼存在：網站是 GitHub Pages 靜態網頁，上傳的檔案要存進 GitHub repo。
// 讓每個上傳的人都產生 GitHub 權杖太麻煩，所以由這個 Worker 保管一把權杖，
// 上傳的人只要用帳號密碼登入。Worker 只轉送上傳需要的少數 GitHub API，
// 而且只准寫入 uploads/ 底下那幾個檔名，不能改程式或資料。
//
// 部署：見 README「上傳頁」一節（Cloudflare 後台建立 Worker，貼上這個檔，設定下面的變數）。
//
// 環境變數（Settings → Variables and Secrets，請都用 Secret）：
//   ADMIN_USERS     帳號密碼，一行一組「帳號:密碼」，例如
//                     peichun:一組夠長的密碼
//                     huiwen:另一組密碼
//   GITHUB_TOKEN    GitHub Fine-grained 權杖：只選 nthu-syllabus-search 這個 repo，Contents 設 Read and write
//   SESSION_SECRET  （選填）登入憑證的簽章金鑰，任意一長串字；沒設時用 GITHUB_TOKEN
//   ALLOWED_ORIGIN  （選填）允許呼叫的網頁來源，預設 https://hsu-pei-chun.github.io

const REPO = 'Hsu-Pei-Chun/nthu-syllabus-search';
const BRANCH = 'main';
const SESSION_HOURS = 8;
// change-form.json 是課程異動申請單的時間異動期限
const UPLOAD_PATH = /^uploads\/(\d{5}\/(briefs\.xlsx|offerings\.xlsx|syllabus-(pdf|txt)\.htm\.gz)(\.meta\.json)?|change-form\.json)$/;

/** 允許轉送的 GitHub API（方法＋路徑，都限定在這個 repo） */
const ROUTES = [
  ['GET', /^\/git\/ref\/heads\/main$/],
  ['GET', /^\/git\/commits\/[0-9a-f]{40}$/],
  ['POST', /^\/git\/blobs$/],
  ['POST', /^\/git\/trees$/, checkTree],
  ['POST', /^\/git\/commits$/, checkCommit],
  ['PATCH', /^\/git\/refs\/heads\/main$/, checkRef],
  ['GET', /^\/actions\/runs$/],
  ['GET', /^\/contents\/(data\/(semesters|uploads)|uploads\/change-form)\.json$/],
];

function checkTree(body) {
  if (typeof body.base_tree !== 'string' || !Array.isArray(body.tree) || body.tree.length === 0) return '缺少 base_tree 或 tree';
  for (const t of body.tree) {
    if (!UPLOAD_PATH.test(t.path ?? '') || t.mode !== '100644' || t.type !== 'blob' || typeof t.sha !== 'string') return `不允許寫入 ${t.path}`;
  }
  return '';
}
function checkCommit(body) {
  return Array.isArray(body.parents) && body.parents.length === 1 && typeof body.tree === 'string' ? '' : '提交格式不對';
}
function checkRef(body) {
  return body.force ? '不允許強制推送' : '';
}

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
/** 長度不同也花一樣的時間比較，避免從回應時間猜密碼 */
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}

function users(env) {
  const map = new Map();
  for (const line of String(env.ADMIN_USERS ?? '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) map.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
  }
  return map;
}
const secretOf = (env) => env.SESSION_SECRET || env.GITHUB_TOKEN || '';

/** 登入憑證：帳號.到期時間.簽章（換密碼或換 SESSION_SECRET 後舊憑證全部失效） */
async function issue(env, user) {
  const exp = Date.now() + SESSION_HOURS * 3600_000;
  const payload = `${b64url(enc.encode(user))}.${exp}`;
  return `${payload}.${await hmac(secretOf(env) + '\n' + (users(env).get(user) ?? ''), payload)}`;
}
async function verify(env, token) {
  const [u, exp, sig] = String(token ?? '').split('.');
  if (!u || !exp || !sig || Number(exp) < Date.now()) return null;
  let user;
  try { user = new TextDecoder().decode(Uint8Array.from(atob(u.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))); } catch { return null; }
  if (!users(env).has(user)) return null;
  const expect = await hmac(secretOf(env) + '\n' + users(env).get(user), `${u}.${exp}`);
  return (await same(sig, expect)) ? user : null;
}

function cors(env, request) {
  const allowed = String(env.ALLOWED_ORIGIN || 'https://hsu-pei-chun.github.io').split(/[\s,]+/);
  const origin = request.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (headers, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });

export default {
  async fetch(request, env) {
    const h = cors(env, request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(request.url);
    if (!env.GITHUB_TOKEN || users(env).size === 0) return json(h, { message: 'Worker 尚未設定 GITHUB_TOKEN 或 ADMIN_USERS' }, 500);

    if (url.pathname === '/login' && request.method === 'POST') {
      const { user = '', password = '' } = await request.json().catch(() => ({}));
      const known = users(env).get(String(user).trim());
      // 帳號不存在也做一樣的比較，回應時間才不會洩漏帳號是否存在
      const ok = await same(String(password), known ?? '\u0000no-such-user');
      if (!known || !ok) {
        await new Promise(r => setTimeout(r, 800)); // 放慢猜密碼
        return json(h, { message: '帳號或密碼錯誤' }, 401);
      }
      return json(h, { token: await issue(env, String(user).trim()), user: String(user).trim(), hours: SESSION_HOURS });
    }

    const user = await verify(env, (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, ''));
    if (!user) return json(h, { message: '請重新登入' }, 401);
    if (url.pathname === '/me') return json(h, { user });

    // /gh/<GitHub API 路徑，不含 /repos/<repo>>
    if (!url.pathname.startsWith('/gh/')) return json(h, { message: 'not found' }, 404);
    const sub = url.pathname.slice(3);
    const route = ROUTES.find(([m, re]) => m === request.method && re.test(sub));
    if (!route) return json(h, { message: `不允許的操作：${request.method} ${sub}` }, 403);
    let body;
    if (route[2]) {
      const parsed = await request.json().catch(() => null);
      const problem = parsed ? route[2](parsed) : '格式不對';
      if (problem) return json(h, { message: problem }, 403);
      if (sub === '/git/commits') parsed.message = `${parsed.message}（上傳者：${user}）`;
      body = JSON.stringify(parsed);
    } else if (request.method !== 'GET') {
      body = request.body; // 檔案內容（base64 已在瀏覽器編好）直接串流轉送，不佔 Worker 的 CPU 時間
    }
    const params = sub === '/actions/runs' ? `?head_sha=${encodeURIComponent(url.searchParams.get('head_sha') ?? '')}`
      : sub.startsWith('/contents/') ? `?ref=${BRANCH}` : '';
    const res = await fetch(`https://api.github.com/repos/${REPO}${sub}${params}`, {
      method: request.method,
      body,
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: sub.startsWith('/contents/') ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'nthu-syllabus-upload-worker',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    return new Response(res.body, { status: res.status, headers: { ...h, 'Content-Type': res.headers.get('Content-Type') ?? 'application/json', 'Cache-Control': 'no-store' } });
  },
};
