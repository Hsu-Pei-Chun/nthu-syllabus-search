// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { datePicker, dateText, parseDateText } from '../src/date-picker.ts';
import { suggestions } from '../src/suggest.ts';

describe('日期文字', () => {
  it.each([['2027/1/4', '2027-01-04'], ['2027-01-04 9:05', '2027-01-04T09:05'], ['116/1/4', '2027-01-04'], ['2027年1月4日', '2027-01-04'], ['2027-01-04T09:00', '2027-01-04T09:00'],
    ['2027/2/29', ''], ['2028/2/29', '2028-02-29'], ['2027/13/1', ''], ['2027/1/4 24:00', ''], ['明天', ''], ['', '']])('%s → %s', (raw, out) => expect(parseDateText(raw)).toBe(out));
  it('顯示格式', () => { expect(dateText('2027-01-04T09:00')).toBe('2027/01/04 09:00'); expect(dateText('開學前')).toBe('開學前'); });
});

describe('日期選擇器', () => {
  const setup = (value: string, o: Parameters<typeof datePicker>[1]) => {
    document.body.innerHTML = '<label for="d">開始</label><input id="d" type="hidden">';
    const native = document.getElementById('d') as HTMLInputElement;
    native.value = value;
    const events: string[] = [];
    document.body.oninput = e => { if (e.target === native) events.push(native.value); };
    return { native, events, p: datePicker(native, o), pop: () => document.querySelector<HTMLElement>('.date-pop')!, day: (d: string) => document.querySelector<HTMLElement>(`[data-day="${d}"]`)! };
  };
  const type = (p: ReturnType<typeof datePicker>, v: string) => { p.input.value = v; p.input.dispatchEvent(new Event('change', { bubbles: true })); };
  beforeEach(() => { document.body.innerHTML = ''; });

  it('標籤指向看得到的輸入框；點日期補上預設時間並發出事件', () => {
    const { native, events, p, pop, day } = setup('', { time: 'required', defaultTime: '23:59' });
    expect(document.getElementById('d')).toBe(p.input);
    type(p, '2027/1/4');
    p.input.click();
    expect(pop().hidden).toBe(false);
    day('2027-01-06').click();
    expect(native.value).toBe('2027-01-06T23:59');
    expect(p.input.value).toBe('2027/01/06 23:59');
    expect(events).toEqual(['2027-01-04T23:59', '2027-01-06T23:59']);
  });
  it('看不懂的文字還原，清空就是清除；只有日期的不留時間', () => {
    const { native, p } = setup('2027-01-04', { time: 'none' });
    type(p, 'abc'); expect(native.value).toBe('2027-01-04'); expect(p.input.value).toBe('2027/01/04');
    type(p, '2027/1/5 09:00'); expect(native.value).toBe('2027-01-05');
    type(p, ''); expect(native.value).toBe('');
  });
  it('換月、月底日期不會跳過月份；時間可不填', () => {
    const { native, p, pop, day } = setup('2027-01-31T10:00', { time: 'optional' });
    p.input.click();
    pop().querySelector<HTMLElement>('[data-move="1"]')!.click();
    expect(pop().querySelector('b')!.textContent).toBe('2027 年 2 月');
    pop().querySelector<HTMLInputElement>('.date-time input')!.value = '';
    day('2027-02-03').click();
    expect(native.value).toBe('2027-02-03');
    pop().querySelector<HTMLElement>('[data-clear]')!.click();
    expect(native.value).toBe('');
    expect(pop().hidden).toBe(true);
  });
});

it('輸入建議：開頭相同的在前，完全相同的不列', () => {
  expect(suggestions(['台達105', '旺宏館101', '新旺宏', '旺宏'], '旺宏')).toEqual(['旺宏館101', '新旺宏']);
  expect(suggestions(['A', 'B'], '')).toEqual(['A', 'B']);
});
