// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { combobox } from '../src/combobox.ts';

function setup() {
  document.body.replaceChildren();
  const label = document.createElement('label');
  label.htmlFor = 'dept';
  const select = document.createElement('select');
  select.id = 'dept';
  select.name = 'dept';
  for (const [v, t] of [['', '全部系所'], ['CS', 'CS 資訊工程學系'], ['EE', 'EE 電機工程學系'], ['MATH', 'MATH 數學系']]) {
    const o = document.createElement('option');
    o.value = v; o.textContent = t;
    select.append(o);
  }
  const box = document.createElement('div');
  box.append(label, select);
  document.body.append(box);
  const c = combobox(select, { noMatch: '沒有符合的選項', listLabel: '系所' });
  const changes: string[] = [];
  select.addEventListener('change', () => changes.push(select.value));
  const items = () => [...c.el.querySelectorAll('[role="option"]')].map(e => e.textContent);
  const key = (k: string) => c.input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const type = (v: string) => { c.input.value = v; c.input.dispatchEvent(new Event('input')); };
  return { c, select, label, changes, items, key, type, list: c.el.querySelector('[role="listbox"]') as HTMLElement };
}

describe('可搜尋下拉選單', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => { t = setup(); });

  it('取代原本的 select，label 指向輸入框，顯示目前選項', () => {
    expect(t.c.input.id).toBe('dept');
    expect(t.label.htmlFor).toBe('dept');
    expect(t.select.hidden).toBe(true);
    expect(t.select.name).toBe('dept'); // 原生 select 仍在，表單與程式照舊讀寫
    expect(t.c.input.value).toBe('全部系所');
    expect(t.c.input.getAttribute('role')).toBe('combobox');
    expect(t.list.hidden).toBe(true);
  });

  it('點開列出全部選項，打字即時篩選（課號、名稱都可，不分大小寫）', () => {
    t.c.input.dispatchEvent(new Event('focus'));
    expect(t.list.hidden).toBe(false);
    expect(t.c.input.getAttribute('aria-expanded')).toBe('true');
    expect(t.items()).toHaveLength(4);
    t.type('電機');
    expect(t.items()).toEqual(['EE 電機工程學系']);
    t.type('math');
    expect(t.items()).toEqual(['MATH 數學系']);
    t.type('不存在');
    expect(t.items()).toEqual([]);
    expect(t.list.textContent).toBe('沒有符合的選項');
  });

  it('鍵盤：↓ 移動、Enter 選取並發出 change；Enter 不送出表單', () => {
    t.c.input.dispatchEvent(new Event('focus'));
    t.type('系');
    expect(t.items()).toEqual(['全部系所', 'CS 資訊工程學系', 'EE 電機工程學系', 'MATH 數學系']);
    t.key('ArrowDown');
    expect(t.c.input.getAttribute('aria-activedescendant')).toBe(t.c.el.querySelectorAll('[role="option"]')[1].id);
    const notCancelled = t.key('Enter');
    expect(notCancelled).toBe(false);
    expect(t.select.value).toBe('CS');
    expect(t.changes).toEqual(['CS']);
    expect(t.list.hidden).toBe(true);
    expect(t.c.input.value).toBe('CS 資訊工程學系');
  });

  it('Esc 關閉清單並還原文字，不往外層傳', () => {
    let outer = 0;
    document.body.addEventListener('keydown', () => outer++);
    t.c.input.dispatchEvent(new Event('focus'));
    t.type('數學');
    t.key('Escape');
    expect(t.list.hidden).toBe(true);
    expect(t.c.input.value).toBe('全部系所');
    expect(t.select.value).toBe('');
    expect(outer).toBe(0);
    t.key('Escape'); // 清單關著時的 Esc 照常往外傳（讓篩選面板可以關閉）
    expect(outer).toBe(1);
  });

  it('滑鼠點選項就選取', () => {
    t.c.input.dispatchEvent(new Event('focus'));
    const opt = [...t.c.el.querySelectorAll('[role="option"]')].find(e => e.textContent === 'MATH 數學系')!;
    opt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(t.select.value).toBe('MATH');
    expect(t.changes).toEqual(['MATH']);
  });

  it('程式改了 select 之後 sync() 讓顯示跟上', () => {
    t.select.value = 'EE';
    t.c.sync();
    expect(t.c.input.value).toBe('EE 電機工程學系');
  });
});
