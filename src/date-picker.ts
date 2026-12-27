// 日期（時間）選擇器。
//
// 和 combobox.ts 同一種做法：包在原生 <input> 外面，值仍以原本的 input 為準（YYYY-MM-DD 或 YYYY-MM-DDTHH:mm），
// 元件只負責顯示與互動。選好或打字改了值時，在原本的 input 上發出 input 與 change 事件。
// 可以直接打字（2027/1/4 9:00、116/1/4 都看得懂），也可以點月曆。
//
// 鍵盤：輸入框按 ↓ 開啟月曆；月曆裡方向鍵移動日期、PageUp／PageDown 換月、Enter 選取、Esc 關閉。

/** time：none 只有日期；optional 可以不填時間；required 一定有時間，沒填時用 defaultTime */
export type DatePickerOptions = { time?: 'none' | 'optional' | 'required'; defaultTime?: string; label?: string };
export type DatePicker = { el: HTMLElement; input: HTMLInputElement; sync(): void; close(): void };

const pad = (n: number) => String(n).padStart(2, '0');
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => iso(new Date(utc(day).getTime() + n * 86400_000));
function addMonths(day: string, n: number): string {
  const d = utc(day), first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${iso(first).slice(0, 8)}${pad(Math.min(d.getUTCDate(), last))}`;
}

/** 打字內容 → YYYY-MM-DD 或 YYYY-MM-DDTHH:mm；三位數的年份當民國年；看不懂回傳空字串 */
export function parseDateText(raw: string): string {
  const m = raw.trim().match(/^(\d{3,4})[/\-.年]\s*(\d{1,2})[/\-.月]\s*(\d{1,2})日?(?:[T\s]+(\d{1,2})[:：](\d{2}))?$/);
  if (!m) return '';
  const year = Number(m[1]) + (m[1].length === 3 ? 1911 : 0);
  const day = `${year}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`;
  const d = utc(day);
  if (Number.isNaN(d.getTime()) || iso(d) !== day) return '';
  if (m[4] === undefined) return day;
  return Number(m[4]) < 24 && Number(m[5]) < 60 ? `${day}T${pad(Number(m[4]))}:${m[5]}` : '';
}
/** YYYY-MM-DDTHH:mm → 2027/01/04 09:00；不是日期格式的文字原樣回傳 */
export const dateText = (value: string) => (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(value) ? value.replace(/-/g, '/').replace('T', ' ') : value);

const parseTime = (raw: string) => { const m = raw.trim().match(/^(\d{1,2})[:：]?(\d{2})$/); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${pad(Number(m[1]))}:${m[2]}` : ''; };
const today = () => iso(new Date(Date.now() + 8 * 3600_000)); // 台灣日期
let seq = 0;

export function datePicker(native: HTMLInputElement, { time = 'none', defaultTime = '00:00', label = native.getAttribute('aria-label') ?? '' }: DatePickerOptions = {}): DatePicker {
  const doc = native.ownerDocument, id = `${native.id || 'date'}-dp${++seq}`;
  const input = doc.createElement('input');
  Object.assign(input, { type: 'text', autocomplete: 'off', spellcheck: false, placeholder: time === 'none' ? '例如 2027/01/04' : '例如 2027/01/04 09:00' });
  input.className = 'date-input';
  if (label) input.setAttribute('aria-label', label);
  input.setAttribute('aria-haspopup', 'dialog');
  input.setAttribute('aria-expanded', 'false');
  // 標籤的 for 原本指向 native，改指向看得到的輸入框
  if (native.id) { input.id = native.id; native.id = `${native.id}-native`; }

  const pop = doc.createElement('div');
  pop.className = 'date-pop';
  pop.id = `${id}-pop`;
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', `選擇${label || '日期'}`);
  input.setAttribute('aria-controls', pop.id);
  const el = doc.createElement('div');
  el.className = 'date';
  native.replaceWith(el);
  native.type = 'hidden';
  el.append(native, input, pop);

  /** 月曆上目前移到的日期（方向鍵的位置），決定顯示哪個月 */
  let cursor = today();
  const dayOf = () => native.value.slice(0, 10), timeOf = () => native.value.slice(11, 16);

  function sync() { input.value = dateText(native.value); }
  function set(value: string) {
    const changed = value !== native.value;
    native.value = value;
    sync();
    if (!changed) return;
    native.dispatchEvent(new Event('input', { bubbles: true }));
    native.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /** 依 time 設定補上或拿掉時間 */
  const withTime = (day: string, t: string) => (!day || time === 'none' ? day : t ? `${day}T${t}` : time === 'required' ? `${day}T${defaultTime}` : day);

  function render() {
    const [y, m] = cursor.split('-').map(Number), first = `${cursor.slice(0, 8)}01`;
    const start = addDays(first, -((utc(first).getUTCDay() + 6) % 7)), chosen = dayOf(), now = today();
    const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
    pop.innerHTML = `<div class="date-head"><button type="button" class="btn secondary small" data-move="-1" aria-label="上個月">‹</button><b aria-live="polite">${y} 年 ${m} 月</b><button type="button" class="btn secondary small" data-move="1" aria-label="下個月">›</button></div>
      <div class="date-grid">${'一二三四五六日'.split('').map(w => `<span aria-hidden="true">${w}</span>`).join('')}${days.map(d => {
        const [, dm, dd] = d.split('-').map(Number);
        return `<button type="button" data-day="${d}" tabindex="${d === cursor ? 0 : -1}" aria-label="${d.slice(0, 4)} 年 ${dm} 月 ${dd} 日" aria-pressed="${d === chosen}" class="${dm === m ? '' : 'other'}${d === now ? ' today' : ''}">${dd}</button>`;
      }).join('')}</div>
      ${time === 'none' ? '' : `<label class="date-time"><span>時間${time === 'optional' ? '（可不填）' : ''}</span><input type="text" inputmode="numeric" autocomplete="off" placeholder="${time === 'optional' ? '例如 12:00' : defaultTime}" value="${timeOf()}"></label>`}
      <div class="date-foot"><button type="button" class="btn secondary small" data-clear>清除</button><button type="button" class="btn small" data-done>完成</button></div>`;
  }
  const focusCursor = () => pop.querySelector<HTMLElement>(`[data-day="${cursor}"]`)?.focus();

  function open(toCalendar = false) {
    if (pop.hidden) {
      cursor = dayOf() || today();
      render();
      pop.hidden = false;
      el.classList.add('open');
      input.setAttribute('aria-expanded', 'true');
    }
    if (toCalendar) focusCursor();
  }
  function close() {
    if (pop.hidden) return;
    pop.hidden = true;
    el.classList.remove('open');
    input.setAttribute('aria-expanded', 'false');
  }
  /** 打字的內容看得懂才採用，看不懂就還原成原本的值 */
  function commitText() {
    const raw = input.value.trim();
    if (!raw) return set('');
    if (raw === dateText(native.value)) return;
    const v = parseDateText(raw);
    if (v) set(withTime(v.slice(0, 10), v.slice(11))); else sync();
  }
  function commitTime() {
    const t = pop.querySelector<HTMLInputElement>('.date-time input');
    if (!t || pop.hidden) return;
    const v = parseTime(t.value);
    if (dayOf() && (v || !t.value.trim())) set(withTime(dayOf(), v));
    t.value = v || timeOf();
  }
  function choose(day: string) {
    const typed = parseTime(pop.querySelector<HTMLInputElement>('.date-time input')?.value ?? '');
    cursor = day;
    set(withTime(day, typed));
    if (time === 'none') { close(); input.focus(); return; }
    render();
    focusCursor();
  }

  input.addEventListener('click', () => open());
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); commitText(); open(true); }
    else if (e.key === 'Enter') { e.preventDefault(); commitText(); close(); }
    else if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
  });
  input.addEventListener('change', e => { e.stopPropagation(); commitText(); if (!pop.hidden) { cursor = dayOf() || cursor; render(); } });
  pop.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.day) choose(b.dataset.day);
    else if (b.dataset.move) { const t = b.dataset.move; commitTime(); cursor = addMonths(cursor, Number(t)); render(); pop.querySelector<HTMLElement>(`[data-move="${t}"]`)!.focus(); }
    else if ('clear' in b.dataset) { set(''); close(); input.focus(); }
    else if ('done' in b.dataset) { commitTime(); close(); input.focus(); }
  });
  // 時間欄是元件內部的欄位，不讓外層的表單以為是自己的
  pop.addEventListener('input', e => e.stopPropagation());
  pop.addEventListener('change', e => { e.stopPropagation(); commitTime(); });
  pop.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); input.focus(); return; }
    if (!(e.target as HTMLElement).dataset.day) { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); commitTime(); close(); input.focus(); } return; }
    const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key];
    const next = step ? addDays(cursor, step) : e.key === 'PageUp' ? addMonths(cursor, -1) : e.key === 'PageDown' ? addMonths(cursor, 1) : '';
    if (!next) return;
    e.preventDefault();
    cursor = next;
    render();
    focusCursor();
  });
  // 焦點或點擊離開整個元件時收起（重畫月曆時焦點會短暫消失，所以不能只看 relatedTarget 是空的）
  el.addEventListener('focusout', e => { const to = e.relatedTarget as Node | null; if (to && !el.contains(to)) { commitTime(); close(); } });
  doc.addEventListener('pointerdown', e => { if (!pop.hidden && !e.composedPath().includes(el)) { commitTime(); close(); } });

  sync();
  return { el, input, sync, close };
}

/** 把 root 底下 ui.dateInput() 產生的欄位都換成選擇器 */
export function attachDatePickers(root: ParentNode): DatePicker[] {
  return [...root.querySelectorAll<HTMLInputElement>('input[data-date]')].map(n => datePicker(n, { time: n.dataset.date as DatePickerOptions['time'], defaultTime: n.dataset.defaultTime }));
}
