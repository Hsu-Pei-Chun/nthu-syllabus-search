// 上傳頁的共用元件：每個元件是一個回傳 HTML 字串的函式，樣式在 scripts/admin.html 的對應 class。
// 畫面上同一種東西一律用這裡的元件產生，不要在 admin.ts 另外手寫標記，外觀才會一致。

export const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Attrs = Record<string, string | boolean | undefined>;
const attrs = (a: Attrs = {}) => Object.entries(a)
  .filter(([, v]) => v !== undefined && v !== false)
  .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(String(v))}"`)).join('');

// ---- 圖示（線條 SVG，跟著文字顏色） ----
export const icons = {
  download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12m0 0-5-5m5 5 5-5M4 21h16"/></svg>',
  upload: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 16V4m0 0-5 5m5-5 5 5M4 20h16"/></svg>',
};

// ---- 按鈕：主要（primary）／次要（secondary），small 是圓角小按鈕 ----
export type ButtonOpts = { variant?: 'primary' | 'secondary'; small?: boolean; grow?: boolean; id?: string; action?: string; type?: 'button' | 'submit'; disabled?: boolean; icon?: string; ariaLabel?: string; data?: Record<string, string> };
export function button(label: string, o: ButtonOpts = {}): string {
  const cls = ['btn', o.variant === 'secondary' ? 'secondary' : '', o.small ? 'small' : '', o.grow ? 'grow' : ''].filter(Boolean).join(' ');
  return `<button${attrs({ type: o.type ?? 'button', class: cls, id: o.id, 'data-action': o.action, 'aria-label': o.ariaLabel, disabled: o.disabled, ...Object.fromEntries(Object.entries(o.data ?? {}).map(([k, v]) => [`data-${k}`, v])) })}>${o.icon ?? ''}${esc(label)}</button>`;
}

/** 文字連結（含下載範本這種帶圖示的連結）；external 會開新分頁 */
export function link(label: string, href: string, o: { icon?: string; download?: string; external?: boolean; strong?: boolean } = {}): string {
  return `<a${attrs({ class: o.strong ? 'link strong' : 'link', href, download: o.download, target: o.external ? '_blank' : undefined, rel: o.external ? 'noopener' : undefined })}>${o.icon ?? ''}${esc(label)}</a>`;
}

/** 一排按鈕 */
export const actions = (...buttons: string[]) => `<div class="actions">${buttons.join('')}</div>`;

/** 頁首的頁籤（目前所在的頁籤反白） */
export const tab = (label: string, href: string, current: boolean) => `<a${attrs({ class: 'tab', href, 'aria-current': current ? 'page' : undefined })}>${esc(label)}</a>`;

// ---- 標籤 ----
export type PillState = 'ok' | 'bad' | 'wait';
const PILL_TEXT: Record<PillState, string> = { ok: '已套用', bad: '失敗', wait: '匯入中' };
/** 處理結果標籤：已套用／失敗／匯入中 */
export const pill = (state: PillState) => `<span class="pill ${state}">${PILL_TEXT[state]}</span>`;
/** 檔案類型標籤（Excel 綠、HTML 藍） */
export const badge = (type: 'Excel' | 'HTML') => `<span class="badge${type === 'HTML' ? ' html' : ''}">${type}</span>`;

// ---- 訊息與區塊 ----
export type Tone = 'info' | 'done' | 'error';
/** 一行訊息：done 綠底、error 紅字；內容已是 HTML 時用 html: true */
export function message(text: string, tone: Tone = 'info', o: { html?: boolean } = {}): string {
  return `<p class="msg ${tone}">${o.html ? text : esc(text)}</p>`;
}
export const hint = (html: string) => `<p class="hint">${html}</p>`;
/** 卡片內的淡色框（檢查結果、處理中、完成）；error 為淡紅底 */
export const box = (inner: string, tone: 'normal' | 'error' = 'normal') => `<div class="box${tone === 'error' ? ' error-box' : ''}">${inner}</div>`;
/** 不確定要多久的進度條（細的來回滑動條，與搜尋頁的載入條一致） */
export const progressBar = () => '<div class="bar" role="progressbar" aria-label="處理中"><i></i></div>';
/** 需要使用者留意的警告（黃底）：標題＋說明 */
export const warning = (title: string, text = '') => `<div class="warn" role="alert"><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}</div>`;
/** 可展開的處理紀錄 */
export const logDetails = (lines: string[], summary = '處理紀錄') => (lines.length ? `<details><summary>${esc(summary)}</summary><pre>${esc(lines.join('\n'))}</pre></details>` : '');
/** 檢查結果清單：good 前面打勾，note 灰字 */
export const checks = (items: { text: string; tone: 'good' | 'note' }[]) => `<ul class="checks">${items.map(i => `<li class="${i.tone}">${esc(i.text)}</li>`).join('')}</ul>`;

// ---- 卡片 ----
/** 卡片標題列：圓形編號＋標題＋類型標籤 */
export const cardHead = (no: number, title: string, id: string, type: 'Excel' | 'HTML') =>
  `<div class="card-head"><span class="no">${no}</span><h2 id="${esc(id)}">${esc(title)}</h2>${badge(type)}</div>`;

/** 「目前使用」的一列：標籤、檔名、小字說明、右側可選的結果標籤 */
export function statusRow(label: string, value: string, sub?: string, state?: PillState): string {
  return `<li><span class="k">${esc(label)}</span><span class="v">${esc(value)}${sub ? `<br><small>${esc(sub)}</small>` : ''}</span>${state ? pill(state) : ''}</li>`;
}
export const statusList = (rows: string[]) => `<ul class="status">${rows.join('')}</ul>`;

/** 拖放上傳區（也可以點一下選檔） */
export function dropzone(text: string, accept: string): string {
  return `<label class="drop">${icons.upload}<span>${esc(text)}</span><span class="link strong">或選擇檔案</span><input type="file" accept="${esc(accept)}"></label>`;
}

// ---- 表格（上傳紀錄） ----
/** 窄螢幕時每列變成一張小卡；cell 的 label 會成為 data-l，供手機版排版 */
export function table(headers: { label: string; hidden?: boolean }[], rows: { label: string; html: string; cls?: string }[][]): string {
  const th = headers.map(h => `<th>${h.hidden ? `<span class="sr">${esc(h.label)}</span>` : esc(h.label)}</th>`).join('');
  const body = rows.map(r => `<tr>${r.map(c => `<td data-l="${esc(c.label)}"${c.cls ? ` class="${c.cls}"` : ''}>${c.html}</td>`).join('')}</tr>`).join('');
  return `<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// ---- 搜尋分析 ----
/** 總覽數字：名稱、數值、說明 */
export const stat = (label: string, value: string, sub: string) => `<div class="stat"><div class="k">${esc(label)}</div><div class="v">${esc(value)}</div><div class="s">${esc(sub)}</div></div>`;

/** 直條圖：每條上方標數值、下方標日期 */
export function columns(items: { label: string; title: string; n: number }[]): string {
  const max = Math.max(1, ...items.map(i => i.n));
  return `<ol class="cols">${items.map(i => `<li title="${esc(`${i.title}：${i.n.toLocaleString('en-US')} 次`)}"><span>${i.n.toLocaleString('en-US')}</span><i style="height:${(i.n / max * 75).toFixed(1)}%"></i><span class="d">${esc(i.label)}</span></li>`).join('')}</ol>`;
}

/** 名稱、次數與橫條；max 是同一組最大的次數 */
export const meter = (name: string, n: number, max: number, sub = '') =>
  `<div class="meter"><div class="t"><span>${esc(name)}${sub ? ` <small>${esc(sub)}</small>` : ''}</span><b>${n.toLocaleString('en-US')}</b></div><div class="track"><i style="width:${(n / Math.max(1, max) * 100).toFixed(1)}%"></i></div></div>`;
export const rankList = (rows: string[], cls = '') => `<ol class="rank${cls ? ` ${cls}` : ''}">${rows.map(r => `<li>${r}</li>`).join('')}</ol>`;
/** 清單每列右側的文字按鈕（隱藏／恢復） */
export const rowAction = (label: string, ariaLabel: string, data: Record<string, string>) =>
  `<button${attrs({ type: 'button', class: 'act', 'aria-label': ariaLabel, ...Object.fromEntries(Object.entries(data).map(([k, v]) => [`data-${k}`, v])) })}>${esc(label)}</button>`;

// ---- 表單（排版規則見 docs/design-guide.md，間距與寬度只在這裡的元件和 .field、.form-row、.stack 決定） ----
/** 必填標示：接在標籤或區塊標題後面，由 field()、formBlock() 的 required 加上 */
const must = '<span class="must">必填</span>';
/** 欄位寬度依內容長短：s 數字，m 日期、代碼、姓名，不給就佔滿 */
export type FieldSize = 's' | 'm' | '';
/** 表單欄位：標籤、輸入元件、說明由上而下（control 是 input()、textarea()，後面可接 counter()、hint）；區塊標題已經說明時 label 給空字串 */
export const field = (label: string, control: string, size: FieldSize = '', required = false) => {
  const cls = `field${size ? ` ${size}` : ''}`;
  return label ? `<label class="${cls}"><span>${esc(label)}${required ? must : ''}</span>${control}</label>` : `<div class="${cls}">${control}</div>`;
};
/** 欄位下方的格式說明，和沒填對時的紅字（輸入框另加 aria-invalid="true"，框線變紅） */
export const fieldNote = (text: string) => `<span class="count">${esc(text)}</span>`;
export const fieldError = (text: string) => `<span class="count bad">${esc(text)}</span>`;
/** 系統算出來的結果：小字名稱在上、粗體內容在下，橫向並排 */
export const summary = (items: [label: string, value: string][]) => `<dl class="box summary">${items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
/** 並排的欄位；放不下時自動換行 */
export const formRow = (...fields: string[]) => `<div class="form-row">${fields.join('')}</div>`;
/** 直排的欄位或小區塊，間距固定；tight 給標題和它的內容 */
export const stack = (inner: string, tight = false) => `<div class="stack${tight ? ' tight' : ''}">${inner}</div>`;
/** 選項少又短（三個以內、合計 24 字以內）就排成一列，否則一行一個 */
const isShort = (items: [string, string][]) => items.length <= 3 && items.reduce((n, [, label]) => n + label.length, 0) <= 24;
const optionGroup = (legend: string, items: [string, string][], options: string, hideLegend = false) =>
  `<fieldset class="radios${isShort(items) ? ' inline' : ''}"><legend${hideLegend ? ' class="sr"' : ''}>${esc(legend)}</legend><div class="options">${options}</div></fieldset>`;
export const input = (value: string, a: Attrs = {}) => `<input${attrs({ type: 'text', autocomplete: 'off', ...a, value })}>`;
export const textarea = (value: string, a: Attrs = {}) => `<textarea${attrs({ rows: '3', ...a })}>${esc(value)}</textarea>`;
/** 一個選項（方框或圓鈕＋文字）；勾選框與單選的外觀、點擊範圍都由這裡決定 */
const option = (type: 'checkbox' | 'radio', label: string, checked: boolean, a: Attrs) => `<label class="check"><input${attrs({ type, checked, ...a })}><span>${esc(label)}</span></label>`;
/** 單一勾選框（data-* 由呼叫端決定） */
export const check = (label: string, checked: boolean, a: Attrs = {}) => option('checkbox', label, checked, a);
/** 一組單選；hideLegend：區塊標題已經說明，只留給螢幕報讀 */
export const radios = (legend: string, name: string, items: [value: string, label: string][], value: string, a: Attrs = {}, hideLegend = false) =>
  optionGroup(legend, items, items.map(([v, label]) => option('radio', label, v === value, { name, value: v, ...a })).join(''), hideLegend);
const checkItems = (items: [string, string][], values: readonly string[], a: Attrs) => items.map(([v, label]) => check(label, values.includes(v), { ...a, 'data-i': v })).join('');
/** 一組複選；每個選項的 data-i 是它的值 */
export const checkGroup = (legend: string, items: [value: string, label: string][], values: readonly string[], a: Attrs = {}) =>
  optionGroup(legend, items, checkItems(items, values, a));
/** 選項很多的複選（異動項目）：等寬欄位對齊，欄數隨畫面寬度增減 */
export const picks = (legend: string, items: [value: string, label: string][], values: readonly string[], a: Attrs = {}) =>
  `<fieldset class="picks"><legend>${esc(legend)}</legend>${checkItems(items, values, a)}</fieldset>`;
/** 目前字數／上限；over 是超過時接在後面的說明 */
export const counter = (n: number, max: number, over: string) => `<span class="count${n > max ? ' over' : ''}">${esc(counterText(n, max, over))}</span>`;
export const counterText = (n: number, max: number, over: string) => `${n}／${max} bytes${n > max ? `，${over}` : ''}`;
/** 原始資料（左）與異動內容（右）的對照區塊；nowLabel 是右欄的小標 */
export const editBlock = (title: string, was: string[], now: string, nowLabel = '擬異動內容') =>
  `<div class="edit"><h3>${esc(title)}</h3><div class="was"><p class="side">原始資料</p>${(was.some(Boolean) ? was : ['（無）']).map(w => `<p>${esc(w)}</p>`).join('')}</div><div class="now stack"><p class="side">${esc(nowLabel)}</p>${now}</div></div>`;
/** 多筆清單：一筆一列，可以增刪。rows 是每列的輸入元件；action 會得到 <action>-add 與 <action>-del（data-i 是第幾列） */
export const rowList = (rows: string[], o: { action: string; addLabel: string; canDelete: boolean; canAdd?: boolean; data?: Record<string, string>; note?: string }) =>
  `<div class="stack tight">${rows.map((r, i) => `<div class="row">${r}${o.canDelete ? button('刪除', { variant: 'secondary', action: `${o.action}-del`, data: { ...o.data, i: String(i) } }) : ''}</div>`).join('')}${
    o.note ? hint(o.note) : ''}${
    o.canAdd === false ? '' : actions(button(o.addLabel, { variant: 'secondary', small: true, action: `${o.action}-add`, data: o.data }))}</div>`;
/** 名稱與內容對照（期限、申請流程） */
export const defs = (rows: [name: string, text: string][]) => `<dl class="defs">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
/** 日期（時間）欄位；畫好之後用 attachDatePickers()（date-picker.ts）換成選擇器。值是 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm */
export const dateInput = (value: string, o: { time?: 'none' | 'optional' | 'required'; defaultTime?: string } = {}, a: Attrs = {}) =>
  `<input${attrs({ type: 'hidden', 'data-date': o.time ?? 'none', 'data-default-time': o.defaultTime, ...a, value })}>`;
/** 帶標籤的日期欄位。選擇器裡有按鈕，不能整個包在 <label> 裡，所以用 id 對應 */
export const dateField = (label: string, id: string, control: string) => `<div class="field"><label for="${esc(id)}">${esc(label)}</label>${control}</div>`;
/** 一塊相關的欄位：標題＋內容，區塊之間有分隔線（增開課程用） */
export const formBlock = (title: string, control: string, required = false) => `<div class="part"><h3>${esc(title)}${required ? must : ''}</h3><div class="stack">${control}</div></div>`;
/** 選填項目：平常收起來只占一列，按「填寫」才展開；filled 表示收起來但裡面有內容 */
export const fold = (title: string, control: string, o: { key: string; open: boolean; filled: boolean; sub?: string }) =>
  `<div class="fold"><div class="fold-head"><div><h4>${esc(title)}</h4>${o.filled && !o.open ? '<span class="pill ok">已填寫</span>' : o.sub ? `<span class="count">${esc(o.sub)}</span>` : ''}</div>
    <button${attrs({ type: 'button', class: 'act', 'data-action': 'fold', 'data-i': o.key, 'aria-expanded': String(o.open), 'aria-label': `${o.open ? '收合' : '填寫'}${title}` })}>${o.open ? '收合' : '填寫'}</button></div>${o.open ? `<div class="stack">${control}</div>` : ''}</div>`;
/** 固定在畫面底部的列：左邊是進度，右邊是主要按鈕 */
export const stickyBar = (status: string, control: string) => `<div class="sticky-bar"><p aria-live="polite">${status}</p>${control}</div>`;
/** 剛移除的項目，可以復原 */
export const undo = (text: string, action: string) => `<div class="undo" role="status"><span>${esc(text)}</span>${button('復原', { variant: 'secondary', small: true, action })}</div>`;
/** 還要處理的項目：淺灰底，只有圖示是紅色。給 action 時每一項是一個短按鈕（data-i 是第幾項），點了跳到欄位；detail 是滑鼠停留時的完整說明 */
export const problems = (title: string, items: (string | { label: string; detail: string })[], action?: string) => `<div class="problems" role="alert" tabindex="-1"><b>${esc(title)}</b><ul>${items.map((x, i) => {
  const { label, detail } = typeof x === 'string' ? { label: x, detail: undefined } : x;
  return `<li>${action ? `<button${attrs({ type: 'button', 'data-action': action, 'data-i': String(i), title: detail })}>${esc(label)}</button>` : esc(label)}</li>`;
}).join('')}</ul></div>`;
