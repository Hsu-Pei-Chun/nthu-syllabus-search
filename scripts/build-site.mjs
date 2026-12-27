// 產生 GitHub Pages 網站：site/widget.js（打包的小工具）、site/data/（資料檔）、site/index.html（示範與嵌入說明）
import { build } from 'esbuild';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { ANALYTICS_URL, COURSE_DATA_URL, RECORD_SEARCHES } from './site-config.mjs';
import { HEADER_CSS, PAGE_WIDTH, headerHtml } from './site-header.mjs';

await rm('site', { recursive: true, force: true });
await mkdir('site', { recursive: true });
await build({
  entryPoints: ['src/widget.ts'], bundle: true, minify: true, format: 'iife',
  target: ['es2020'], outfile: 'site/widget.js', legalComments: 'none',
  define: { __ANALYTICS_URL__: JSON.stringify(RECORD_SEARCHES ? ANALYTICS_URL : '') },
});
// 上傳頁（admin.html）：管理者上傳當學期更新後的檔案，見 src/admin.ts
await build({
  entryPoints: ['src/admin.ts'], bundle: true, minify: true, format: 'iife',
  target: ['es2020'], outfile: 'site/admin.js', legalComments: 'none',
  define: { __ANALYTICS_URL__: JSON.stringify(ANALYTICS_URL), __COURSE_DATA_URL__: JSON.stringify(COURSE_DATA_URL) },
});
// 上傳頁：把共用頁首放進 admin.html 的 <!--SITE_HEADER--> 與 /*SITE_HEADER_CSS*/
const adminHtml = (await readFile('scripts/admin.html', 'utf8'))
  .replace('/*SITE_HEADER_CSS*/', HEADER_CSS)
  .replace('<!--SITE_HEADER-->', headerHtml({ current: 'admin', sub: '｜管理', right: '<div id="account" hidden><nav id="tabs" aria-label="管理功能"></nav><span id="who"></span><span id="account-actions"></span></div>' }));
await writeFile('site/admin.html', adminHtml);
// 給系所秘書用的申請單頁面：不需登入，樣式沿用 admin.html 的 <style>
await build({
  entryPoints: ['src/change-page.ts'], bundle: true, minify: true, format: 'iife',
  target: ['es2020'], outfile: 'site/change-form.js', legalComments: 'none',
  define: { __COURSE_DATA_URL__: JSON.stringify(COURSE_DATA_URL) },
});
await writeFile('site/change-form.html', `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>課程異動申請單｜國立清華大學</title>
${adminHtml.match(/<style>[\s\S]*?<\/style>/)[0]}
</head>
<body>
${headerHtml({ current: 'change' })}
<main><div id="change"></div></main>
<div id="change-sheet" hidden></div>
<script src="change-form.js" defer></script>
</body>
</html>
`);
// 上傳頁的 Excel 範本（欄位標題同課務組現行的檔案，附兩筆 115 下的資料當示範，另有「說明」工作表）
await cp('scripts/templates', 'site/templates', { recursive: true });
// offerings.json 是匯入用的原始資料、uploads.json 是上傳紀錄（上傳頁直接讀 repo），小工具用不到，不必發布
await cp('data', 'site/data', { recursive: true, filter: src => !src.endsWith('.tmp') && !src.endsWith('offerings.json') && !src.endsWith('uploads.json') });
// 系所代碼 → 名稱：課程異動申請單帶出開課單位用，不必為此下載整份 courses.json
const { depts } = JSON.parse(await readFile('data/courses.json', 'utf8'));
await writeFile('site/data/depts.json', JSON.stringify(Object.fromEntries(Object.entries(depts).map(([code, d]) => [code, d.zh]))));
// 課程異動申請單的時間異動期限（後台存在 uploads/change-form.json，還沒設定時是空的）
await writeFile('site/data/change-settings.json', await readFile('uploads/change-form.json', 'utf8').catch(() => '{}\n'));
// 課綱檔裡匯入用的欄位（etag、lastModified、pages、error、source）小工具用不到，發布時拿掉以減少下載量
const UNUSED = ['etag', 'lastModified', 'pages', 'error', 'source'];
for (const name of await readdir('site/data')) {
  if (!/^syllabi-\d+\.json$/.test(name)) continue;
  const file = `site/data/${name}`;
  const data = JSON.parse(await readFile(file, 'utf8'));
  const docs = data.docs.map(d => Object.fromEntries(Object.entries(d).filter(([k]) => !UNUSED.includes(k))));
  await writeFile(file, JSON.stringify({ id: data.id, label: data.label, docs }));
}

await writeFile('site/index.html', `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>清大課綱搜尋</title>
<style>
  body { margin: 0; min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; background: #fff; color: #222; font-family: "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif; }
${HEADER_CSS}
  /* 還沒搜尋：標題與搜尋框置中。有搜尋條件（body.searching）：移到上方並加寬，讓出空間給結果 */
  main { flex: 1; width: 100%; max-width: 900px; margin: 0 auto; padding: clamp(40px, 17vh, 170px) 20px 48px; box-sizing: border-box; }
  h1 { color: #721F6E; margin: 0; font-size: 42px; line-height: 1.25; text-align: center; }
  p.lead { margin: 10px 0 24px; color: #555; font-size: 18px; text-align: center; }
  .searching main { max-width: ${PAGE_WIDTH}px; padding-top: 24px; }
  .searching h1 { margin-bottom: 14px; font-size: 26px; text-align: left; }
  .searching p.lead { display: none; }
  footer { border-top: 1px solid #CFC8CF; font-size: 14px; color: #555; }
  footer div { max-width: ${PAGE_WIDTH}px; margin: 0 auto; padding: 18px 20px; box-sizing: border-box; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 24px; }
  @media (max-width: 600px) { h1 { font-size: 30px; } p.lead { font-size: 16px; } .searching h1 { font-size: 22px; } }
</style>
</head>
<body>
${headerHtml({ current: 'home', right: '<button type="button" class="site-lang" id="lang"></button>' })}
<main>
  <h1 data-en="Course &amp; Syllabus Search">課程與課綱搜尋</h1>
  <p class="lead" data-en="Past offerings, syllabi and course descriptions in one search.">歷年開課紀錄、課程大綱與簡述，一次找到。</p>
  <div id="nthu-syllabus-search" data-layout="home"></div>
</main>
<footer><div><span data-en="Division of Curriculum, National Tsing Hua University">國立清華大學 課務組</span><span data-en="Ext. 31392–31395, 34438, 34439">分機 31392~31395、34438、34439</span></div></footer>
<script>
// 首頁的語言按鈕在頁首：按下時通知小工具（nss-setlang），小工具切換後發出 nss-langchange，整頁文字再跟著換
const host = document.getElementById('nthu-syllabus-search'), langBtn = document.getElementById('lang');
const texts = [...document.querySelectorAll('[data-en]')].map(el => [el, el.textContent]);
let lang = 'zh';
function applyLang(next) {
  lang = next === 'en' ? 'en' : 'zh';
  const en = lang === 'en';
  document.documentElement.lang = en ? 'en' : 'zh-Hant';
  document.title = en ? 'NTHU Syllabus Search' : '清大課綱搜尋';
  for (const [el, zh] of texts) el.textContent = en ? el.dataset.en : zh;
  langBtn.textContent = en ? '中文' : 'English';
  langBtn.lang = en ? 'zh-Hant' : 'en';
  langBtn.setAttribute('aria-label', en ? '切換為中文' : 'Switch to English');
}
let saved = null;
try { saved = localStorage.getItem('nthu-syllabus-search:lang'); } catch {}
applyLang(saved);
langBtn.addEventListener('click', () => host.dispatchEvent(new CustomEvent('nss-setlang', { detail: { lang: lang === 'en' ? 'zh' : 'en' } })));
document.addEventListener('nss-langchange', e => applyLang(e.detail.lang));
document.addEventListener('nss-searchchange', e => document.body.classList.toggle('searching', e.detail.active));
</script>
<script src="widget.js" defer></script>
</body>
</html>
`);
console.log('site/ 已產生');
