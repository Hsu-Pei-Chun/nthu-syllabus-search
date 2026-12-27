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
  .replace('<!--SITE_HEADER-->', headerHtml({ sub: '｜管理', right: '<div id="account" hidden><nav id="tabs" aria-label="管理功能"></nav><span id="who"></span><span id="account-actions"></span></div>' }));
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
${headerHtml({ sub: '｜課程異動申請單' })}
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
  body { margin: 0; background: #F6F4F6; color: #222; font-family: "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif; }
${HEADER_CSS}
  main { max-width: ${PAGE_WIDTH}px; margin: 0 auto; padding: 28px 20px 48px; box-sizing: border-box; }
  h1 { color: #721F6E; margin: 0 0 4px; font-size: 28px; }
  p.lead { margin: 0 0 20px; color: #555; }
  footer { max-width: ${PAGE_WIDTH}px; margin: 0 auto; padding: 0 20px 32px; box-sizing: border-box; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px 20px; font-size: 13px; }
  footer a { color: #7E537B; }
</style>
</head>
<body>
${headerHtml({ brandEn: 'National Tsing Hua University · Syllabus Search' })}
<main>
  <h1 data-en="Course &amp; Syllabus Search">課程與課綱搜尋</h1>
  <p class="lead" data-en="Search past course offerings plus every published syllabus (PDF and text), course description and tag.">搜尋歷年開課紀錄，以及校方公告的課程大綱（PDF 與文字檔）、課程簡述與 TAG，找出相關課程。</p>
  <div id="nthu-syllabus-search"></div>
</main>
<footer><a href="change-form.html" data-en="Department staff: course change form">系所秘書：課程異動申請單</a><a href="admin.html" data-en="Admin sign-in">管理者登入</a></footer>
<script>
// 示範頁跟著小工具的語言切換（小工具切換時會發出 nss-langchange 事件）
const texts = [...document.querySelectorAll('[data-en]')].map(el => [el, el.textContent]);
function applyLang(lang) {
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant';
  document.title = lang === 'en' ? 'NTHU Syllabus Search' : '清大課綱搜尋';
  for (const [el, zh] of texts) el.textContent = lang === 'en' ? el.dataset.en : zh;
}
try { applyLang(localStorage.getItem('nthu-syllabus-search:lang')); } catch {}
document.addEventListener('nss-langchange', e => applyLang(e.detail.lang));
</script>
<script src="widget.js" defer></script>
</body>
</html>
`);
console.log('site/ 已產生');
