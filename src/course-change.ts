// 課程異動申請單：解析學校公開課程 JSON、檢查填寫內容、產生「原始資料／擬異動內容」對照。
// 只有純函式，畫面在 src/admin-change.ts。
import { DAYS, deptOf, timeGroups } from './catalog.ts';
import { MESSAGES } from './i18n.ts';

declare const __COURSE_DATA_URL__: string | undefined;
/** 學校公開課程 JSON 的轉送服務（學校網站不允許其他網頁直接讀取），見 scripts/site-config.mjs */
export const COURSE_DATA_URL = typeof __COURSE_DATA_URL__ === 'string' ? __COURSE_DATA_URL__ : '';

/** 送件日期從這一天（含）起，時間異動要填衝堂與協調情形（課務組 2026-12-27 需求：116 年 2 月 1 日） */
export const CLASH_FROM = '2027-02-01';

/** 時間異動的確認事項文字；課務組要改用正式文字時改這裡 */
export const CONFIRM = {
  attr: '已核對必選修說明與第一二專長對應',
  notice: { sent: '已通知修課學生', none: '目前沒有修課學生，無需通知' },
  clash: { none: '已確認修課學生沒有衝堂', settled: '有學生衝堂，已協調完成' },
} as const;

export const LANGS = ['中文授課', '英語授課', '條件式英語授課'] as const;

/** 可以異動的項目（畫面上的順序，也是申請單上的順序） */
export const FIELDS = {
  room: '教室', time: '上課時間', teacher: '任課教師', cap: '人限', limit: '限制條件',
  note: '備註文字', lang: '授課語言', credits: '學分數', name: '課程名稱',
} as const;
export type Field = keyof typeof FIELDS;

/** 公開資料各欄的長度上限（半形字元，中文字算 2） */
export const MAX_LENGTH = { limit: 250, note: 100, nameZh: 40, nameEn: 100 } as const;

export type Slot = { room: string; time: string };
export type Course = {
  code: string; nameZh: string; nameEn: string; credits: string; cap: string; lang: string;
  note: string; limit: string; stopped: boolean;
  slots: Slot[]; teachers: { zh: string; en: string }[]; required: string[]; specialty: string[];
};

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** 公開資料把罕用字寫成 &#28702; 這類編碼，轉回文字 */
export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[String(name).toLowerCase()] ?? all;
    const n = dec ? Number(dec) : parseInt(hex, 16);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });
}

export function parseCourses(raw: unknown): Course[] {
  if (!Array.isArray(raw)) throw new Error('課程資料的格式和預期不同');
  return raw.filter(r => typeof r?.['科號'] === 'string' && typeof r['課程中文名稱'] === 'string').map(r => {
    const get = (k: string) => decodeEntities(String(r[k] ?? ''));
    const text = (k: string) => get(k).trim();
    const tabs = (k: string) => get(k).split('\t').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
    const lines = (k: string) => get(k).split('\n').filter(l => l.trim()).map(l => l.split('\t').map(s => s.trim()));
    return {
      code: String(r['科號']), nameZh: text('課程中文名稱'), nameEn: text('課程英文名稱'), credits: text('學分數'),
      cap: text('人限'), lang: text('授課語言'), note: text('備註'), limit: text('課程限制說明'), stopped: text('停開註記') !== '',
      slots: lines('教室與上課時間').map(([room, time = '']) => ({ room: room.replace(/\s+/g, ' '), time })),
      teachers: lines('授課教師').map(([zh, en = '']) => ({ zh, en })),
      required: tabs('必選修說明'), specialty: tabs('第一二專長對應'),
    };
  });
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
/** 以空白分隔的每個詞都要出現在科號、課名、教師或教室時間裡；整串當科號比對也可以（科號中間有空白） */
export function searchCourses(courses: Course[], query: string): Course[] {
  const words = query.split(/\s+/).map(norm).filter(Boolean);
  if (!words.length) return [];
  const whole = norm(query);
  return courses.filter(c => {
    if (norm(c.code).includes(whole)) return true;
    const hay = norm([c.code, c.nameZh, c.nameEn, ...c.teachers.flatMap(t => [t.zh, t.en]), ...c.slots.flatMap(s => [s.room, s.time])].join('\n'));
    return words.every(w => hay.includes(w));
  });
}

export const halfWidth = (s: string) => [...s].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 1 : 2), 0);

/** 節次代碼統一成「星期大寫、節次小寫」，例如 m1mN → M1Mn；格式不對回傳空字串 */
export function normalizeTime(raw: string): string {
  const s = raw.replace(/[\s,、]+/g, '');
  if (!s || !new RegExp(`^([${DAYS.join('')}][1-9nabcd])+$`, 'i').test(s)) return '';
  return s.match(/../g)!.map(p => p[0].toUpperCase() + p[1].toLowerCase()).join('');
}
/** M1M2 → 週一 1–2 */
export const timeText = (time: string) => timeGroups(time).map(g => MESSAGES.zh.timeText(MESSAGES.zh.dayNames[g.day], g.periods)).join('、');
const timeFull = (time: string) => { const t = timeText(time); return t ? `${time}（${t}）` : time; };

// ---------------- 一門課的異動內容 ----------------

/** from：原本的第幾組；新增的為 null */
export type ChangeSlot = Slot & { from: number | null };
export type Change = {
  on: Partial<Record<Field, boolean>>;
  slots: ChangeSlot[]; teachers: string[];
  cap: string; noCap: boolean; limit: string; note: string; lang: string; credits: string; nameZh: string; nameEn: string;
  attr: boolean; notice: '' | keyof typeof CONFIRM.notice; clash: '' | keyof typeof CONFIRM.clash; clashNote: string;
};

const originalSlots = (c: Course): ChangeSlot[] => c.slots.map((s, from) => ({ ...s, from }));

export function newChange(c: Course): Change {
  return {
    on: {}, slots: originalSlots(c), teachers: c.teachers.map(t => t.zh),
    cap: c.cap, noCap: false, limit: c.limit, note: c.note, lang: '', credits: c.credits, nameZh: c.nameZh, nameEn: c.nameEn,
    attr: false, notice: '', clash: '', clashNote: '',
  };
}

/** 勾選或取消一個異動項目；取消時該項目恢復原始資料 */
export function toggleField(c: Course, ch: Change, field: Field, on: boolean): void {
  ch.on[field] = on;
  if (field === 'time' && on && !ch.slots.length) ch.slots.push({ room: '', time: '', from: null });
  if (on) return;
  const fresh = newChange(c);
  switch (field) {
    case 'room': for (const s of ch.slots) if (s.from !== null) s.room = c.slots[s.from].room; break;
    case 'time': {
      const rooms = new Map(ch.slots.map(s => [s.from, s.room]));
      ch.slots = fresh.slots.map(s => ({ ...s, room: rooms.get(s.from) ?? s.room }));
      Object.assign(ch, { attr: false, notice: '', clash: '', clashNote: '' });
      break;
    }
    case 'teacher': ch.teachers = fresh.teachers; break;
    case 'cap': ch.cap = fresh.cap; ch.noCap = false; break;
    case 'name': ch.nameZh = fresh.nameZh; ch.nameEn = fresh.nameEn; break;
    default: ch[field] = fresh[field];
  }
}

const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => same(x, b[i]));
const namesOf = (ch: Change) => ch.teachers.map(t => t.trim()).filter(Boolean);

/** 時間異動是否要填衝堂與協調情形；day 是送件日期 YYYY-MM-DD */
export const needsClash = (day: string) => day >= CLASH_FROM;

export type Problem = { field?: Field; text: string };

export function validate(c: Course, ch: Change, day: string): Problem[] {
  const out: Problem[] = [];
  const bad = (field: Field, text: string) => out.push({ field, text });
  if (!Object.values(ch.on).some(Boolean)) return [{ text: '請至少勾選一個異動項目。' }];

  if (ch.on.room) {
    if (!c.slots.length && !ch.on.time) bad('room', '這門課目前沒有教室與上課時間，請一併勾選「上課時間」。');
    else if (ch.slots.some(s => !s.room.trim())) bad('room', '請填寫教室；還沒決定時填「未定」。');
    else if (c.slots.length && ch.slots.every(s => s.from !== null && same(s.room, c.slots[s.from].room))) bad('room', '教室和原始資料相同。');
  } else if (ch.on.time && ch.slots.some(s => !s.room.trim())) bad('time', '新增的時間要填教室；還沒決定時填「未定」。');

  if (ch.on.time) {
    const times = ch.slots.map(s => normalizeTime(s.time));
    const repeated = (t: string) => { const p = t.match(/../g) ?? []; return new Set(p).size !== p.length; };
    if (ch.slots.some(s => !s.time.trim())) bad('time', '請填寫新的上課時間。');
    else if (times.some(t => !t)) bad('time', '上課時間格式不對，請用星期加節次的代碼，例如 M3M4 或 TaTbTc。');
    else if (times.some(repeated)) bad('time', '同一節次重複填寫。');
    else if (sameList(times, c.slots.map(s => normalizeTime(s.time) || s.time))) bad('time', '上課時間和原始資料相同。');
    if (!ch.attr) bad('time', '請核對課程屬性並勾選確認。');
    if (!ch.notice) bad('time', '請選擇通知修課學生的情形。');
    if (needsClash(day)) {
      if (!ch.clash) bad('time', '請選擇衝堂與協調情形。');
      else if (ch.clash === 'settled' && !ch.clashNote.trim()) bad('time', '請說明衝堂的協調情形。');
    }
  }

  if (ch.on.teacher) {
    if (!namesOf(ch).length) bad('teacher', '請至少填一位教師。');
    else if (sameList(namesOf(ch), c.teachers.map(t => t.zh))) bad('teacher', '教師和原始資料相同。');
  }
  if (ch.on.cap) {
    const cap = ch.cap.trim();
    if (ch.noCap) { if (!c.cap) bad('cap', '這門課原本就沒有人數限制。'); }
    else if (!/^\d{1,3}$/.test(cap)) bad('cap', '人限請填 0 到 999 的整數，或勾選「無人數限制」。');
    else if (c.cap && Number(cap) === Number(c.cap)) bad('cap', '人限和原始資料相同。');
  }
  if (ch.on.limit && same(ch.limit, c.limit)) bad('limit', '限制條件和原始資料相同。');
  if (ch.on.note && same(ch.note, c.note)) bad('note', '備註和原始資料相同。');
  if (ch.on.lang) {
    if (!ch.lang) bad('lang', '請選擇授課語言。');
    // 公開資料的「英」分不出英語授課或條件式英語授課，所以只擋得掉「中」改「中文授課」
    else if (c.lang === '中' && ch.lang === '中文授課') bad('lang', '授課語言和原始資料相同。');
  }
  if (ch.on.credits) {
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(ch.credits.trim())) bad('credits', '學分數請填數字，例如 3 或 0.5。');
    else if (Number(ch.credits) === Number(c.credits)) bad('credits', '學分數和原始資料相同。');
  }
  if (ch.on.name) {
    if (!ch.nameZh.trim() || !ch.nameEn.trim()) bad('name', '中文與英文課名都要填。');
    else if (same(ch.nameZh, c.nameZh) && same(ch.nameEn, c.nameEn)) bad('name', '課程名稱和原始資料相同。');
  }
  return out;
}

export type Item = { label: string; before: string[]; after: string[] };
const orNone = (lines: string[]) => (lines.some(Boolean) ? lines : ['（無）']);

/** 申請單上的對照內容：只有勾選的項目 */
export function changeItems(c: Course, ch: Change): Item[] {
  const items: Item[] = [];
  const add = (label: string, before: string[], after: string[]) => items.push({ label, before: orNone(before), after: orNone(after) });
  const after = ch.slots.map(s => ({ room: s.room.trim(), time: normalizeTime(s.time) || s.time }));
  const single = c.slots.length === 1 && after.length === 1;
  const pair = (s: Slot) => `${timeFull(s.time)}　${s.room}`;
  if (ch.on.room && ch.on.time) add('上課時間與教室', c.slots.map(pair), after.map(pair));
  else if (ch.on.time) add('上課時間', c.slots.map(single ? s => timeFull(s.time) : pair), after.map(single ? s => timeFull(s.time) : pair));
  else if (ch.on.room) add('教室', c.slots.map(single ? s => s.room : pair), after.map(single ? s => s.room : pair));
  if (ch.on.teacher) add('任課教師', [c.teachers.map(t => t.zh).join('、')], [namesOf(ch).join('、')]);
  if (ch.on.cap) {
    const people = (n: string) => (n ? `${Number(n)} 人` : '無人數限制');
    add('人限', [people(c.cap)], [people(ch.noCap ? '' : ch.cap.trim())]);
  }
  if (ch.on.limit) add('限制條件', [c.limit], [ch.limit.trim() || '（刪除）']);
  if (ch.on.note) add('備註', [c.note], [ch.note.trim() || '（刪除）']);
  if (ch.on.lang) add('授課語言', [c.lang], [ch.lang]);
  if (ch.on.credits) add('學分數', [c.credits], [String(Number(ch.credits))]);
  if (ch.on.name) {
    const zh = !same(ch.nameZh, c.nameZh), en = !same(ch.nameEn, c.nameEn);
    if (zh) add('中文課名', [c.nameZh], [ch.nameZh.trim()]);
    if (en) add('英文課名', [c.nameEn], [ch.nameEn.trim()]);
  }
  return items;
}

/** 時間異動在申請單上附的課程屬性與確認事項 */
export function timeConfirmation(c: Course, ch: Change, day: string): { label: string; text: string }[] {
  if (!ch.on.time) return [];
  return [
    { label: '必選修說明', text: c.required.join('、') || '無資料' },
    { label: '第一二專長對應', text: c.specialty.join('、') || '無資料' },
    { label: '課程屬性', text: ch.attr ? CONFIRM.attr : '' },
    { label: '學生通知', text: ch.notice ? CONFIRM.notice[ch.notice] : '' },
    ...(needsClash(day) ? [{ label: '衝堂與協調', text: (ch.clash ? CONFIRM.clash[ch.clash] : '') + (ch.clash === 'settled' ? `：${ch.clashNote.trim()}` : '') }] : []),
  ];
}

/** 清單裡的課屬於哪些系所代碼 */
export const deptsOf = (courses: Course[]) => [...new Set(courses.map(c => deptOf(c.code)))];
