// 搜尋頁（widget）的共用元件。每個元件回傳 DOM 元素，樣式在 src/widget-style.ts 的對應 class。
// 畫面上同一種東西一律用這裡的元件產生，不要在 widget.ts 另外手寫標記，外觀與行為才會一致。
// 課綱文字來自外部，元件一律以 textContent / 文字節點放進畫面，只有固定的圖示字串用 innerHTML。

export type Child = Node | string | null | false | undefined;
type Attrs = Record<string, string>;

/** 建立元素：h('p', { class: 'x' }, '文字', 子元素…)；null / false 的子元素會略過 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v; else el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== false && c !== undefined) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}

// ---- 圖示（線條 SVG，跟著文字顏色） ----
export const icons = {
  search: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" d="m21 21-5.2-5.2M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z"/></svg>',
  external: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"/></svg>',
  filter: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" d="M4 6h16M7 12h10M10 18h4"/></svg>',
} as const;
export function icon(name: keyof typeof icons) { const s = h('span', { class: 'icon' }); s.innerHTML = icons[name]; return s; } // 固定的圖示字串，非外部資料

// ---- 按鈕 ----
/**
 * primary：實心主要按鈕（搜尋）；secondary：外框次要按鈕（篩選、清除、顯示更多）；
 * link：像連結的文字按鈕（展開簡述、使用說明、清除全部）；pill：右上角的小圓角按鈕（語言切換、完成）。
 */
export type ButtonVariant = 'primary' | 'secondary' | 'link' | 'pill';
const BUTTON_CLASS: Record<ButtonVariant, string> = { primary: 'btn', secondary: 'btn secondary', link: 'linkish', pill: 'lang-toggle' };
export type ButtonOpts = { variant?: ButtonVariant; cls?: string; submit?: boolean; attrs?: Attrs; onClick?: (e: MouseEvent) => void };
export function button(o: ButtonOpts = {}, ...children: Child[]): HTMLButtonElement {
  const cls = [o.variant ? BUTTON_CLASS[o.variant] : '', o.cls ?? ''].filter(Boolean).join(' ');
  const b = h('button', { type: o.submit ? 'submit' : 'button', ...(cls ? { class: cls } : {}), ...o.attrs }, ...children);
  if (o.onClick) b.addEventListener('click', o.onClick);
  return b;
}

/**
 * 展開／收合按鈕：同步 aria-expanded，按下時呼叫 onToggle(open)。
 * 回傳 set(open) 讓程式從外面改狀態（例如按 Esc 收起面板）。
 */
export function disclosure(btn: HTMLButtonElement, onToggle: (open: boolean) => void, controls?: HTMLElement) {
  btn.setAttribute('aria-expanded', 'false');
  if (controls?.id) btn.setAttribute('aria-controls', controls.id);
  const set = (open: boolean) => btn.setAttribute('aria-expanded', String(open));
  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    set(open);
    onToggle(open);
  });
  return { set, get open() { return btn.getAttribute('aria-expanded') === 'true'; } };
}

/** 可移除的條件標籤（按下即移除該條件） */
export function chipButton(label: string, ariaLabel: string, onRemove: () => void) {
  return button({ cls: 'chip-btn', attrs: { 'aria-label': ariaLabel }, onClick: onRemove }, label, h('span', { 'aria-hidden': 'true', class: 'x' }, '×'));
}

/** 搜尋框下方的建議字詞（熱門搜尋）：show([]) 收起 */
export function suggestions(uid: string) {
  const title = h('p', { class: 'suggest-title', id: `suggest-${uid}` });
  const row = h('div', { class: 'suggest-row' });
  const el = h('div', { class: 'suggest', role: 'group', 'aria-labelledby': title.id, hidden: '' }, title, row);
  el.addEventListener('mousedown', e => e.preventDefault()); // 按下時不讓搜尋框失焦，否則清單會先收起來
  return {
    el,
    setTitle(text: string) { title.textContent = text; },
    show(words: string[], onPick: (w: string) => void = () => {}) {
      row.replaceChildren(...words.map(w => button({ cls: 'suggest-btn', onClick: () => onPick(w) }, w)));
      el.hidden = words.length === 0;
    },
  };
}

/** 一組互斥按鈕（開課期間）：選中的按鈕 aria-pressed=true */
export function segmented<V extends string>(values: readonly V[], labelledBy: string, onPick: (v: V) => void) {
  const items = values.map(v => ({ v, el: button({ attrs: { 'data-scope': v, 'aria-pressed': 'false' }, onClick: () => onPick(v) }) }));
  const el = h('div', { class: 'seg', role: 'group', 'aria-labelledby': labelledBy }, ...items.map(i => i.el));
  return { el, items, select(v: V) { for (const i of items) i.el.setAttribute('aria-pressed', String(i.v === v)); } };
}

// ---- 連結 ----
/** 開新分頁的外部連結（PDF 課綱） */
export const extLink = (href: string, attrs: Attrs, ...children: Child[]) =>
  h('a', { ...attrs, href, target: '_blank', rel: 'noopener noreferrer' }, ...children);

// ---- 標籤 ----
/** 灰底小標籤：AIA、X-Class、遠距課、通識類別 */
export const tag = (text: string, o: { title?: string; cls?: string } = {}) =>
  h('span', { class: o.cls ? `tag ${o.cls}` : 'tag', ...(o.title ? { title: o.title } : {}) }, text);
/** 卡片右上的狀態標籤：本學期／近年開過／近年未開 */
export const badge = (kind: 'now' | 'recent' | 'old', text: string, title: string) => h('span', { class: `badge ${kind}`, title }, text);
/** 命中次數標籤 */
export const chip = (text: string) => h('span', { class: 'chip' }, text);
/** 粗體小字標題（TAG、簡述） */
export const label = (text: string) => h('span', { class: 'label' }, text);

// ---- 文字 ----
/** 灰色說明文字；small 為更小的字 */
export const hint = (text = '', o: { small?: boolean; cls?: string } = {}) =>
  h('p', { class: ['hint', o.small ? 'small' : '', o.cls ?? ''].filter(Boolean).join(' ') }, text);

/** 載入中：一條來回滑動的細進度條加一行短文字。課程清單、課綱、歷年開課紀錄共用。
 *  系統設定「減少動態效果」時進度條停住（見 widget-style.ts），只留文字。set(null) 收起來。 */
export function loader(text = '') {
  const labelEl = h('span', { class: 'loader-text' }, text);
  const el = h('div', { class: 'loader' }, h('span', { class: 'loader-bar', 'aria-hidden': 'true' }), labelEl);
  return { el, set(next: string | null) { el.hidden = next === null; if (next !== null) labelEl.textContent = next; } };
}
/** 區塊內的載入中（含 role=status，讓螢幕閱讀器讀出） */
export const loading = (text: string) => h('div', { role: 'status' }, loader(text).el);

// ---- 表單 ----
/** 標籤＋欄位的一格 */
export const field = (labelEl: HTMLElement, control: HTMLElement, cls = '') => h('div', { class: cls ? `field ${cls}` : 'field' }, labelEl, control);
/** 指向某個欄位的 label（文字之後由 renderChrome 依語言填入） */
export const labelFor = (el: HTMLElement, cls?: string) => h('label', { for: el.id, ...(cls ? { class: cls } : {}) });
export const selectInput = (name: string, uid: string) => h('select', { id: `${name}-${uid}`, class: 'input', name });
export const searchInput = (name: string, uid: string, cls = '') =>
  h('input', { id: `${name}-${uid}`, class: cls ? `input ${cls}` : 'input', type: 'search', autocomplete: 'off', enterkeyhint: 'search', name });

/** 一組勾選框（星期、時段、學期）：legend 與每個選項的文字之後由語言填入 */
export function checkGroup<V extends string>(values: readonly V[], name: string) {
  const legend = h('legend', {});
  const items = values.map(v => {
    const box = h('input', { type: 'checkbox', name, value: v });
    const text = h('span', {});
    return { v, box, text, el: h('label', { class: 'check' }, box, text) };
  });
  const el = h('fieldset', { class: 'checks' }, legend, h('div', { class: 'check-row' }, ...items.map(i => i.el)));
  return { el, legend, items };
}

// ---- 版面 ----
/** 可展開的區塊（原生 details） */
export const details = (summary: string, attrs: Attrs = {}, ...children: Child[]) =>
  h('details', attrs, h('summary', {}, summary), ...children);

/** 表格：外層可左右捲動 */
export function dataTable(head: string[], rows: HTMLTableRowElement[]) {
  const thead = h('thead', {}, h('tr', {}, ...head.map(x => h('th', { scope: 'col' }, x))));
  return h('div', { class: 'table-wrap' }, h('table', {}, thead, h('tbody', {}, ...rows)));
}
/** 跨整列的一格（表格內的備註列、展開的全文） */
export const fullRow = (cls: string, colspan: number, ...children: Child[]) =>
  h('tr', { class: cls }, h('td', { colspan: String(colspan) }, ...children));
