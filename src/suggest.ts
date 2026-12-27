// 輸入建議：文字框打字時，在下方列出符合的既有值，可以選，也可以照樣自己打。
// 取代瀏覽器內建的 <datalist>，外觀與鍵盤操作和下拉選單（combobox.ts）一致，樣式共用 COMBO_CSS。
//
// 用事件委派，整個 root 只有一份清單：欄位加上 data-suggest="<清單名稱>" 就有建議，重畫欄位也不必重新綁定。
// 選取時改 input.value 並發出 input 事件。鍵盤：↓↑ 移動、Enter 選取、Esc 關閉。

const MAX = 50;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 符合的建議：開頭相同的排前面；和輸入完全相同的不必再建議 */
export function suggestions(values: readonly string[], query: string): string[] {
  const q = norm(query);
  if (!q) return values.slice(0, MAX);
  const hit = values.filter(v => norm(v).includes(q) && v !== query.trim());
  return [...hit.filter(v => norm(v).startsWith(q)), ...hit.filter(v => !norm(v).startsWith(q))].slice(0, MAX);
}

export function attachSuggest(root: HTMLElement, lists: () => Record<string, readonly string[]>): void {
  const doc = root.ownerDocument, list = doc.createElement('ul');
  list.id = `${root.id || 'root'}-suggest`;
  list.className = 'combo-list suggest';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', '建議');
  let input: HTMLInputElement | null = null, active = -1, shown: string[] = [];

  function setActive(i: number) {
    active = i;
    [...list.children].forEach((li, j) => li.classList.toggle('active', j === i));
    const cur = list.children[i] as HTMLElement | undefined;
    if (!cur) { input?.removeAttribute('aria-activedescendant'); return; }
    input?.setAttribute('aria-activedescendant', cur.id);
    if (cur.offsetTop < list.scrollTop) list.scrollTop = cur.offsetTop;
    else if (cur.offsetTop + cur.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = cur.offsetTop + cur.offsetHeight - list.clientHeight;
  }
  function close() {
    list.remove();
    input?.setAttribute('aria-expanded', 'false');
    input?.removeAttribute('aria-activedescendant');
    input = null; active = -1; shown = [];
  }
  function open(el: HTMLInputElement) {
    if (input !== el) close();
    shown = suggestions(lists()[el.dataset.suggest!] ?? [], el.value);
    if (!shown.length) { if (input) close(); return; }
    input = el;
    el.setAttribute('role', 'combobox');
    el.setAttribute('aria-autocomplete', 'list');
    el.setAttribute('aria-controls', list.id);
    el.setAttribute('aria-expanded', 'true');
    list.replaceChildren(...shown.map((v, i) => {
      const li = doc.createElement('li');
      li.id = `${list.id}-${i}`;
      li.className = 'combo-option';
      li.setAttribute('role', 'option');
      li.textContent = v;
      return li;
    }));
    // 放在輸入框後面，以輸入框所在的欄位定位
    el.after(list);
    Object.assign(list.style, { top: `${el.offsetTop + el.offsetHeight + 4}px`, left: `${el.offsetLeft}px`, right: 'auto', width: `${el.offsetWidth}px` });
    list.scrollTop = 0;
    setActive(-1);
  }
  function choose(v: string) {
    const el = input!;
    close();
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const target = (e: Event) => { const t = e.target as HTMLInputElement; return t.dataset?.suggest && !t.disabled ? t : null; };

  root.addEventListener('click', e => { const t = target(e); if (t) open(t); });
  root.addEventListener('input', e => { const t = target(e); if (t && doc.activeElement === t && (e as InputEvent).inputType !== undefined) open(t); });
  root.addEventListener('focusout', e => { if (input && e.target === input) close(); });
  // mousedown 而非 click：避免輸入框先失焦把清單關掉；li 可能在 <label> 裡，所以也要擋掉 click
  list.addEventListener('mousedown', e => { e.preventDefault(); const li = (e.target as HTMLElement).closest('li'); if (li) choose(shown[[...list.children].indexOf(li)]); });
  list.addEventListener('click', e => e.preventDefault());
  root.addEventListener('keydown', e => {
    const t = target(e);
    if (!t) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!input) return open(t);
      const n = shown.length, d = e.key === 'ArrowDown' ? 1 : -1;
      setActive(active < 0 ? (d > 0 ? 0 : n - 1) : (active + d + n) % n);
    } else if (e.key === 'Enter' && input && active >= 0) { e.preventDefault(); choose(shown[active]); }
    else if (e.key === 'Escape' && input) { e.preventDefault(); e.stopPropagation(); close(); }
  });
}
