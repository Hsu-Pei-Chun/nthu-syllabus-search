// 產生 GitHub Pages 網站：site/widget.js（打包的小工具）、site/data/（資料檔）、site/index.html（示範與嵌入說明）
import { build } from 'esbuild';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';

await rm('site', { recursive: true, force: true });
await mkdir('site', { recursive: true });
await build({
  entryPoints: ['src/widget.ts'], bundle: true, minify: true, format: 'iife',
  target: ['es2020'], outfile: 'site/widget.js', legalComments: 'none',
});
// 上傳頁（admin.html）：管理者上傳當學期更新後的檔案，見 src/admin.ts
await build({
  entryPoints: ['src/admin.ts'], bundle: true, minify: true, format: 'iife',
  target: ['es2020'], outfile: 'site/admin.js', legalComments: 'none',
});
await cp('scripts/admin.html', 'site/admin.html');
// offerings.json 是匯入用的原始資料、uploads.json 是上傳紀錄（上傳頁直接讀 repo），小工具用不到，不必發布
await cp('data', 'site/data', { recursive: true, filter: src => !src.endsWith('.tmp') && !src.endsWith('offerings.json') && !src.endsWith('uploads.json') });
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
  header { background: #721F6E; color: #fff; padding: 14px 16px; font-weight: 700; }
  main { max-width: 1024px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { color: #721F6E; margin: 0 0 4px; font-size: 28px; }
  p.lead { margin: 0 0 20px; color: #555; }
  details.embed { margin-top: 32px; background: #fff; border: 1px solid #CFC8CF; border-radius: 8px; padding: 12px 16px; }
  details.embed summary { cursor: pointer; font-weight: 600; min-height: 32px; }
  pre { background: #F6F4F6; padding: 12px; border-radius: 8px; overflow-x: auto; }
</style>
</head>
<body>
<header data-en="National Tsing Hua University · Syllabus Search">國立清華大學 課綱搜尋</header>
<main>
  <h1 data-en="Course &amp; Syllabus Search">課程與課綱搜尋</h1>
  <p class="lead" data-en="Search past course offerings plus every published syllabus (PDF and text), course description and tag.">搜尋歷年開課紀錄，以及校方公告的課程大綱（PDF 與文字檔）、課程簡述與 TAG，找出相關課程。</p>
  <div id="nthu-syllabus-search"></div>
  <details class="embed">
    <summary data-en="How to embed in the university CMS">嵌入學校 CMS 的方法</summary>
    <p data-en="Paste this into the HTML source of the CMS page (add data-lang=&quot;en&quot; to the div to default to English):">在 CMS 頁面的 HTML 原始碼貼上（div 加上 data-lang="en" 可預設英文）：</p>
    <pre><code>&lt;div id="nthu-syllabus-search"&gt;&lt;/div&gt;
&lt;script src="<span id="src"></span>" defer&gt;&lt;/script&gt;</code></pre>
  </details>
</main>
<script>
document.getElementById('src').textContent = new URL('widget.js', location.href).href;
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
