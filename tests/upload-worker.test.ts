import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
// @ts-expect-error 純 JS 的 Worker（可直接貼到 Cloudflare 後台），沒有型別
import worker from '../worker/upload-worker.js';

const env = { ADMIN_USERS: 'peichun:correct horse\nhuiwen:另一組密碼', GITHUB_TOKEN: 'ghp_secret' };
const ORIGIN = 'https://hsu-pei-chun.github.io';
type W = { fetch: (r: Request, e: typeof env) => Promise<Response> };
const call = (path: string, init: RequestInit = {}, e = env) =>
  (worker as W).fetch(new Request(`https://w.example${path}`, { ...init, headers: { Origin: ORIGIN, ...(init.headers ?? {}) } }), e);

describe('上傳頁的 Worker', () => {
  let upstream: { url: string; method: string; auth: string; body: string }[];
  beforeEach(() => {
    upstream = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit & { headers: Record<string, string> }) => {
      const body = init.body instanceof ReadableStream ? await new Response(init.body).text() : String(init.body ?? '');
      upstream.push({ url, method: init.method ?? 'GET', auth: init.headers.Authorization, body });
      return new Response(JSON.stringify({ sha: 'abc' }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const login = (user = 'peichun', password = 'correct horse') => call('/login', { method: 'POST', body: JSON.stringify({ user, password }) });
  const session = async () => ((await (await login()).json()) as { token: string }).token;

  it('帳號密碼正確才發登入憑證；錯誤回 401，帳號不存在也一樣（錯誤時故意放慢）', { timeout: 10_000 }, async () => {
    const ok = await login();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ user: 'peichun', hours: 8 });
    expect((await login('peichun', 'wrong')).status).toBe(401);
    expect((await login('nobody', 'correct horse')).status).toBe(401);
    expect((await login('huiwen', '另一組密碼')).status).toBe(200);
  });

  it('沒有登入、憑證被竄改或密碼換掉後都要重新登入', async () => {
    expect((await call('/me')).status).toBe(401);
    const t = await session();
    expect(await (await call('/me', { headers: { Authorization: `Bearer ${t}` } })).json()).toEqual({ user: 'peichun' });
    expect((await call('/me', { headers: { Authorization: `Bearer ${t.slice(0, -2)}xx` } })).status).toBe(401);
    expect((await call('/me', { headers: { Authorization: `Bearer ${t}` } }, { ...env, ADMIN_USERS: 'peichun:new password' })).status).toBe(401);
  });

  it('轉送允許的 GitHub API，帶的是 Worker 保管的權杖；提交訊息加上上傳者', async () => {
    const t = await session();
    const auth = { Authorization: `Bearer ${t}` };
    await call('/gh/git/blobs', { method: 'POST', headers: auth, body: '{"content":"QUJD","encoding":"base64"}' });
    await call('/gh/git/trees', { method: 'POST', headers: auth, body: JSON.stringify({ base_tree: 't0', tree: [
      { path: 'uploads/11520/briefs.xlsx', mode: '100644', type: 'blob', sha: 'a' },
      { path: 'uploads/11520/briefs.xlsx.meta.json', mode: '100644', type: 'blob', sha: 'b' },
    ] }) });
    await call('/gh/git/commits', { method: 'POST', headers: auth, body: JSON.stringify({ message: '上傳 115下', tree: 't1', parents: ['p'] }) });
    await call('/gh/contents/data/uploads.json', { headers: auth });
    expect(upstream.map(u => [u.method, u.url])).toEqual([
      ['POST', 'https://api.github.com/repos/Hsu-Pei-Chun/nthu-syllabus-search/git/blobs'],
      ['POST', 'https://api.github.com/repos/Hsu-Pei-Chun/nthu-syllabus-search/git/trees'],
      ['POST', 'https://api.github.com/repos/Hsu-Pei-Chun/nthu-syllabus-search/git/commits'],
      ['GET', 'https://api.github.com/repos/Hsu-Pei-Chun/nthu-syllabus-search/contents/data/uploads.json?ref=main'],
    ]);
    expect(upstream.every(u => u.auth === 'Bearer ghp_secret')).toBe(true);
    expect(upstream[0].body).toBe('{"content":"QUJD","encoding":"base64"}');
    expect(JSON.parse(upstream[2].body).message).toBe('上傳 115下（上傳者：peichun）');
  });

  it('只准寫 uploads/<學期>/ 的那幾個檔名；其他 API、強制推送都擋下', async () => {
    const auth = { Authorization: `Bearer ${await session()}` };
    const tree = (path: string) => call('/gh/git/trees', { method: 'POST', headers: auth, body: JSON.stringify({ base_tree: 't0', tree: [{ path, mode: '100644', type: 'blob', sha: 'a' }] }) });
    expect((await tree('src/widget.ts')).status).toBe(403);
    expect((await tree('.github/workflows/site.yml')).status).toBe(403);
    expect((await tree('uploads/11520/../../src/x.ts')).status).toBe(403);
    expect((await tree('uploads/11520/other.xlsx')).status).toBe(403);
    expect((await call('/gh/git/refs/heads/main', { method: 'PATCH', headers: auth, body: '{"sha":"x","force":true}' })).status).toBe(403);
    expect((await call('/gh/contents/src/widget.ts', { headers: auth })).status).toBe(403);
    expect((await call('/gh/pulls', { method: 'POST', headers: auth, body: '{}' })).status).toBe(403);
    expect(upstream).toEqual([]);
  });

  it('課程異動申請單的設定檔可以讀寫，相近的檔名不行', async () => {
    const auth = { Authorization: `Bearer ${await session()}` };
    const tree = (path: string) => call('/gh/git/trees', { method: 'POST', headers: auth, body: JSON.stringify({ base_tree: 't0', tree: [{ path, mode: '100644', type: 'blob', sha: 'a' }] }) });
    expect((await tree('uploads/change-form.json')).status).toBe(201);
    expect((await call('/gh/contents/uploads/change-form.json', { headers: auth })).status).toBe(201);
    for (const bad of ['uploads/other.json', 'uploads/11520/change-form.json', 'uploads/change-form.json.meta.json', 'x/uploads/change-form.json']) expect((await tree(bad)).status).toBe(403);
    expect((await call('/gh/contents/uploads/other.json', { headers: auth })).status).toBe(403);
  });

  it('CORS 只回應允許的網頁來源', async () => {
    const r = await call('/me', { method: 'OPTIONS' });
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    const other = await (worker as W).fetch(new Request('https://w.example/me', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
    expect(other.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });
});
