// 上傳頁（site/admin.html）：讓管理者上傳當學期更新後的三種檔案，取代該學期原有的資料。
//
// 網站是 GitHub Pages 靜態網頁，沒有自己的伺服器，所以檔案存進 GitHub repo：
//   uploads/<學期>/briefs.xlsx、offerings.xlsx、syllabus-pdf.htm.gz、syllabus-txt.htm.gz（＋ .meta.json 記原始檔名）
// 推送後 GitHub Actions（.github/workflows/site.yml）自動匯入，只取代該學期，然後重新發布網站。
// 使用者以帳號密碼登入 Cloudflare Worker（worker/upload-worker.js），由它保管 GitHub 權杖並代為存檔，
// 而且只准寫 uploads/ 底下的檔案。Worker 網址寫在 admin.html 的 <meta name="nss-upload-api">。
import { checkUpload, nextSemester, type CheckResult, type UploadKind } from './upload-check.ts';
import { semesterLabel } from './semester.ts';

const WORKER = ((document.querySelector('meta[name="nss-upload-api"]') as HTMLMetaElement | null)?.content ?? '').replace(/\/+$/, '');
const TOKEN_KEY = 'nss-admin-session';

type SemInfo = { id: string; sources: string[]; pdf: number; textDocs: number; briefs: number; briefSource: string; updatedAt: string };
type UploadRecord = { sha256: string; importedAt: string; ok: boolean; log: string[]; name?: string; uploadedAt?: string; uploader?: string };

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtTime = (iso: string) => new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const short = (id: string) => `${id.slice(0, 3)}${({ '10': '上', '20': '下', '30': '暑' } as Record<string, string>)[id.slice(3)] ?? ''}`;
const baseName = (u: string) => decodeURIComponent(u.split('/').pop() ?? u);

let token = sessionStorage.getItem(TOKEN_KEY) ?? '';
let account = '';
let semesters: SemInfo[] = [];
let manifest: Record<string, UploadRecord> = {};

/** 經 Worker 呼叫 GitHub API；pathname 是 repo 底下的路徑，例如 /git/blobs */
async function gh<T>(pathname: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${WORKER}/gh${pathname}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    cache: 'no-store',
  });
  if (res.status === 401) { expire(); throw Object.assign(new Error('登入已過期，請重新登入'), { status: 401 }); }
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { message?: string };
    const err = new Error(body.message || `HTTP ${res.status}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? (undefined as T) : res.json() as Promise<T>;
}

/** repo 裡某個檔案目前的內容（main 分支，不經快取） */
async function readRepoJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(`${WORKER}/gh/contents/${file}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!res.ok) return fallback;
    return await res.json() as T;
  } catch { return fallback; }
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** 一次提交多個檔案到 main（Git Data API）。別人剛好也推送時重試 */
async function commitFiles(files: { path: string; bytes: Uint8Array }[], message: string): Promise<string> {
  const blobs = await Promise.all(files.map(async f => ({
    path: f.path, mode: '100644', type: 'blob',
    sha: (await gh<{ sha: string }>(`/git/blobs`, { method: 'POST', body: JSON.stringify({ content: toBase64(f.bytes), encoding: 'base64' }) })).sha,
  })));
  for (let attempt = 0; ; attempt++) {
    const ref = await gh<{ object: { sha: string } }>(`/git/ref/heads/main`);
    const head = await gh<{ tree: { sha: string } }>(`/git/commits/${ref.object.sha}`);
    const tree = await gh<{ sha: string }>(`/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree: blobs }) });
    const commit = await gh<{ sha: string }>(`/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [ref.object.sha] }) });
    try {
      await gh(`/git/refs/heads/main`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
      return commit.sha;
    } catch (e) {
      if (attempt < 3 && (e as { status?: number }).status === 422) continue;
      throw e;
    }
  }
}

// ---------------- 畫面 ----------------

const CARDS: { kind: UploadKind; title: string; desc: string; accept: string }[] = [
  { kind: 'briefs', title: '① 課程簡述與 TAG', desc: 'Excel 檔（.xlsx）：當學期課程的 TAG 與簡述，格式與課務組網站上的相同。', accept: '.xlsx' },
  { kind: 'syllabus', title: '② 課程大綱', desc: 'HTML 檔（.htm）：課程大綱總表，PDF 檔總表或文字檔總表都可以，系統會自動辨別。PDF 總表只取代 PDF 課綱，文字檔總表只取代文字檔課綱。', accept: '.htm,.html,text/html' },
  { kind: 'offerings', title: '③ 課程資料', desc: 'Excel 檔（.xlsx）：中英文課名、上課時間、任課教師等開課資料，格式與課務組提供的相同。', accept: '.xlsx' },
];

function currentSemester(): string { return ($<HTMLSelectElement>('#semester')).value; }

function renderLogin(msg = '') {
  $('#login').hidden = false;
  $('#app').hidden = true;
  $('#login-msg').innerHTML = msg ? `<p class="error">${esc(msg)}</p>` : '';
}

function expire() {
  token = '';
  sessionStorage.removeItem(TOKEN_KEY);
}

async function showApp(user: string) {
  account = user;
  $('#who').textContent = user;
  $('#login').hidden = true;
  $('#app').hidden = false;
  await loadState();
}

async function login(user: string, password: string) {
  if (!user.trim() || !password) return renderLogin('請輸入帳號和密碼。');
  $('#login-msg').innerHTML = '<p class="hint">登入中…</p>';
  try {
    const res = await fetch(`${WORKER}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: user.trim(), password }) });
    const body = await res.json().catch(() => ({})) as { token?: string; user?: string; message?: string };
    if (!res.ok || !body.token) throw new Error(body.message || `登入失敗（HTTP ${res.status}）`);
    token = body.token;
    sessionStorage.setItem(TOKEN_KEY, token);
    $<HTMLInputElement>('#password').value = '';
    await showApp(body.user ?? user.trim());
  } catch (e) {
    expire();
    renderLogin(e instanceof TypeError ? '連不到上傳服務，請稍後再試。' : e instanceof Error ? e.message : String(e));
  }
}

/** 重新整理頁面時沿用同一個分頁的登入（8 小時內） */
async function resume() {
  try {
    const res = await fetch(`${WORKER}/me`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!res.ok) throw new Error();
    await showApp(((await res.json()) as { user: string }).user);
  } catch { expire(); renderLogin(); }
}

async function loadState() {
  [semesters, manifest] = await Promise.all([
    readRepoJson<SemInfo[]>('data/semesters.json', []),
    readRepoJson<Record<string, UploadRecord>>('data/uploads.json', {}),
  ]);
  const sel = $<HTMLSelectElement>('#semester');
  const prev = sel.value;
  const ids = semesters.map(s => s.id).filter(id => /^\d{5}$/.test(id));
  const latest = ids[0];
  const options = latest ? [nextSemester(latest), ...ids] : [];
  sel.innerHTML = options.map(id => `<option value="${id}">${esc(`${short(id)}　${semesterLabel(id)}`)}${id === latest ? '（目前最新）' : !ids.includes(id) ? '（新學期）' : ''}</option>`).join('');
  sel.value = prev && options.includes(prev) ? prev : latest ?? '';
  renderCards();
}

function uploadRecord(file: string): UploadRecord | undefined { return manifest[`uploads/${currentSemester()}/${file}`]; }

function recordLine(label: string, r: UploadRecord | undefined, fallback: string): string {
  if (!r) return `<li><span class="k">${label}</span>${fallback}</li>`;
  const when = (r.uploadedAt ? `上傳於 ${fmtTime(r.uploadedAt)}` : `匯入於 ${fmtTime(r.importedAt)}`) + (r.uploader ? `，${esc(r.uploader)}` : '');
  const status = r.ok ? '<span class="ok">已套用</span>' : '<span class="bad">匯入失敗</span>';
  return `<li><span class="k">${label}</span>${esc(r.name ?? '')}（${when}）${status}
    <details><summary>處理紀錄</summary><pre>${esc(r.log.join('\n'))}</pre></details></li>`;
}

function currentStatus(kind: UploadKind): string {
  const id = currentSemester();
  const info = semesters.find(s => s.id === id);
  const fromSite = (u: string | undefined) => (u ? `課務組網站：${esc(baseName(u))}` : '尚無資料');
  if (kind === 'briefs') {
    const r = uploadRecord('briefs.xlsx');
    return recordLine('目前使用', r, info?.briefs ? `${fromSite(info.briefSource)}（${info.briefs.toLocaleString('en-US')} 門）` : '尚無資料');
  }
  if (kind === 'syllabus') {
    const pdfSrc = info?.sources.find(s => /pdf/i.test(baseName(s)));
    const txtSrc = info?.sources.find(s => /txt/i.test(baseName(s)));
    return recordLine('PDF 總表', uploadRecord('syllabus-pdf.htm.gz'), info?.pdf ? `${fromSite(pdfSrc)}（${info.pdf.toLocaleString('en-US')} 門）` : '尚無資料')
      + recordLine('文字檔總表', uploadRecord('syllabus-txt.htm.gz'), info?.textDocs ? `${fromSite(txtSrc)}（${info.textDocs.toLocaleString('en-US')} 門）` : '尚無資料');
  }
  return recordLine('目前使用', uploadRecord('offerings.xlsx'), '課務組提供的歷年開課資料');
}

function renderCards() {
  const id = currentSemester();
  const ids = semesters.map(s => s.id);
  $('#sem-note').textContent = id && ids[0] && id !== ids[0] && ids.includes(id)
    ? `注意：${semesterLabel(id)}不是最新學期。過去學期的資料原則上已固定，確定要更新再上傳。`
    : '';
  $('#cards').innerHTML = CARDS.map(c => `
    <section class="card" data-kind="${c.kind}">
      <h2>${c.title}</h2>
      <p class="hint">${c.desc}</p>
      <ul class="status">${currentStatus(c.kind)}</ul>
      <label class="file"><span class="btn secondary">選擇檔案</span><input type="file" accept="${c.accept}"><span class="fname">尚未選擇</span></label>
      <div class="result" aria-live="polite"></div>
    </section>`).join('');
  for (const card of document.querySelectorAll<HTMLElement>('.card')) {
    const input = card.querySelector('input[type=file]') as HTMLInputElement;
    input.addEventListener('change', () => void onFile(card, input));
  }
}

async function onFile(card: HTMLElement, input: HTMLInputElement) {
  const kind = card.dataset.kind as UploadKind;
  const file = input.files?.[0];
  const out = card.querySelector('.result') as HTMLElement;
  (card.querySelector('.fname') as HTMLElement).textContent = file?.name ?? '尚未選擇';
  if (!file) { out.innerHTML = ''; return; }
  out.innerHTML = '<p class="hint">檢查檔案中…</p>';
  const bytes = new Uint8Array(await file.arrayBuffer());
  const semester = currentSemester();
  const check: CheckResult = checkUpload(kind, bytes, semester);
  if (!check.ok) { out.innerHTML = `<p class="error">${esc(check.error)}</p>`; return; }
  const label = semesterLabel(semester);
  const what = kind === 'syllabus' ? `${label}原有的${check.syllabusType === 'pdf' ? ' PDF ' : '文字檔'}課綱（另一種總表的課綱不受影響）` : `${label}原有的${kind === 'briefs' ? '簡述與 TAG' : '課程資料'}`;
  out.innerHTML = `
    <div class="preview">
      <p><strong>✓ ${esc(check.summary)}</strong></p>
      ${check.others ? `<p class="hint">檔案裡另有 ${check.others.toLocaleString('en-US')} 筆其他學期的資料，不會匯入。</p>` : ''}
      <p>上傳後會刪除 ${esc(what)}，改用這個檔案。其他學期不受影響。</p>
      <div class="actions"><button type="button" class="btn go">上傳並取代</button><button type="button" class="btn secondary cancel">取消</button></div>
    </div>`;
  (out.querySelector('.cancel') as HTMLButtonElement).onclick = () => { input.value = ''; (card.querySelector('.fname') as HTMLElement).textContent = '尚未選擇'; out.innerHTML = ''; };
  const go = out.querySelector('.go') as HTMLButtonElement;
  go.onclick = async () => {
    go.disabled = true;
    (out.querySelector('.cancel') as HTMLButtonElement).disabled = true;
    try {
      await upload(out, semester, check.file, file.name, bytes);
    } catch (e) {
      out.innerHTML = `<p class="error">上傳失敗：${esc(e instanceof Error ? e.message : String(e))}</p>`;
    }
  };
}

async function upload(out: HTMLElement, semester: string, target: string, name: string, raw: Uint8Array) {
  out.innerHTML = '<p class="hint">上傳中…</p>';
  const bytes = target.endsWith('.gz') ? await gzip(raw) : raw;
  const path = `uploads/${semester}/${target}`;
  const meta = new TextEncoder().encode(JSON.stringify({ name, uploadedAt: new Date().toISOString(), uploader: account }) + '\n');
  const sha = await commitFiles([{ path, bytes }, { path: path + '.meta.json', bytes: meta }], `上傳 ${short(semester)} ${target}：${name}`);
  const digest = await sha256(bytes);
  out.innerHTML = `<p class="hint">已上傳。系統正在匯入並更新網站，課綱 PDF 有變動時需要下載，通常 2–10 分鐘。這個頁面可以先關掉，回來時重新整理就會看到結果。</p><p class="hint run"></p>`;
  const started = Date.now();
  const runEl = out.querySelector('.run') as HTMLElement;
  while (Date.now() - started < 40 * 60_000) {
    await new Promise(r => setTimeout(r, 10_000));
    const runs = await gh<{ workflow_runs: { html_url: string; status: string; conclusion: string | null }[] }>(`/actions/runs?head_sha=${sha}`).catch(() => null);
    const run = runs?.workflow_runs[0];
    if (run) runEl.innerHTML = `<a href="${esc(run.html_url)}" target="_blank" rel="noopener">查看處理進度（GitHub Actions）</a>`;
    const m = await readRepoJson<Record<string, UploadRecord>>('data/uploads.json', {});
    const r = m[path];
    if (r && r.sha256 === digest) {
      manifest = m;
      semesters = await readRepoJson<SemInfo[]>('data/semesters.json', semesters);
      const ok = r.ok;
      renderCards();
      const card = document.querySelector(`.card[data-kind="${target.startsWith('syllabus') ? 'syllabus' : target.replace('.xlsx', '')}"] .result`) as HTMLElement;
      card.innerHTML = ok
        ? `<p class="done">✓ 已匯入並取代。搜尋頁約 1–2 分鐘後更新。</p><pre>${esc(r.log.join('\n'))}</pre>`
        : `<p class="error">匯入失敗，搜尋頁仍使用之前的資料。</p><pre>${esc(r.log.join('\n'))}</pre>`;
      return;
    }
    if (run?.status === 'completed' && run.conclusion === 'failure') {
      out.innerHTML = `<p class="error">處理失敗，搜尋頁仍使用之前的資料。<a href="${esc(run.html_url)}" target="_blank" rel="noopener">查看錯誤</a></p>`;
      return;
    }
  }
  out.innerHTML = '<p class="error">等候太久，請稍後重新整理這個頁面查看結果。</p>';
}

function init() {
  $<HTMLFormElement>('#login-form').addEventListener('submit', e => {
    e.preventDefault();
    void login($<HTMLInputElement>('#user').value, $<HTMLInputElement>('#password').value);
  });
  $('#logout').addEventListener('click', () => { expire(); renderLogin(); });
  $('#semester').addEventListener('change', renderCards);
  $('#reload').addEventListener('click', () => void loadState());
  if (!WORKER) return renderLogin('上傳服務尚未設定（admin.html 缺少 nss-upload-api 網址）。');
  if (token) void resume(); else renderLogin();
}

init();
