// 首頁、申請單頁與管理頁共用的版型：白底、頁首（header）、頁尾（footer）。品牌文字對齊下方內容的左緣，選單在每一頁的位置都相同。
// build-site.mjs 把 LAYOUT_CSS、headerHtml() 與 footerHtml() 放進各頁面；要改頁首或頁尾只改這裡。
export const PAGE_WIDTH = 1160;

export const LAYOUT_CSS = `
  body { margin: 0; min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; background: #fff; }
  main { flex: 1; width: 100%; }
  .site-header { background: #fff; color: #222; border-bottom: 1px solid #CFC8CF; line-height: 1.6; }
  .site-header .bar-in { max-width: ${PAGE_WIDTH}px; margin: 0 auto; padding: 8px 20px; min-height: 60px; display: flex; justify-content: space-between; align-items: center; gap: 4px 16px; box-sizing: border-box; }
  .site-header .brand { color: #721F6E; text-decoration: none; font-weight: 700; font-size: 17px; }
  .site-header .brand:hover { color: #44033F; text-decoration: underline; }
  .site-header .brand-sub { font-weight: 400; }
  .site-nav { display: flex; order: 2; margin-right: -14px; } /* 選單永遠靠右；語言按鈕（只有首頁有）放在選單左邊，選單才不會移位 */
  .site-nav a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 14px; color: #222; font-size: 15px; text-decoration: none; white-space: nowrap; }
  .site-nav a:hover { color: #721F6E; }
  .site-nav a[aria-current] { color: #721F6E; font-weight: 700; box-shadow: inset 0 -3px 0 #721F6E; }
  .site-lang { margin-left: auto; min-height: 36px; padding: 0 14px; border: 1px solid #CFC8CF; border-radius: 999px; background: #fff; color: #721F6E; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; white-space: nowrap; }
  .site-lang:hover { border-color: #721F6E; background: #F6F4F6; }
  .site-header :focus-visible { outline: 2px solid #721F6E; outline-offset: 2px; }
  /* 手機：品牌一行、選單一行 */
  @media (max-width: 760px) {
    .site-header .bar-in { flex-wrap: wrap; padding-bottom: 0; }
    .site-header .brand { font-size: 16px; line-height: 44px; }
    .site-nav { width: 100%; margin: 0 -10px; }
    .site-nav a { padding: 0 10px; }
    .site-lang { min-height: 44px; }
  }
  .site-footer { border-top: 1px solid #CFC8CF; background: #fff; font-size: 14px; line-height: 1.6; color: #555; }
  .site-footer div { max-width: ${PAGE_WIDTH}px; margin: 0 auto; padding: 18px 20px; box-sizing: border-box; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 24px; }
`;

const NAV = [
  ['home', './', '課程搜尋', 'Courses'],
  ['change', 'change-form.html', '課程異動申請', 'Course changes'],
  ['admin', 'admin.html', '管理者登入', 'Sign in'],
];

/** current：目前頁面（home／change／admin）；sub：品牌後的頁面名稱（如「｜管理」）；right：右側內容（如帳號與登出鈕） */
export function headerHtml({ current = '', sub = '', right = '' } = {}) {
  const links = NAV.map(([id, href, zh, en]) => `<a href="${href}" data-en="${en}"${id === current ? ' aria-current="page"' : ''}>${zh}</a>`).join('');
  return `<header class="site-header"><div class="bar-in">
  <a class="brand" href="./"><span data-en="NTHU Syllabus Search">國立清華大學 課綱搜尋</span>${sub ? `<span class="brand-sub">${sub}</span>` : ''}</a>
  <nav class="site-nav" aria-label="主選單">${links}</nav>
  ${right}
</div></header>`;
}

export const footerHtml = () => `<footer class="site-footer"><div><span data-en="Division of Curriculum, National Tsing Hua University">國立清華大學 課務組</span><span data-en="Ext. 31392–31395, 34438, 34439">分機 31392~31395、34438、34439</span></div></footer>`;
