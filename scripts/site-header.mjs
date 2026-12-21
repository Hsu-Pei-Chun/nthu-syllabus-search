// 首頁與上傳頁共用的頁首（header）：同樣的高度、字級、內容寬度，品牌文字對齊下方內容的左緣。
// build-site.mjs 把 HEADER_CSS 與 headerHtml() 放進兩個頁面；要改頁首只改這裡。
export const PAGE_WIDTH = 1160;

export const HEADER_CSS = `
  .site-header { background: #721F6E; color: #fff; }
  .site-header .bar-in { max-width: ${PAGE_WIDTH}px; margin: 0 auto; padding: 0 20px; min-height: 60px; display: flex; justify-content: space-between; align-items: center; gap: 12px; box-sizing: border-box; }
  .site-header .brand { color: #fff; text-decoration: none; font-weight: 700; font-size: 17px; }
  .site-header .brand:hover { color: #fff; text-decoration: underline; }
  .site-header .brand-sub { font-weight: 400; opacity: .85; }
  @media (max-width: 600px) { .site-header .brand { font-size: 15px; } .site-header .brand-sub { display: none; } }
`;

/** sub：品牌後的頁面名稱（如「｜資料上傳」）；right：右側內容（如帳號與登出鈕）；brandEn：英文介面的品牌文字 */
export function headerHtml({ sub = '', right = '', brandEn = '' } = {}) {
  const en = brandEn ? ` data-en="${brandEn}"` : '';
  return `<header class="site-header"><div class="bar-in">
  <a class="brand" href="./"><span${en}>國立清華大學 課綱搜尋</span>${sub ? `<span class="brand-sub">${sub}</span>` : ''}</a>
  ${right}
</div></header>`;
}
