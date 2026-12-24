// 小工具樣式（只作用在 Shadow DOM 內）。色彩取自清大官網：清華紫 #721F6E。
/** 共用下拉選單（src/combobox.ts）的樣式，搜尋頁與上傳頁共用 */
export const COMBO_CSS = `/* 下拉選單：自訂箭頭並和右邊框保持距離 */
select.input, .combo-input { appearance: none; -webkit-appearance: none; padding-right: 40px; cursor: pointer; text-overflow: ellipsis;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23555555' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-position: right 14px center; background-size: 16px 16px; background-repeat: no-repeat; }
/* ---- 可搜尋的下拉選單 ---- */
.combo { position: relative; min-width: 0; }
.combo-input { cursor: pointer; text-overflow: ellipsis; }
.combo.open .combo-input:not([readonly]) { cursor: text; }
.combo.open .combo-input { border-color: var(--primary); box-shadow: 0 0 0 3px rgb(114 31 110 / .25); }
.combo-list { position: absolute; z-index: 10; top: calc(100% + 4px); left: 0; right: 0; max-height: 280px; overflow-y: auto; overscroll-behavior: contain; margin: 0; padding: 4px; list-style: none; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: 0 6px 16px rgb(0 0 0 / .12); }
.combo-option { display: flex; align-items: center; min-height: 40px; padding: 6px 10px; border-radius: 6px; font-size: 15px; line-height: 1.4; cursor: pointer; overflow-wrap: anywhere; }
.combo-option.active { background: var(--tint); }
.combo-option[aria-selected="true"] { color: var(--primary); font-weight: 600; }
.combo-empty { padding: 10px; font-size: 14px; color: var(--muted); }
`;

export const CSS = `
:host {
  --primary: #721F6E; --primary-hover: #44033F; --link: #7E537B;
  --bg: #F6F4F6; --surface: #FFFFFF; --fg: #222222; --muted: #555555; --border: #CFC8CF;
  --tint: rgb(114 31 110 / .09); --mark: #FEF9C3; --radius: 8px;
  --ok: #1E6B34; --ok-bg: #E3F3E7; --cell: #E9E3E9;
  display: block;
}
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
/* Shadow DOM 擋得住 CMS 的選擇器，擋不住繼承：CMS 設在外層的 color、font、text-transform 等
   仍會傳到 host。這裡先 all: initial 切斷所有繼承，再設定自己的字型與顏色 */
.wrap {
  all: initial; display: flex; flex-direction: column; gap: 12px;
  color: var(--fg); font-size: 16px; line-height: 1.5; text-align: left;
  font-family: "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif;
}
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.lang-bar { display: flex; justify-content: flex-end; }
.lang-toggle { display: inline-flex; align-items: center; min-height: 36px; padding: 0 14px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--primary); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color .15s, border-color .15s; }
.lang-toggle:hover { background: var(--bg); border-color: var(--primary); }
button:focus-visible, a:focus-visible, summary:focus-visible, select:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }

/* ---- 搜尋區 ---- */
.panel { display: flex; flex-direction: column; gap: 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin: 0; }
.search-line { display: flex; gap: 8px; }
.input-wrap { position: relative; flex: 1; min-width: 0; }
.kw-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 2px 16px; margin-bottom: -4px; }
/* 熱門搜尋：浮在搜尋框下方，不推動版面 */
.suggest { position: absolute; z-index: 9; top: calc(100% + 8px); left: 0; right: 0; display: flex; flex-direction: column; gap: 10px; padding: 14px 16px 16px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 8px 22px rgb(0 0 0 / .14); }
.suggest-title { margin: 0; font-size: 14px; font-weight: 700; color: var(--muted); }
.suggest-row { display: flex; flex-wrap: wrap; gap: 8px; }
.suggest-btn { min-height: 44px; max-width: 100%; padding: 0 16px; border: 0; border-radius: 999px; background: var(--tint); color: var(--primary); font: inherit; font-size: 15px; font-weight: 500; cursor: pointer; overflow-wrap: anywhere; }
.suggest-btn:hover { background: rgb(114 31 110 / .16); }
.input-wrap .icon { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); width: 20px; height: 20px; color: var(--muted); pointer-events: none; }
.input { display: block; width: 100%; height: 44px; border: 1px solid var(--border); border-radius: var(--radius); background-color: var(--surface); color: inherit; font: inherit; font-size: 16px; padding: 0 12px; transition: border-color .15s, box-shadow .15s; }
.input:hover { border-color: var(--primary); }
.input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px rgb(114 31 110 / .25); }
.input.q { height: 52px; border-width: 1.5px; border-radius: 10px; font-size: 17px; padding-left: 44px; }
.hint { margin: 0; font-size: 14px; color: var(--muted); }
.hint.small { font-size: 13px; }
.icon { display: inline-flex; width: 18px; height: 18px; flex-shrink: 0; }
.icon svg { width: 100%; height: 100%; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px; padding: 0 18px; border: 0; border-radius: 10px; background: var(--primary); color: #fff; font: inherit; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color .15s, border-color .15s; }
.btn:hover { background: var(--primary-hover); }
.btn.search-btn { height: 52px; padding: 0 22px; }
.btn.secondary { background: var(--surface); color: var(--fg); border: 1px solid var(--border); font-weight: 500; }
.btn.secondary:hover { background: var(--bg); }
.bar { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; }
.scope { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
.scope-label { font-size: 14px; color: var(--muted); }
.seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.seg button { min-height: 36px; padding: 0 12px; border: 0; border-radius: 7px; background: none; color: var(--muted); font: inherit; font-size: 14px; cursor: pointer; white-space: nowrap; }
.seg button:hover { color: var(--primary); }
.seg button[aria-pressed="true"] { background: var(--surface); color: var(--primary); font-weight: 600; box-shadow: 0 1px 2px rgb(0 0 0 / .12); }
.filter-toggle[aria-expanded="true"] { border-color: var(--primary); color: var(--primary); }
.filter-toggle .count { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--primary); color: #fff; font-size: 12px; font-weight: 700; }
.linkish { min-height: 32px; padding: 0; border: 0; background: none; color: var(--link); font: inherit; font-size: 14px; cursor: pointer; }
.linkish:hover { text-decoration: underline; }
.help-toggle { margin-left: auto; color: var(--muted); text-decoration: underline; text-underline-offset: 3px; min-height: 36px; }
.help { display: flex; flex-direction: column; gap: 6px; background: var(--bg); border-radius: var(--radius); padding: 10px 12px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.chip-btn { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0 6px 0 12px; border: 0; border-radius: 999px; background: var(--tint); color: var(--primary); font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; }
.chip-btn:hover { background: rgb(114 31 110 / .16); }
.chip-btn .x { display: inline-grid; place-items: center; width: 22px; font-size: 16px; line-height: 1; }
.clear-all { color: var(--muted); text-decoration: underline; padding: 0 6px; }

${COMBO_CSS}
/* ---- 篩選面板 ---- */
.filters { border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.filters-head { display: none; }
.filters-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.group { display: flex; flex-direction: column; gap: 12px; padding: 16px; border-right: 1px solid var(--border); min-width: 0; }
.group:last-child { border-right: 0; }
h4 { margin: 0; font-size: 15px; font-weight: 700; color: var(--primary); }
.field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
label { font-size: 14px; font-weight: 600; }
.two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
.checks { margin: 0; padding: 0; border: 0; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.checks legend { padding: 0; margin-bottom: 4px; font-size: 14px; font-weight: 600; }
.check-row { display: flex; flex-wrap: wrap; gap: 6px; }
.check { position: relative; display: inline-flex; }
.check input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.check span { display: inline-flex; align-items: center; min-height: 36px; min-width: 40px; justify-content: center; padding: 0 10px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); font-size: 14px; font-weight: 400; cursor: pointer; transition: background-color .15s, border-color .15s; }
.check:hover span { border-color: var(--primary); }
.check input:checked + span { background: var(--primary); border-color: var(--primary); color: #fff; font-weight: 600; }
.check input:focus-visible + span { outline: 2px solid var(--primary); outline-offset: 2px; }
.filters-foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 16px; border-top: 1px solid var(--border); background: var(--bg); border-radius: 0 0 12px 12px; }

/* ---- 結果 ---- */
.status-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 16px; margin-top: 8px; }
.status { margin: 0; font-size: 17px; font-weight: 700; }
.status:empty { display: none; }
/* ---- 載入中（細進度條） ---- */
.loader { flex-basis: 100%; display: flex; flex-direction: column; gap: 6px; padding: 4px 0; }
.loader[hidden] { display: none; }
.loader-bar { position: relative; display: block; height: 4px; border-radius: 2px; background: rgb(114 31 110 / .12); overflow: hidden; }
.loader-bar::after { content: ""; position: absolute; top: 0; bottom: 0; left: -40%; width: 40%; border-radius: 2px; background: var(--primary); animation: loader-slide 1.3s ease-in-out infinite; }
.loader-text { font-size: 14px; color: var(--muted); }
@keyframes loader-slide { to { left: 100%; } }
@media (prefers-reduced-motion: reduce) { .loader-bar::after { animation: none; left: 0; width: 100%; opacity: .35; } }
.results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.card { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 24px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px 18px; }
.card-main { min-width: 0; }
.card-side { grid-row: span 2; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.card-body { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
h3 { margin: 0; font-size: 17px; font-weight: 700; line-height: 1.4; overflow-wrap: anywhere; }
.alt-name { margin: 0; font-size: 14px; color: var(--muted); overflow-wrap: anywhere; }
.meta { margin: 4px 0 0; display: flex; flex-wrap: wrap; gap: 0 14px; font-size: 14px; color: var(--muted); }
.mono { font-family: ui-monospace, Consolas, monospace; font-size: 13px; }
.pre { white-space: pre-wrap; }
.badge { display: inline-flex; align-items: center; min-height: 24px; padding: 0 10px; border-radius: 999px; font-size: 12px; font-weight: 700; white-space: nowrap; }
.badge.now { background: var(--ok-bg); color: var(--ok); }
.badge.recent { background: var(--tint); color: var(--primary); }
.badge.old { background: #F1EFF1; color: #5F5A5F; border: 1px dashed var(--border); }
.strip { display: flex; gap: 5px; align-items: flex-end; }
.yr { display: flex; flex-direction: column; align-items: center; gap: 2px; }
.cells { display: flex; gap: 2px; }
.cell { display: block; width: 12px; height: 16px; border-radius: 3px; background: var(--cell); }
.cell.summer { width: 6px; }
.cell.on { background: var(--primary); }
.cell.cur { outline: 2px solid var(--ok); outline-offset: 1px; }
.yr span { font-size: 11px; line-height: 1; color: var(--muted); font-variant-numeric: tabular-nums; }
.last { margin: 0; font-size: 13px; color: var(--muted); white-space: nowrap; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.syl-sem { font-size: 13px; color: var(--muted); }
.pdf { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--radius); color: var(--link); font-size: 14px; font-weight: 500; text-decoration: none; white-space: nowrap; }
.pdf:hover { border-color: var(--link); background: var(--bg); }
.pdf .icon { width: 16px; height: 16px; }
.kind { display: inline-flex; align-items: center; min-height: 32px; padding: 0 10px; border-radius: 999px; background: var(--bg); color: var(--muted); font-size: 13px; white-space: nowrap; }
.full, .history { border-top: 1px solid var(--border); }
.fulltext { white-space: pre-line; overflow-wrap: anywhere; font-size: 14px; line-height: 1.7; color: var(--fg); background: var(--bg); border-radius: var(--radius); padding: 12px 14px; max-height: 480px; overflow-y: auto; }
.brief { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.tags, .desc { margin: 0; font-size: 14px; line-height: 1.6; color: var(--fg); overflow-wrap: anywhere; }
.tags { color: var(--muted); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.desc.folded { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
.label { display: inline-block; margin-right: 8px; padding: 0 6px; border-radius: 4px; background: var(--bg); color: var(--muted); font-size: 12px; font-weight: 600; line-height: 20px; vertical-align: 1px; }
.hits { display: flex; flex-direction: column; gap: 10px; }
.hit { display: flex; flex-direction: column; gap: 6px; }
.chip { align-self: flex-start; border-radius: 999px; background: var(--tint); color: var(--primary); font-size: 12px; font-weight: 600; padding: 2px 10px; }
.snippet { margin: 0; border-radius: var(--radius); background: var(--bg); color: var(--muted); font-size: 14px; line-height: 1.6; padding: 8px 12px; overflow-wrap: anywhere; }
mark { background: var(--mark); color: var(--fg); font-weight: 500; border-radius: 2px; padding: 0 2px; }
details { display: flex; flex-direction: column; gap: 6px; }
details > .snippet + .snippet, details > summary + .snippet { margin-top: 6px; }
summary { display: inline-flex; align-items: center; min-height: 40px; cursor: pointer; color: var(--link); font-size: 14px; }
summary:hover { text-decoration: underline; }
.history-body { display: flex; flex-direction: column; gap: 8px; }
.table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--radius); container-type: inline-size; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid var(--border); white-space: nowrap; }
th { background: var(--bg); font-weight: 600; color: var(--muted); }
tbody tr:last-child td { border-bottom: 0; }
td a { color: var(--link); }
.meta .tag { display: inline-flex; align-items: center; padding: 0 8px; border-radius: 999px; background: var(--tint); color: var(--primary); font-size: 12px; line-height: 22px; }
.meta .tag.prereq { background: #FFF4E5; color: #8A4B00; }
.note-row td { white-space: normal; padding: 0 0 8px; font-size: 13px; color: var(--muted); }
.note-row p { margin: 2px 0 0; position: sticky; left: 0; width: 100cqw; box-sizing: border-box; padding: 0 10px; }
.text-row td { white-space: normal; padding: 0 0 10px; }
/* 表格在手機上可左右捲動：全文固定在可見範圍內，不跟著表格寬度被裁切 */
.text-row .fulltext { position: sticky; left: 10px; width: calc(100cqw - 20px); box-sizing: border-box; }
td .linkish { min-height: 0; text-align: left; }
.more { align-self: center; }

@media (max-width: 820px) {
  .filters-grid { grid-template-columns: minmax(0, 1fr); }
  .group { border-right: 0; border-bottom: 1px solid var(--border); }
  .group:last-child { border-bottom: 0; }
}
@media (max-width: 600px) {
  .panel { padding: 14px; }
  .btn.search-btn { padding: 0 16px; }
  .btn.search-btn .btn-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .suggest { right: -60px; } /* 延伸到搜尋按鈕下方，和整列同寬 */
  .scope { width: 100%; }
  .seg { width: 100%; flex-wrap: nowrap; }
  .seg button { flex: 1 1 auto; padding: 0 6px; }
  .help-toggle { margin-left: 0; }
  /* 手機版的篩選是全螢幕面板，底部按鈕顯示符合的課程數 */
  .filters { position: fixed; inset: 0; z-index: 2147483000; display: flex; flex-direction: column; border: 0; border-radius: 0; padding-top: env(safe-area-inset-top, 0px); }
  .filters-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 16px; border-bottom: 1px solid var(--border); font-weight: 700; }
  .filters-grid { flex: 1; overflow-y: auto; overscroll-behavior: contain; }
  .filters-foot { border-radius: 0; padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)); }
  .card { grid-template-columns: minmax(0, 1fr); padding: 14px; }
  .card-side { grid-row: auto; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;
