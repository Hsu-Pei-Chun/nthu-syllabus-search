// 可打字搜尋的下拉選單（combobox）。
//
// 包在原生 <select> 外面：選項與目前的值仍以 <select> 為準（表單名稱、測試、程式都照舊讀寫 select.value），
// 元件只負責顯示與互動。選到選項時更新 select.value 並在 select 上發出 change 事件。
// 程式直接改了 select 的值或選項時，呼叫 sync() 讓顯示跟上。
//
// 無障礙：依 WAI-ARIA combobox（listbox 彈出）模式，輸入框 role=combobox，清單 role=listbox，
// 以 aria-activedescendant 標示目前項目。鍵盤：↓↑ 移動、Enter 選取、Esc 關閉並還原、Home/End、Tab 離開。

export type ComboboxText = {
  /** 沒有符合的選項時顯示 */
  noMatch: string;
  /** 清單的無障礙名稱，例如「系所選項」 */
  listLabel?: string;
};

export type ComboboxOptions = {
  /** false：選項少的選單，不能打字篩選，只點選（行為同一般下拉選單） */
  searchable?: boolean;
};

export type Combobox = {
  /** 外層元素，放進版面裡取代原本的 select */
  el: HTMLElement;
  input: HTMLInputElement;
  /** select 的值或選項被程式改過之後呼叫 */
  sync(): void;
  /** 切換語言等需要更新文字時呼叫 */
  setText(text: ComboboxText): void;
  close(): void;
};

/** 比對用：忽略大小寫與空白 */
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

let seq = 0;

export function combobox(select: HTMLSelectElement, text: ComboboxText, { searchable = true }: ComboboxOptions = {}): Combobox {
  const doc = select.ownerDocument;
  const id = `${select.id || 'combo'}-cb${++seq}`;
  const input = doc.createElement('input');
  input.type = 'text';
  input.className = select.className + ' combo-input';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', searchable ? 'list' : 'none');
  input.readOnly = !searchable;
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', `${id}-list`);
  // label for= 原本指向 select；改指向輸入框，select 只保留給程式讀寫
  if (select.id) { input.id = select.id; select.id = `${select.id}-native`; }

  const list = doc.createElement('ul');
  list.id = `${id}-list`;
  list.className = 'combo-list';
  list.setAttribute('role', 'listbox');
  list.hidden = true;

  const el = doc.createElement('div');
  el.className = 'combo';
  select.replaceWith(el);
  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  el.append(select, input, list);

  let open = false;
  let active = -1;
  /** 目前清單上的選項（篩選後） */
  let shown: HTMLOptionElement[] = [];
  let txt = text;

  const label = () => select.options[select.selectedIndex]?.textContent ?? '';
  const options = () => [...select.options];

  function sync() {
    if (!open) input.value = label();
    input.title = label();
  }

  function setActive(i: number) {
    const items = [...list.querySelectorAll<HTMLElement>('[role="option"]')];
    items.forEach((li, j) => li.classList.toggle('active', j === i));
    active = i;
    const cur = items[i];
    if (cur) {
      input.setAttribute('aria-activedescendant', cur.id);
      // scrollIntoView 會捲動整頁；只捲清單本身
      const top = cur.offsetTop, bottom = top + cur.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    } else input.removeAttribute('aria-activedescendant');
  }

  function render(query: string) {
    const q = norm(query);
    shown = q ? options().filter(o => norm(o.textContent ?? '').includes(q) || norm(o.value).includes(q)) : options();
    list.replaceChildren(...shown.map((o, i) => {
      const li = doc.createElement('li');
      li.id = `${id}-opt${i}`;
      li.setAttribute('role', 'option');
      li.className = 'combo-option';
      li.textContent = o.textContent;
      li.setAttribute('aria-selected', String(o.value === select.value));
      // mousedown 而非 click：避免輸入框先失焦把清單關掉
      li.addEventListener('mousedown', e => { e.preventDefault(); choose(o); });
      return li;
    }));
    if (!shown.length) {
      const li = doc.createElement('li');
      li.className = 'combo-empty';
      li.textContent = txt.noMatch;
      list.append(li);
    }
    const sel = shown.findIndex(o => o.value === select.value);
    setActive(q ? (shown.length ? 0 : -1) : sel);
  }

  function openList() {
    if (open) return;
    open = true;
    input.setAttribute('aria-expanded', 'true');
    list.hidden = false;
    el.classList.add('open');
    render('');
    if (searchable) input.select();
  }

  function close() {
    if (!open) return;
    open = false;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    list.hidden = true;
    el.classList.remove('open');
    sync();
  }

  function choose(o: HTMLOptionElement) {
    const changed = select.value !== o.value;
    select.value = o.value;
    close();
    if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  if (searchable) input.addEventListener('focus', openList);
  input.addEventListener('click', () => { if (!searchable && open) close(); else openList(); });
  input.addEventListener('input', () => { if (!open) openList(); render(input.value); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', e => {
    const n = shown.length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) { openList(); return; }
        if (n) setActive(active < n - 1 ? active + 1 : 0);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) { openList(); return; }
        if (n) setActive(active > 0 ? active - 1 : n - 1);
        break;
      case 'Home': if (open && n) { e.preventDefault(); setActive(0); } break;
      case 'End': if (open && n) { e.preventDefault(); setActive(n - 1); } break;
      case ' ':
        if (searchable) break;
        // 只點選的選單：空白鍵和 Enter 一樣可以開啟、選取
        // falls through
      case 'Enter':
        if (!searchable && !open) { e.preventDefault(); openList(); return; }
        // 清單開著時 Enter 是選取，不送出表單
        if (open) { e.preventDefault(); if (shown[active]) choose(shown[active]); else close(); }
        break;
      case 'Escape':
        // 只關閉清單，不讓外層（篩選面板）一起關掉
        if (open) { e.preventDefault(); e.stopPropagation(); close(); }
        break;
    }
  });
  select.addEventListener('change', sync);

  list.setAttribute('aria-label', text.listLabel ?? '');
  sync();
  return {
    el, input, sync, close,
    setText(t) { txt = t; list.setAttribute('aria-label', t.listLabel ?? ''); if (open) render(input.value); },
  };
}
