import { describe, it, expect } from 'vitest';
import {
  CLASH_FROM, changeItems, decodeEntities, halfWidth, newChange, normalizeTime, parseCourses, searchCourses, timeConfirmation, timeText,
  toggleField, validate, type Change, type Course, type Field,
} from '../src/course-change.ts';

const row = (over: Record<string, string> = {}) => ({
  科號: '11520CS  241001', 課程中文名稱: '計算機程式設計二', 課程英文名稱: 'Programming II', 學分數: '3', 人限: '50', 新生保留人數: '0',
  授課語言: '中', 備註: ' ', 停開註記: '', 教室與上課時間: 'C.L.Liu炯朗326\tR7R8\nDELTA台達105\tT7T8\n',
  授課教師: '邱&#28702;德\tCHIU, CHING-TE\n聘任中\t\n', 課程限制說明: '限大學部', 第一二專長對應: '資訊工程(第二專長)\t數據科學(第一專長)',
  必選修說明: '資工系115BA 必修\t電資院學士班115B  必修\t', ...over,
});
const course = (over: Record<string, string> = {}): Course => parseCourses([row(over)])[0];
const BEFORE = '2027-01-31';
const edit = (c: Course, fields: Field[], set: Partial<Change> = {}) => {
  const ch = newChange(c);
  for (const f of fields) toggleField(c, ch, f, true);
  return Object.assign(ch, set);
};
const texts = (c: Course, ch: Change, day = BEFORE) => validate(c, ch, day).map(p => p.text);

describe('解析公開課程 JSON', () => {
  it('拆解教室時間、教師與必選修，罕用字轉回中文，科號保留補位空白', () => {
    const c = course();
    expect(c.code).toBe('11520CS  241001');
    expect(c.slots).toEqual([{ room: 'C.L.Liu炯朗326', time: 'R7R8' }, { room: 'DELTA台達105', time: 'T7T8' }]);
    expect(c.teachers).toEqual([{ zh: '邱瀞德', en: 'CHIU, CHING-TE' }, { zh: '聘任中', en: '' }]);
    expect(c.required).toEqual(['資工系115BA 必修', '電資院學士班115B 必修']);
    expect(c.note).toBe('');
  });
  it('沒有教室時間的課', () => expect(course({ 教室與上課時間: '' }).slots).toEqual([]));
  it('格式不是陣列時報錯', () => expect(() => parseCourses({})).toThrow());
  it('decodeEntities', () => expect(decodeEntities('A&amp;B &#x4E2D; &unknown;')).toBe('A&B 中 &unknown;'));
});

describe('搜尋課程', () => {
  const list = [course(), course({ 科號: '11520MATH101000', 課程中文名稱: '微積分', 授課教師: '王小明\tWANG\n' })];
  it.each([['CS 2410', 1], ['cs241001', 1], ['11520CS  241001', 1], ['微積分 王小明', 1], ['台達105', 2], ['沒有這門', 0], [' ', 0]])('%s → %i 門', (q, n) => {
    expect(searchCourses(list, q)).toHaveLength(n);
  });
});

describe('時間代碼與字數', () => {
  it('統一大小寫、擋掉不對的格式', () => {
    expect(normalizeTime('m3M4 mN')).toBe('M3M4Mn');
    expect(normalizeTime('TaTbTc')).toBe('TaTbTc');
    for (const bad of ['', 'M', 'X1', 'M0', '週一3']) expect(normalizeTime(bad)).toBe('');
    expect(timeText('M3M4')).toBe('週一 3–4');
  });
  it('中文算 2 個半形字元', () => expect(halfWidth('AI概論')).toBe(6));
});

describe('檢查', () => {
  const c = course();
  it('至少一個異動項目', () => expect(texts(c, newChange(c))).toEqual(['請至少勾選一個異動項目。']));
  it('勾選了但和原始資料相同', () => {
    const ch = edit(c, ['room', 'teacher', 'cap', 'limit', 'note', 'credits', 'name']);
    expect(texts(c, ch)).toHaveLength(7);
    expect(texts(c, ch).every(t => t.includes('相同'))).toBe(true);
  });
  it.each([['', false], ['-1', false], ['1.5', false], ['1000', false], ['0', true], ['40', true]])('人限 %s', (cap, ok) => {
    expect(texts(c, edit(c, ['cap'], { cap })).length === 0).toBe(ok);
  });
  it('改成無人數限制；原本就沒有限制時擋下', () => {
    expect(texts(c, edit(c, ['cap'], { noCap: true }))).toEqual([]);
    const free = course({ 人限: '' });
    expect(texts(free, edit(free, ['cap'], { noCap: true }))).toHaveLength(1);
  });
  it('授課語言：中文課不能改中文授課；標「英」的課可以選英語授課', () => {
    expect(texts(c, edit(c, ['lang']))).toHaveLength(1);
    expect(texts(c, edit(c, ['lang'], { lang: '中文授課' }))).toHaveLength(1);
    const en = course({ 授課語言: '英' });
    expect(texts(en, edit(en, ['lang'], { lang: '條件式英語授課' }))).toEqual([]);
    expect(texts(en, edit(en, ['lang'], { lang: '英語授課' }))).toEqual([]);
  });
  it('時間異動：要有新時間、核對課程屬性、學生通知；衝堂依送件日期', () => {
    const ch = edit(c, ['time']);
    expect(texts(c, ch)).toEqual(['上課時間和原始資料相同。', '請核對課程屬性並勾選確認。', '請選擇通知修課學生的情形。']);
    ch.slots[0].time = 'R5R6'; ch.attr = true; ch.notice = 'sent';
    expect(texts(c, ch)).toEqual([]);
    expect(texts(c, ch, CLASH_FROM)).toEqual(['請選擇衝堂與協調情形。']);
    ch.clash = 'settled';
    expect(texts(c, ch, CLASH_FROM)).toEqual(['請說明衝堂的協調情形。']);
    ch.clashNote = '改至備用時段';
    expect(texts(c, ch, CLASH_FROM)).toEqual([]);
    expect(timeConfirmation(c, ch, BEFORE).map(x => x.label)).not.toContain('衝堂與協調');
    expect(timeConfirmation(c, ch, CLASH_FROM).at(-1)).toEqual({ label: '衝堂與協調', text: '有學生衝堂，已協調完成：改至備用時段' });
  });
  it('沒有教室時間的課只勾教室時，提醒要一併勾時間', () => {
    const none = course({ 教室與上課時間: '' });
    expect(texts(none, edit(none, ['room']))[0]).toContain('一併勾選');
  });
  it('取消勾選時恢復原始資料，教室的修改不受時間影響', () => {
    const ch = edit(c, ['room', 'time']);
    ch.slots[0] = { room: '旺宏館101', time: 'F1F2', from: 0 };
    ch.slots.push({ room: 'X', time: 'F3', from: null });
    toggleField(c, ch, 'time', false);
    expect(ch.slots).toEqual([{ room: '旺宏館101', time: 'R7R8', from: 0 }, { room: 'DELTA台達105', time: 'T7T8', from: 1 }]);
  });
});

describe('申請單對照內容', () => {
  it('只列有勾選的項目', () => {
    const c = course();
    expect(changeItems(c, edit(c, ['cap', 'limit'], { cap: '040', limit: '' }))).toEqual([
      { label: '人限', before: ['50 人'], after: ['40 人'] },
      { label: '限制條件', before: ['限大學部'], after: ['（刪除）'] },
    ]);
  });
  it('一組時間只列時間；多組時連教室一起列，才看得出對應', () => {
    const one = course({ 教室與上課時間: 'DELTA台達109\tTaTbTc\n' });
    const ch = edit(one, ['time']);
    ch.slots[0].time = 'm3m4';
    expect(changeItems(one, ch)).toEqual([{ label: '上課時間', before: ['TaTbTc（週二 a–c）'], after: ['M3M4（週一 3–4）'] }]);
    const two = course(), ch2 = edit(two, ['room']);
    ch2.slots[1].room = '旺宏館101';
    expect(changeItems(two, ch2)[0].after).toEqual(['R7R8（週四 7–8）　C.L.Liu炯朗326', 'T7T8（週二 7–8）　旺宏館101']);
  });
  it('課名只列有改的語言；原始空白寫（無）', () => {
    const c = course();
    expect(changeItems(c, edit(c, ['name'], { nameEn: 'Programming 2' })).map(i => i.label)).toEqual(['英文課名']);
    expect(changeItems(c, edit(c, ['note'], { note: '新備註' }))[0].before).toEqual(['（無）']);
  });
});
