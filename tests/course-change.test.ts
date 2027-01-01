import { describe, it, expect } from 'vitest';
import {
  CLASH_FROM, LANGS, TEXTS, changeItems, decodeEntities, extraLines, halfWidth, newChange, normalizeTime, parseCourses, requiredBy, searchCourses, SIGNERS, addedItems, capCrosses, stopRows, codePart, fullCode, newAdded, sheetNotes, splitSheets, timeText,
  problemLabel, toggleField, toggleMajor, validate, validateAdded, type Change, type Course, type Field,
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

/** 停開已填完的狀態（測試課程有幾位教師都適用） */
const STOP: Partial<Change> = { stopReason: 'x', stopNotice: 'none', stopStaff: [], stopLevel: 'under', stopNeed: 'must' };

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
    const ch = edit(c, ['room', 'teachers', 'cap', 'reserve', 'limit', 'note', 'credits', 'nameZh', 'nameEn', 'geCategory', 'specialty', 'programs', 'required']);
    expect(texts(c, ch)).toHaveLength(13);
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
    expect(texts(c, edit(c, ['lang'], { lang: LANGS[0] }))).toHaveLength(1);
    const en = course({ 授課語言: '英' });
    expect(texts(en, edit(en, ['lang'], { lang: LANGS[2] }))).toEqual([]);
    expect(texts(en, edit(en, ['lang'], { lang: LANGS[1] }))).toEqual([]);
  });
  it('沒有科系必修：選課程屬性、學生通知；衝堂依送件日期', () => {
    const o = course({ 必選修說明: '分環所115M 選修' });
    const ch = edit(o, ['time']);
    expect(texts(o, ch)).toEqual(['上課時間和原始資料相同。', '請選擇課程屬性。', '請選擇通知修課學生的情形。']);
    ch.slots[0].time = 'R5R6'; ch.kind = 'under'; ch.notice = 'sent';
    expect(texts(o, ch)).toEqual([]);
    expect(texts(o, ch, CLASH_FROM)).toEqual(['請選擇衝堂與協調情形。']);
    ch.clash = 'settled';
    expect(texts(o, ch, CLASH_FROM)).toEqual(['請說明衝堂的協調情形。']);
    ch.clashNote = '改至備用時段';
    expect(texts(o, ch, CLASH_FROM)).toEqual([]);
    expect(extraLines(o, ch, BEFORE).map(x => x.label)).toEqual(['必選修說明', '第一二專長對應', '課程屬性', '學生通知']);
    expect(extraLines(o, ch, BEFORE).map(x => !!x.auto)).toEqual([true, true, false, false]);
    expect(extraLines(o, ch, CLASH_FROM).at(-1)).toEqual({ label: '衝堂與協調', text: '有學生衝堂，已協調完成：改至備用時段' });
    expect(splitSheets([{ course: o, change: ch }]).map(s => s.kind)).toEqual(['change']);
    expect(SIGNERS.change).toEqual(['單位主管簽章']);
  });
  it('有大學部班級必修（B），研究所與專班必修不算：專長、適用學期、三項衝堂檢核、原因、檢附資料都要填，並加院長簽章', () => {
    expect(requiredBy(course({ 必選修說明: '資工系115BA 必修\t化學系115B B必修\t物理系115B 選修\t化學系115M 必修\t化學系115MB 必修\t分環所115D 必修\tEMBA專班115P 必修' }))).toEqual(['資工系115BA', '化學系115B']);
    const ch = edit(c, ['time']);
    ch.slots[0].time = 'R5R6'; ch.notice = 'sent'; ch.applyYear = '15';
    expect(texts(c, ch)).toHaveLength(5);
    Object.assign(ch, { majors: ['first'], applyYear: '115', checks: ['school', 'college', 'dept'], reason: '教師行程', attach: ['dept', 'college'] });
    expect(texts(c, ch)).toEqual([]);
    const text = extraLines(c, ch, BEFORE).map(x => `${x.label}：${x.text}`).join('\n');
    expect(text).toContain('專長必修：☐非專長必修　☑第一專長必修　☐第二專長必修');
    expect(text).toContain('開課學期：原 ☐上學期　☑下學期　異動為 ☐上學期　☐下學期');
    expect(text).toContain('適用學期：115 學年度 ☐上學期　☑下學期 起開始適用');
    const sheets = splitSheets([{ course: c, change: ch }]);
    expect(sheets.map(s => s.kind)).toEqual(['time']);
    expect(SIGNERS.time).toEqual(['單位主管簽章', '院長簽章']);
    expect(sheetNotes(sheets[0]).map(n => n.text)).toEqual([TEXTS.flow, TEXTS.flowDate, ...TEXTS.time]);
  });
  it('只改開課學期、時間不變也可以', () => {
    const ch = edit(c, ['time'], { moveTo: '10' });
    expect(texts(c, ch)).not.toContain('上課時間和原始資料相同。');
    expect(changeItems(c, ch).at(-1)).toEqual({ label: '開課學期', before: ['下學期'], after: ['上學期'] });
  });
  it('非專長必修和第一、第二專長必修不能並存', () => {
    const ch = newChange(c);
    toggleMajor(ch, 'first', true); toggleMajor(ch, 'second', true);
    expect(ch.majors).toEqual(['first', 'second']);
    toggleMajor(ch, 'none', true); expect(ch.majors).toEqual(['none']);
    toggleMajor(ch, 'first', true); expect(ch.majors).toEqual(['first']);
    toggleMajor(ch, 'first', false); expect(ch.majors).toEqual([]);
  });
  it('停開：要有理由、不能和其他項目一起、已停開的課擋下；三關簽章', () => {
    const ch = edit(c, ['stop', 'cap'], { cap: '40' });
    expect(texts(c, ch)).toHaveLength(6);
    toggleField(c, ch, 'cap', false); ch.stopStaff = c.teachers.map((_, i) => (i ? 'part' : 'full')); ch.stopLevel = 'under'; ch.stopNeed = 'must'; ch.stopReason = '教師休假'; ch.stopNotice = 'told';
    for (const n of ['', '0', 'x']) { ch.stopCount = n; expect(texts(c, ch)).toEqual(['請填寫目前修課人數（1 以上的整數）。']); }
    ch.stopCount = '45';
    expect(texts(c, ch)).toEqual([]);
    expect(changeItems(c, ch)).toEqual([]);
    expect(extraLines(c, ch, BEFORE)).toEqual([]);
    expect(stopRows(c, ch).map(x => x.label)).toEqual(['科號', '課名', '教師', '課程屬性', '必選修說明', '停開理由', '確認事項']);
    expect(stopRows(c, ch).slice(2).map(x => x.text)).toEqual([`${c.teachers[0].zh}（專任）${c.teachers.slice(1).map(t => `、${t.zh}（兼任）`).join('')}`, '☑大學部　　☑必修', '資工系115BA 必修、電資院學士班115B 必修', '教師休假', '☑目前修課學生 45 人，已通知']);
    ch.stopNotice = 'none'; expect(texts(c, ch)).toEqual([]);
    expect(stopRows(c, ch).at(-1)!.text).toBe('☑目前尚無學生選課，無須通知');
    ch.stopStaff[0] = ''; expect(texts(c, ch)).toHaveLength(1); ch.stopStaff[0] = 'full';
    const sheets = splitSheets([{ course: c, change: ch }]);
    expect(sheets.map(s => s.kind)).toEqual(['stop']);
    expect(SIGNERS.stop).toEqual(['任課教師簽章', '單位主管簽章', '院長簽章']);
    expect(sheetNotes(sheets[0]).map(n => n.text)).toEqual(['', `1. ${TEXTS.stopNotify}`, `2. ${TEXTS.stop[0]}`, `3. ${TEXTS.stop[1]}`]);
    const gone = course({ 停開註記: '停開' });
    expect(texts(gone, edit(gone, ['stop'], STOP))).toEqual(['這門課已經停開。']);
  });
  it('課名超過 40／100 bytes 擋下，剛好可以；沒改的那一種不檢查', () => {
    expect(texts(c, edit(c, ['nameZh'], { nameZh: '課'.repeat(20) }))).toEqual([]);
    expect(texts(c, edit(c, ['nameZh'], { nameZh: '課'.repeat(20) + '1' }))[0]).toContain('中文課名超過 40 bytes（目前 41）');
    expect(texts(c, edit(c, ['nameEn'], { nameEn: 'a'.repeat(101) }))[0]).toContain('英文課名超過 100 bytes');
    const long = course({ 課程中文名稱: '課'.repeat(25) });
    expect(texts(long, edit(long, ['nameEn'], { nameEn: 'New' }))).toEqual([]);
  });
  it('新生保留人數：0–999 且不超過人限（一起改人限時看新的人限）', () => {
    expect(texts(c, edit(c, ['reserve'], { reserve: '50' }))).toEqual([]);
    expect(texts(c, edit(c, ['reserve'], { reserve: '51' }))).toHaveLength(1);
    expect(texts(c, edit(c, ['reserve'], { reserve: 'a' }))).toHaveLength(1);
    expect(texts(c, edit(c, ['reserve', 'cap'], { reserve: '60', cap: '80' }))).toEqual([]);
    expect(texts(c, edit(c, ['reserve', 'cap'], { reserve: '60', noCap: true }))).toEqual([]);
  });
  it('擋修、不可加簽只顯示說明：只勾它們不能產生，和其他項目一起時不印', () => {
    expect(texts(c, edit(c, ['prereq', 'noExtra']))[0]).toContain('不用這張申請單辦理');
    const ch = edit(c, ['prereq', 'noExtra', 'cap'], { cap: '40' });
    expect(texts(c, ch)).toEqual([]);
    expect(changeItems(c, splitSheets([{ course: c, change: ch }])[0].list[0].change).map(i => i.label)).toEqual(['人限']);
    expect(texts(c, edit(c, ['prereq', 'stop'], STOP))).toEqual([]);
  });
  it.each([['', '0', false, true], ['', '60', false, true], ['50', '50', true, true], ['50', '0', false, false], ['50', '60', false, false], ['', '', true, false], ['0', '60', false, false]])(
    '人限 %s → %s（無人限 %s）是否跨越有無人限：%s', (from, cap, noCap, crosses) => {
      const o = course({ 人限: from }), ch = edit(o, ['cap'], { cap, noCap });
      expect(capCrosses(o, ch)).toBe(crosses);
      expect(extraLines(o, ch, BEFORE, '第1次選課').some(x => x.text === TEXTS.cap)).toBe(crosses);
      expect(extraLines(o, ch, BEFORE, '')).toEqual([]);
    });
  it('通識對象：要選、和原本不同；申請表印完整說明', () => {
    const ge = course({ 通識對象: '*1' });
    expect(texts(ge, edit(ge, ['geTarget']))).toEqual(['請選擇通識對象。']);
    expect(texts(ge, edit(ge, ['geTarget'], { geTarget: '*1' }))).toHaveLength(1);
    expect(texts(c, edit(c, ['geTarget'], { geTarget: 'none' }))).toHaveLength(1);
    expect(changeItems(ge, edit(ge, ['geTarget'], { geTarget: '*7' }))[0]).toEqual({ label: '通識對象', before: ['*1 全校學生修讀後，均計入通識學分。'], after: ['*7 開課學系本系學生修讀後，計入一般學分；其餘學生計入通識學分。'] });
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
  it('一組時間只列時間；多組時連教室一起列，時間一行、教室一行', () => {
    const one = course({ 教室與上課時間: 'DELTA台達109\tTaTbTc\n' });
    const ch = edit(one, ['time']);
    ch.slots[0].time = 'm3m4';
    expect(changeItems(one, ch)).toEqual([{ label: '上課時間', before: ['TaTbTc（週二 a–c）'], after: ['M3M4（週一 3–4）'] }]);
    const two = course(), ch2 = edit(two, ['room']);
    ch2.slots[1].room = '旺宏館101';
    expect(changeItems(two, ch2)[0].after).toEqual(['R7R8（週四 7–8）', 'C.L.Liu炯朗326', 'T7T8（週二 7–8）', '旺宏館101']);
  });
  it('課名只列有改的語言；原始空白寫（無）', () => {
    const c = course();
    expect(changeItems(c, edit(c, ['nameEn'], { nameEn: 'Programming 2' })).map(i => i.label)).toEqual(['英文課名']);
    expect(changeItems(c, edit(c, ['note'], { note: '新備註' }))[0].before).toEqual(['（無）']);
  });
  it('擋修說明去掉 HTML；清單欄位以頓號連接，全部刪除寫（刪除）', () => {
    const c = course({ 擋修說明: '<div>\n  擋修對象 : 全校 <br>\n  先修科目 : <BR><BR>微積分一<BR><br>上述條件任選一科，則不擋修。</div>', 學分學程對應: '(跨領域)甲/(跨領域)乙' });
    expect(c.prereq).toBe('擋修對象 : 全校\n先修科目 :\n微積分一\n上述條件任選一科，則不擋修。');
    expect(c.programs).toEqual(['(跨領域)甲', '(跨領域)乙']);
    const ch = edit(c, ['programs', 'specialty', 'geCategory'], { programs: ['(跨領域)甲', ' '], specialty: [], geCategory: '人文學領域' });
    expect(changeItems(c, ch).map(i => [i.label, i.after, i.note])).toEqual([['通識類別', ['人文學領域'], '（此欄限通識中心才能異動）'], ['第一二專長對應', ['（刪除）'], undefined], ['學分學程對應', ['刪除「(跨領域)乙」'], undefined]]);
    ch.programs = ['(跨領域)乙', '(跨領域)丙', '(跨領域)丙'];
    expect(changeItems(c, ch)[2].after).toEqual(['刪除「(跨領域)甲」', '新增「(跨領域)丙」']);
    ch.programs = ['(跨領域)乙', '(跨領域)甲'];
    expect(texts(c, ch)).toEqual(['學分學程對應和原始資料相同。']);
    toggleField(c, ch, 'specialty', false);
    expect(ch.specialty).toEqual(c.specialty);
  });
});

describe('分成幾張申請表', () => {
  const c = course(), free = course({ 科號: '11520AES 470100', 必選修說明: '分環所115M 必修' });
  it('必修時間異動一門一張、停開一起一張、增開一門一張；同一門課的其他異動留在一般那張', () => {
    const added = newAdded('11520');
    const sheets = splitSheets([
      { course: c, change: edit(c, ['stop']) }, { course: c, change: edit(c, ['time', 'room', 'cap']) }, { course: free, change: edit(free, ['time', 'note']) },
      { course: free, change: edit(free, ['stop']) }, { course: c, change: edit(c, ['time']) }, added, newAdded('11520'),
    ]);
    expect(sheets.map(s => [s.kind, s.list.length])).toEqual([['change', 2], ['time', 1], ['time', 1], ['stop', 2], ['add', 1], ['add', 1]]);
    expect(sheets[0].list.map(e => Object.keys(e.change.on))).toEqual([['cap'], ['time', 'note']]);
    expect(Object.keys(sheets[1].list[0].change.on).sort()).toEqual(['room', 'time']);
  });
});

describe('增開課程', () => {
  const make = (set: Partial<Change> = {}, extra: object = {}) => { const e = newAdded('11520'); Object.assign(e.change, { nameZh: '新課', nameEn: 'New Course', credits: '3', cap: '60', teachers: ['王小明'], lang: '中文授課' }, set); Object.assign(e.added, { nature: 'before', code: { sem: '11520', dept: 'CS', no: '1001', group: '00' } }, extra); return e; };
  const probs = (e: ReturnType<typeof newAdded>) => validateAdded(e.change, e.added).map(p => p.text);
  it('每個問題都指出是哪個欄位，畫面才能標紅框和跳過去', () => {
    const at = (e: ReturnType<typeof newAdded>) => validateAdded(e.change, e.added).map(p => p.at);
    expect(at(newAdded('11520'))).toEqual(['[data-a="nature"]:not([data-m])', '[data-a="dept"]:not([data-m])', '[data-a="no"]:not([data-m])', '[data-k="nameZh"]', '[data-k="nameEn"]', '[data-k="credits"]', '[data-k="cap"]', '[data-k="teachers"]', '[data-k="lang"]']);
    expect(at(make({}, { nature: 'first', later: true, dept: { year: '115', term: '', no: '' } }))).toEqual(['[data-a="term"][data-m="dept"]']);
    expect(at(make({ slots: [{ room: '', time: 'M3', from: null }, { room: '', time: 'x', from: null }] }))).toEqual(['[data-k="slot-time"][data-i="1"]']);
  });
  it('問題清單上只寫欄位名稱', () => {
    const labels = (ps: ReturnType<typeof validate>) => ps.map(problemLabel);
    const blank = newAdded('11520'), first = make({}, { nature: 'first' });
    expect(labels(validateAdded(blank.change, blank.added))).toEqual(['課程性質', '代碼', '科號', '中文課名', '英文課名', '學分數', '人限', '任課教師', '授課語言']);
    expect(labels(validateAdded(first.change, first.added))).toEqual(['系(班)課委會', '院課委會']);
    const c = course();
    const all = [...validate(c, edit(c, ['time', 'cap']), CLASH_FROM), ...validate(c, edit(c, ['stop']), BEFORE), ...validate(c, newChange(c), BEFORE)];
    expect(all.length).toBeGreaterThan(12);
    for (const p of all) expect(problemLabel(p)).not.toBe(p.text);
  });
  it('必填沒填會逐項列出；其他沒填就不列', () => {
    expect(probs(newAdded('11520'))).toEqual(['請選擇課程性質。', '代碼請填 1 到 4 個英文字母，例如 ECON。', '科號請填 4 碼數字，例如 1234。', '請填寫中文課名。', '請填寫英文課名。', '學分數請填數字，例如 3 或 0.5。', '人限請填 0 到 999 的整數，或勾選「無人數限制」。', '請至少填一位任課教師。', '請選擇授課語言。']);
    expect(probs(make({ cap: '', noCap: true }))).toEqual([]);
    const e = make();
    expect(probs(e)).toEqual([]);
    expect(addedItems(e.change, e.added).map(i => i.label)).toEqual(['課程性質', '科號', '中文課名', '英文課名', '學分數', '任課教師', '授課語言', '人限']);
    expect(addedItems(e.change, e.added)[0].after).toEqual(['☑曾開設']);
  });
  it('首次開設要填兩個課委會；院課委會可擬補送', () => {
    expect(probs(make({}, { nature: 'first' }))).toHaveLength(2);
    const dept = { year: '115', term: '10', no: '2' };
    expect(probs(make({}, { nature: 'first', dept }))).toHaveLength(1);
    const later = make({}, { nature: 'first', dept, later: true });
    expect(probs(later)).toEqual([]);
    expect(addedItems(later.change, later.added)[0].note).toBe('經 115 學年度上學期第 2 次系(班)課委會通過，並經 　　 學年度　　學期第 　　 次院課委會通過（☑擬補送）');
    const both = make({}, { nature: 'first', dept, college: { year: '115', term: '20', no: '1' } });
    expect(addedItems(both.change, both.added)[0].note).toContain('並經 115 學年度下學期第 1 次院課委會通過');
    expect(addedItems(both.change, both.added)[0].note).not.toContain('擬補送');
  });
  it('科號分四欄：學年期與組別先帶入，組成 15 碼，代碼不足四碼補空格', () => {
    const at = (dept: string, no = '1234', group = '00') => ({ sem: '11520', dept, no, group });
    expect(newAdded('11520').added.code).toEqual(at('', ''));
    expect(['E', 'CS', 'AES', 'ECON'].map(d => fullCode(at(d)))).toEqual(['11520E   123400', '11520CS  123400', '11520AES 123400', '11520ECON123400']);
    for (const bad of [at(''), at('ECONS'), at('C1'), at('CS', '123'), at('CS', '12A4'), at('CS', '1234', '0'), at('CS', '1234', '')]) {
      expect(fullCode(bad)).toBe('');
      expect(probs(make({}, { code: bad }))).toHaveLength(1);
    }
    expect(codePart(' ｅcon ')).toBe('ECON');
    const e = make({}, { code: at('ECON') });
    expect(addedItems(e.change, e.added).find(i => i.label === '科號')?.after).toEqual(['11520ECON123400']);
  });
  it('有填的欄位照樣檢查格式', () => {
    expect(probs(make({ cap: 'x', reserve: '-1', credits: 'a', nameEn: 'a'.repeat(101), slots: [{ room: '', time: 'X9', from: null }] }))).toHaveLength(5);
    expect(probs(make({ slots: [{ room: '', time: 'M1M2', from: null }, { room: '', time: 'M2', from: null }] }))).toEqual(['同一節次重複填寫。']);
    const e = make({ slots: [{ room: '旺宏館101', time: 't3t4', from: null }, { room: '', time: '', from: null }], cap: '0', geTarget: 'none' });
    expect(probs(e)).toEqual([]);
    const base = addedItems(make().change, make().added).map(i => i.label);
    const labels = (set: Partial<Change>) => { const x = make(set); return addedItems(x.change, x.added).map(i => i.label).filter(l => !base.includes(l)); };
    expect(labels({ geTarget: '*1' })).toEqual(['通識對象']); // 類別由通識中心判定，可以不填
    expect(labels({ geTarget: '*1', geCategory: '人文學領域' })).toEqual(['通識對象', '通識類別']);
    expect(labels({ geTarget: 'none', geCategory: '人文學領域' })).toEqual([]);
    expect(addedItems(e.change, e.added).filter(i => ['上課時間與教室', '人限'].includes(i.label)).map(i => [i.label, ...i.after])).toEqual([['上課時間與教室', 'T3T4（週二 3–4）', '旺宏館101'], ['人限', '0 人']]);
  });
});
