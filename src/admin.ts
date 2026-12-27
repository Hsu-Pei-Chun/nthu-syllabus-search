// 上傳頁（site/admin.html）：讓管理者上傳當學期更新後的三種檔案，取代該學期原有的資料。
//
// 網站是 GitHub Pages 靜態網頁，沒有自己的伺服器，所以檔案存進 GitHub repo：
//   uploads/<學期>/briefs.xlsx、offerings.xlsx、syllabus-pdf.htm.gz、syllabus-txt.htm.gz（＋ .meta.json 記原始檔名）
// 推送後 GitHub Actions（.github/workflows/site.yml）自動匯入，只取代該學期，然後重新發布網站。
// 使用者以帳號密碼登入 Cloudflare Worker（worker/upload-worker.js），由它保管 GitHub 權杖並代為存檔，
// 而且只准寫 uploads/ 底下的檔案。Worker 網址寫在 admin.html 的 <meta name="nss-upload-api">。
import { checkUpload, isBigDrop, nextSemester, type CheckResult, type UploadKind } from './upload-check.ts';
import { semesterLabel } from './semester.ts';
import * as ui from './admin-ui.ts';
import { esc } from './admin-ui.ts';
import { combobox, type Combobox } from './combobox.ts';
import { COMBO_CSS } from './widget-style.ts';
import { createReport } from './admin-report.ts';
import { createChangeForm } from './admin-change.ts';
import { SETTINGS_PATH, parseSettings } from './change-settings.ts';

const WORKER = ((document.querySelector('meta[name="nss-upload-api"]') as HTMLMetaElement | null)?.content ?? '').replace(/\/+$/, '');
const TOKEN_KEY = 'nss-admin-session';

type SemInfo = { id: string; sources: string[]; pdf: number; textDocs: number; briefs: number; briefSource: string; updatedAt: string };
type UploadRecord = { sha256: string; importedAt: string; ok: boolean; log: string[]; name?: string; uploadedAt?: string; uploader?: string };
type UploadHistory = UploadRecord & { path: string };
type UploadsFile = { files: Record<string, UploadRecord>; history: UploadHistory[]; offerings?: Record<string, number> };

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const short = (id: string) => `${id.slice(0, 3)}${({ '10': '上', '20': '下', '30': '暑' } as Record<string, string>)[id.slice(3)] ?? ''}`;
const baseName = (u: string) => decodeURIComponent(u.split('/').pop() ?? u);

let token = sessionStorage.getItem(TOKEN_KEY) ?? '';
let account = '';
let semesters: SemInfo[] = [];
let manifest: UploadsFile = { files: {}, history: [] };
/** 剛上傳、還在等匯入的檔案（上傳紀錄先列「匯入中」） */
const pending = new Map<string, { name: string; uploadedAt: string; uploader: string; sha256: string; runUrl?: string }>();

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
// 版面：三欄卡片（窄螢幕直排）＋上傳紀錄（2026-12-21 設計稿 A）。畫面上的元件都來自 src/admin-ui.ts。

const SYLLABUS_PAGE = 'https://curricul.site.nthu.edu.tw/p/404-1208-320850.php';

type Card = { kind: UploadKind; no: number; title: string; badge: 'Excel' | 'HTML'; accept: string; drop: string; desc: string; template?: { href: string; name: string } };
const CARDS: Card[] = [
  { kind: 'briefs', no: 1, title: '課程簡述與 TAG', badge: 'Excel', accept: '.xlsx', drop: '把 Excel 拖到這裡', desc: '當學期課程的 TAG（關鍵字）與簡述', template: { href: 'templates/briefs-template.xlsx', name: '範本_課程簡述與TAG.xlsx' } },
  { kind: 'syllabus', no: 2, title: '課程大綱', badge: 'HTML', accept: '.htm,.html,text/html', drop: '把總表 .htm 拖到這裡', desc: 'PDF 檔總表或文字檔總表，系統自動辨別，只取代同一種課綱' },
  { kind: 'offerings', no: 3, title: '課程資料', badge: 'Excel', accept: '.xlsx', drop: '把 Excel 拖到這裡', desc: '中英文課名、上課時間、教師等開課資料', template: { href: 'templates/offerings-template.xlsx', name: '範本_課程資料.xlsx' } },
];
const KIND_LABEL: Record<string, string> = { 'briefs.xlsx': '課程簡述與 TAG', 'offerings.xlsx': '課程資料', 'syllabus-pdf.htm.gz': '課程大綱（PDF）', 'syllabus-txt.htm.gz': '課程大綱（文字檔）' };
const n = (x: number) => x.toLocaleString('en-US');
const stateOf = (r: { ok: boolean }): ui.PillState => (r.ok ? 'ok' : 'bad');
const shortTime = (iso: string) => new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const semSelect = $<HTMLSelectElement>('#semester');
let semCombo: Combobox | undefined;
function currentSemester(): string { return semSelect.value; }

const report = createReport($('#report'), {
  token: () => token,
  onExpired: () => { expire(); renderLogin('登入已過期，請重新登入'); },
});
const changeForm = createChangeForm($('#change'), $('#change-sheet'), {
  read: async () => { const raw = await readRepoJson<unknown>(SETTINGS_PATH, null); return raw ? parseSettings(raw) : null; },
  save: async s => {
    const saved = { ...s, updatedAt: new Date().toISOString(), updatedBy: account };
    await commitFiles([{ path: SETTINGS_PATH, bytes: new TextEncoder().encode(JSON.stringify(saved, null, 1) + '\n') }], '更新課程異動申請單的時間異動期限');
    return saved;
  },
});
const TABS = [['upload', '資料上傳'], ['change', '課程異動申請單'], ['report', '搜尋分析']] as const;
/** 網址的 #report、#change 決定顯示哪一頁，重新整理後停在同一頁 */
function showTab() {
  if (!token || document.body.classList.contains('signed-out')) return;
  const current = TABS.find(([id]) => location.hash === `#${id}`)?.[0] ?? 'upload';
  $('#tabs').innerHTML = TABS.map(([id, label]) => ui.tab(label, `#${id}`, id === current)).join('');
  $('#upload-top').hidden = current !== 'upload';
  $('#app').hidden = current !== 'upload';
  $('#report').hidden = current !== 'report';
  changeForm.setVisible(current === 'change');
  if (current === 'report') void report.show();
}

function renderLogin(msg = '') {
  document.body.classList.add('signed-out');
  $('#login').hidden = false;
  $('#app').hidden = true;
  $('#report').hidden = true;
  changeForm.setVisible(false);
  $('#sem-wrap').hidden = true;
  $('#account').hidden = true;
  $('#login-msg').innerHTML = msg ? ui.message(msg, 'error') : '';
}

function expire() {
  token = '';
  sessionStorage.removeItem(TOKEN_KEY);
}

async function showApp(user: string) {
  account = user;
  $('#who').textContent = user;
  $('#account').hidden = false;
  document.body.classList.remove('signed-out');
  $('#login').hidden = true;
  $('#sem-wrap').hidden = false;
  showTab();
  await loadState();
}

async function login(user: string, password: string) {
  if (!user.trim() || !password) return renderLogin('請輸入帳號和密碼。');
  $('#login-msg').innerHTML = ui.hint('登入中…');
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

async function fetchManifest(): Promise<UploadsFile> {
  const m = await readRepoJson<Partial<UploadsFile>>('data/uploads.json', {});
  return { files: m.files ?? {}, history: m.history ?? [], offerings: m.offerings };
}

async function loadState() {
  [semesters, manifest] = await Promise.all([readRepoJson<SemInfo[]>('data/semesters.json', []), fetchManifest()]);
  const sel = semSelect;
  const prev = sel.value;
  const ids = semesters.map(s => s.id).filter(id => /^\d{5}$/.test(id));
  const latest = ids[0];
  const options = latest ? [nextSemester(latest), ...ids] : [];
  sel.innerHTML = options.map(id => `<option value="${id}">${esc(`${short(id)}　${semesterLabel(id)}`)}${id === latest ? '（最新）' : !ids.includes(id) ? '（新學期）' : ''}</option>`).join('');
  sel.value = prev && options.includes(prev) ? prev : latest ?? '';
  semCombo?.sync();
  render();
}

const fileKey = (file: string) => `uploads/${currentSemester()}/${file}`;

/** 卡片上「目前使用」：上傳頁上傳過的以上傳紀錄為準，否則是課務組網站來的資料 */
function statusLines(kind: UploadKind): string {
  const info = semesters.find(s => s.id === currentSemester());
  const row = (label: string, file: string, fallback: [string, string?]) => {
    const p = pending.get(fileKey(file));
    if (p) return ui.statusRow(label, p.name, `${shortTime(p.uploadedAt)} 上傳・${p.uploader}`, 'wait');
    const r = manifest.files[fileKey(file)];
    if (r) return ui.statusRow(label, r.name ?? file, `${shortTime(r.uploadedAt ?? r.importedAt)} 上傳${r.uploader ? `・${r.uploader}` : ''}`, stateOf(r));
    return ui.statusRow(label, ...fallback);
  };
  const site = (u: string | undefined, count: number): [string, string?] => (count ? [u ? baseName(u) : '課務組網站', `${n(count)} 門・課務組網站`] : ['尚無資料']);
  if (kind === 'briefs') return ui.statusList([row('目前使用', 'briefs.xlsx', site(info?.briefSource, info?.briefs ?? 0))]);
  if (kind === 'offerings') return ui.statusList([row('目前使用', 'offerings.xlsx', ['課務組提供的歷年開課資料'])]);
  const src = (re: RegExp) => info?.sources.find(s => re.test(baseName(s)));
  return ui.statusList([
    row('PDF 總表', 'syllabus-pdf.htm.gz', site(src(/pdf/i), info?.pdf ?? 0)),
    row('文字檔總表', 'syllabus-txt.htm.gz', site(src(/txt/i), info?.textDocs ?? 0)),
  ]);
}

const idleSlot = (c: Card) => ui.dropzone(c.drop, c.accept) + ui.hint(esc(c.desc));

function cardHtml(c: Card): string {
  const foot = c.template
    ? ui.link('下載 Excel 範本', c.template.href, { icon: ui.icons.download, download: c.template.name })
    : ui.hint(`總表由校務系統產生，不需範本。${ui.link('到課務組網站下載', SYLLABUS_PAGE, { external: true })}`);
  return `
    <section class="card" data-kind="${c.kind}" aria-labelledby="t-${c.kind}">
      ${ui.cardHead(c.no, c.title, `t-${c.kind}`, c.badge)}
      ${statusLines(c.kind)}
      <div class="slot">${idleSlot(c)}</div>
      <div class="foot">${foot}</div>
    </section>`;
}

function historyHtml(): string {
  const prefix = `uploads/${currentSemester()}/`;
  const rows: { at: string; kind: string; name: string; who: string; state: ui.PillState; log: string[] }[] = [];
  for (const [path, p] of pending) if (path.startsWith(prefix)) rows.push({ at: p.uploadedAt, kind: KIND_LABEL[path.slice(prefix.length)] ?? '', name: p.name, who: p.uploader, state: 'wait', log: [] });
  for (const h of manifest.history) if (h.path.startsWith(prefix)) rows.push({ at: h.uploadedAt ?? h.importedAt, kind: KIND_LABEL[h.path.slice(prefix.length)] ?? '', name: h.name ?? '', who: h.uploader ?? '', state: stateOf(h), log: h.log });
  if (rows.length === 0) return ui.hint('這個學期還沒有從這裡上傳過檔案。');
  return ui.table(
    [{ label: '時間' }, { label: '種類' }, { label: '檔案' }, { label: '上傳者' }, { label: '結果' }, { label: '處理紀錄', hidden: true }],
    rows.slice(0, 30).map(r => [
      { label: '時間', html: shortTime(r.at) }, { label: '種類', html: esc(r.kind) }, { label: '檔案', html: esc(r.name), cls: 'file' },
      { label: '上傳者', html: esc(r.who) }, { label: '結果', html: ui.pill(r.state) }, { label: '處理紀錄', html: ui.logDetails(r.log) },
    ]),
  );
}

function render() {
  const id = currentSemester();
  const ids = semesters.map(s => s.id);
  $('#sem-note').textContent = id && ids[0] && id !== ids[0] && ids.includes(id) ? `${semesterLabel(id)}不是最新學期，過去學期的資料原則上已固定，確定要更新再上傳。` : '';
  $('#cards').innerHTML = CARDS.map(cardHtml).join('');
  $('#history-title').textContent = `上傳紀錄（${short(id)}）`;
  $('#history').innerHTML = historyHtml();
  for (const card of document.querySelectorAll<HTMLElement>('.card')) wireCard(card);
}

function resetCard(card: HTMLElement) {
  const c = CARDS.find(x => x.kind === card.dataset.kind)!;
  setSlot(card, idleSlot(c));
  wireCard(card);
}

function wireCard(card: HTMLElement) {
  const input = card.querySelector('input[type=file]') as HTMLInputElement;
  const drop = card.querySelector('.drop') as HTMLElement;
  input.addEventListener('change', () => { const f = input.files?.[0]; if (f) void onFile(card, f); });
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => {
    e.preventDefault();
    drop.classList.remove('over');
    const f = e.dataTransfer?.files[0];
    if (f) void onFile(card, f);
  });
}

function setSlot(card: HTMLElement, html: string, active = false) {
  (card.querySelector('.slot') as HTMLElement).innerHTML = html;
  card.classList.toggle('active', active);
  // 「換檔案」回到這張卡片的上傳區（其他卡片的狀態不動）
  card.querySelector<HTMLButtonElement>('[data-action="again"]')?.addEventListener('click', () => resetCard(card));
}
const againButton = () => ui.button('換檔案', { variant: 'secondary', action: 'again' });
const errorSlot = (card: HTMLElement, html: string) => setSlot(card, ui.box(html + ui.actions(againButton()), 'error'));

/** 這次上傳會取代掉的現有筆數 */
function existingCount(kind: UploadKind, semester: string, syllabusType?: 'pdf' | 'txt'): number {
  if (kind === 'offerings') return manifest.offerings?.[semester] ?? 0;
  const info = semesters.find(s => s.id === semester);
  return (kind === 'briefs' ? info?.briefs : syllabusType === 'pdf' ? info?.pdf : info?.textDocs) ?? 0;
}

async function onFile(card: HTMLElement, file: File) {
  const kind = card.dataset.kind as UploadKind;
  setSlot(card, ui.box(ui.hint('檢查檔案中…') + ui.progressBar()));
  const raw = new Uint8Array(await file.arrayBuffer());
  await new Promise(r => setTimeout(r, 50)); // 大檔案要檢查好幾秒，先讓「檢查檔案中」畫出來
  const semester = currentSemester();
  const check: CheckResult = checkUpload(kind, raw, semester);
  const fname = `<b class="fname">${esc(file.name)}</b>`;
  if (!check.ok) return errorSlot(card, fname + ui.message(check.error, 'error'));
  const label = semesterLabel(semester);
  const what = kind === 'syllabus' ? `${short(semester)} 原有的${check.syllabusType === 'pdf' ? ' PDF ' : '文字檔'}課綱` : `${short(semester)} 原有的${kind === 'briefs' ? '簡述與 TAG' : '課程資料'}`;
  const unit = kind === 'offerings' ? '門次' : '門';
  const existing = existingCount(kind, semester, check.syllabusType);
  const drop = isBigDrop(check.count, existing);
  setSlot(card, ui.box(
    fname
    + ui.checks([
      { text: check.summary.replace(/。$/, ''), tone: 'good' },
      ...(check.others ? [{ text: `另有 ${n(check.others)} 筆其他學期的資料，不會匯入`, tone: 'note' as const }] : []),
      ...(check.blankRows ? [{ text: `已自動略過 ${n(check.blankRows)} 列空白列`, tone: 'note' as const }] : []),
    ])
    + (drop
      ? ui.warning(`比現有資料少很多：${n(existing)} ${unit} → ${n(check.count)} ${unit}`, `上傳會整份取代，不在這個檔案裡的課會從 ${short(semester)} 移除。如果檔案只列了有異動的課，請改用完整的檔案。`)
        + ui.check('我確認這是完整的檔案，要取代現有資料', false, { 'data-action': 'confirm' })
      : `<p>上傳後會取代 ${esc(what)}，其他學期不受影響。</p>`)
    + ui.actions(ui.button('上傳並取代', { action: 'go', grow: true, disabled: drop }), againButton()),
  ), true);
  const go = card.querySelector('[data-action="go"]') as HTMLButtonElement;
  const confirm = card.querySelector<HTMLInputElement>('[data-action="confirm"]');
  confirm?.addEventListener('change', () => { go.disabled = !confirm.checked; });
  go.onclick = async () => {
    card.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, .check input').forEach(b => { b.disabled = true; });
    try {
      await upload(kind, semester, check.file, file.name, check.bytes, label);
    } catch (e) {
      errorSlot(cardOf(kind)!, ui.message(`上傳失敗：${e instanceof Error ? e.message : String(e)}`, 'error'));
    }
  };
}

const cardOf = (kind: UploadKind) => document.querySelector<HTMLElement>(`.card[data-kind="${kind}"]`);

async function upload(kind: UploadKind, semester: string, target: string, name: string, raw: Uint8Array, label: string) {
  setSlot(cardOf(kind)!, ui.box('<b>上傳中…</b>' + ui.progressBar()), true);
  const bytes = target.endsWith('.gz') ? await gzip(raw) : raw;
  const path = `uploads/${semester}/${target}`;
  const uploadedAt = new Date().toISOString();
  const meta = new TextEncoder().encode(JSON.stringify({ name, uploadedAt, uploader: account }) + '\n');
  const sha = await commitFiles([{ path, bytes }, { path: path + '.meta.json', bytes: meta }], `上傳 ${short(semester)} ${target}：${name}`);
  const digest = await sha256(bytes);
  pending.set(path, { name, uploadedAt, uploader: account, sha256: digest });
  const importing = () => {
    const c = cardOf(kind);
    if (!c || currentSemester() !== semester) return;
    const run = pending.get(path)?.runUrl;
    setSlot(c, ui.box(
      `<b>匯入中：${esc(KIND_LABEL[target] ?? '')}</b>` + ui.progressBar()
      + ui.hint(`${target.startsWith('syllabus-pdf') ? '正在下載有變動的 PDF，約 2–10 分鐘。' : '通常 1–3 分鐘。'}可以先關掉這頁，回來重新整理就會看到結果。`)
      + (run ? ui.link('查看處理進度', run, { external: true }) : ''),
    ), true);
  };
  render();
  importing();
  const finish = (html: string, tone: 'normal' | 'error') => {
    render();
    const c = cardOf(kind);
    if (c && currentSemester() === semester) setSlot(c, ui.box(html, tone), true);
  };
  const started = Date.now();
  while (Date.now() - started < 40 * 60_000) {
    await new Promise(r => setTimeout(r, 10_000));
    const runs = await gh<{ workflow_runs: { html_url: string; status: string; conclusion: string | null }[] }>(`/actions/runs?head_sha=${sha}`).catch(() => null);
    const run = runs?.workflow_runs[0];
    if (run && pending.has(path)) { pending.get(path)!.runUrl = run.html_url; importing(); }
    const m = await fetchManifest();
    const r = m.files[path];
    if (r && r.sha256 === digest) {
      pending.delete(path);
      manifest = m;
      semesters = await readRepoJson<SemInfo[]>('data/semesters.json', semesters);
      return r.ok
        ? finish(ui.message(`已匯入並取代 ${label} 的資料。搜尋頁約 1–2 分鐘後更新。`, 'done') + ui.logDetails(r.log), 'normal')
        : finish(ui.message('匯入失敗，搜尋頁仍使用之前的資料。', 'error') + ui.logDetails(r.log, '失敗原因'), 'error');
    }
    if (run?.status === 'completed' && run.conclusion === 'failure') {
      pending.delete(path);
      return finish(ui.message(`處理失敗，搜尋頁仍使用之前的資料。${ui.link('查看錯誤', run.html_url, { external: true })}`, 'error', { html: true }), 'error');
    }
  }
  finish(ui.message('等候太久，請稍後重新整理這個頁面查看結果。', 'error'), 'error');
}

/** 頁面固定的按鈕也用同一個元件產生 */
function mountStatic() {
  const style = document.createElement('style');
  style.textContent = COMBO_CSS;
  document.head.append(style);
  semCombo = combobox(semSelect, { noMatch: '沒有符合的學期', listLabel: '更新學期' });
  $('#account-actions').innerHTML = ui.button('登出', { variant: 'secondary', small: true, id: 'logout' });
  $('#reload-slot').innerHTML = ui.button('重新整理', { variant: 'secondary', id: 'reload' });
  $('#login-fields').innerHTML = ui.field('帳號', ui.input('', { id: 'user', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', required: true }))
    + ui.field('密碼', ui.input('', { id: 'password', type: 'password', autocomplete: 'current-password', required: true }));
  $('#login-submit').innerHTML = ui.button('登入', { type: 'submit' });
}

function init() {
  mountStatic();
  $<HTMLFormElement>('#login-form').addEventListener('submit', e => {
    e.preventDefault();
    void login($<HTMLInputElement>('#user').value, $<HTMLInputElement>('#password').value);
  });
  $('#logout').addEventListener('click', () => { expire(); renderLogin(); });
  semSelect.addEventListener('change', render);
  addEventListener('hashchange', showTab);
  $('#reload').addEventListener('click', () => void loadState());
  if (!WORKER) return renderLogin('上傳服務尚未設定（admin.html 缺少 nss-upload-api 網址）。');
  if (token) void resume(); else renderLogin();
}

init();
