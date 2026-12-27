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
  /** 必選修說明沒有任何科系必修時二選一 */
  kind: { grad: '研究所課程，且非１專或２專必修', under: '大學部課程，非系必修、非１專或２專必修、非校定必修' },
  /** 以下四項用在必選修說明列有科系必修時 */
  majors: { none: '非專長必修', first: '第一專長必修', second: '第二專長必修' },
  checks: { school: '不與校定必修衝堂', college: '不與院定必修衝堂', dept: '不與本系同年級必修衝堂' },
  attach: { dept: '系課委會通過紀錄', college: '院課委會通過紀錄' },
  terms: { '10': '上學期', '20': '下學期' },
  notice: { sent: '已通知修課學生', none: '目前沒有修課學生，無需通知' },
  clash: { none: '已確認修課學生沒有衝堂', settled: '有學生衝堂，已協調完成' },
} as const;
type KeyOf<K extends keyof typeof CONFIRM> = keyof (typeof CONFIRM)[K];

/** 課務組提供的說明文字（2026-12-27），照原文顯示在畫面或申請單上 */
export const TEXTS = {
  flow: '系課委會通過→院課委會通過→課務組調查全校大學部同學意見→綜教組送全校院學士班會議通過（針對含第一及第二專長必修課程部分）→校課委會通過→教務會議核備',
  flowDate: '依每學期課務組通知之排課日程，於院審查截止日後兩日內提出',
  clashPage: 'https://reurl.cc/grxQ9N',
  time: [
    '請利用「校務資訊管理系統→選課→修課名單暨點名單」之寄信功能，通知所有已選課學生（含已選上及待亂數分發者）本課程時間異動訊息，以利學生及早調整修課規劃。',
    '安排調課時，於非選課期間可透過「校務資訊管理系統→選課→調課時間查詢」功能，查詢對已選上學生影響較小之調課時段。(※ 注意事項：本功能查詢結果係以”前一選課階段完成後已確定選上學生之修課情形”為依據，選課期間之加、退選情形不會即時更新。)',
  ],
  cap: '第１～３次暨新生選課進行期間，原本【無人限】課程不可改為【有人限】，【有人限】科目也不能改為【無人限】，須待關機亂數處理後才能異動。',
  stop: [
    '學士班必修課程(含校定必修)停開：需檢附系課程委員會議的同意停開記錄。由課務組送交教務長核定。',
    '學士班選修及研究所課程停開：課務組逕行受理。',
  ],
  nameZh: '中文課程名稱：限 20 個中文字以內（對應系統上限為 40 bytes）。請注意：標點符號與空格亦計入字數，超過部分將無法儲存或導致顯示異常。',
  nameEn: '英文課程名稱：限 100 bytes。以英文字母為主計算，若含特殊符號、空格或非英文字元亦納入總長度。',
  contact: ['課務組傳真5721960   分機31392~31395、34438、34439', '原則上課務組收件當天即會更新，請於次日上網確認異動結果。'],
} as const;

export const LANGS = ['中文授課', '英語授課（課程從開始到期末皆以英語授課）', '條件式英語授課（加退選結束時，若無外籍生修習，可改為中文授課。）'] as const;
export const NO_EXTRA = '《不接受加簽 No extra selection》';

/** 可以異動的項目（畫面上的順序，也是申請單上的順序）；公開資料的每個欄位都可以異動，科號除外 */
export const FIELDS = {
  room: '教室', time: '上課時間', teachers: '任課教師', cap: '人限', reserve: '新生保留人數', limit: '限制條件',
  note: '備註文字', lang: '授課語言', credits: '學分數', name: '課程名稱', geTarget: '通識對象', geCategory: '通識類別',
  specialty: '第一二專長對應', programs: '學分學程對應', prereq: '擋修說明', noExtra: '不可加簽說明', required: '必選修說明', stop: '停開',
} as const;
export type Field = keyof typeof FIELDS;
/** 多筆的欄位：一筆一列，可增刪。名稱同時是 Course 與 Change 的欄位 */
export const LIST_FIELDS = ['teachers', 'required', 'specialty', 'programs'] as const;
export type ListField = (typeof LIST_FIELDS)[number];
export const isList = (f: string): f is ListField => (LIST_FIELDS as readonly string[]).includes(f);
/** 一段文字的欄位：可以清空（等於刪除） */
export const TEXT_FIELDS = ['limit', 'note', 'geTarget', 'geCategory', 'prereq'] as const;

/** 公開資料各欄的長度上限（半形字元，中文字算 2） */
export const MAX_LENGTH = { limit: 250, note: 100, nameZh: 40, nameEn: 100 } as const;

export type Slot = { room: string; time: string };
export type Course = {
  code: string; nameZh: string; nameEn: string; credits: string; cap: string; lang: string;
  note: string; limit: string; stopped: boolean;
  reserve: string; geTarget: string; geCategory: string; prereq: string; noExtra: string;
  slots: Slot[]; teachers: { zh: string; en: string }[]; required: string[]; specialty: string[]; programs: string[];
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

/** 擋修說明是一小段 HTML（div、br），轉成一行一項的文字 */
const plainText = (html: string) => decodeEntities(html.replace(/\s+/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''))
  .split('\n').map(l => l.trim()).filter(Boolean).join('\n');

export function parseCourses(raw: unknown): Course[] {
  if (!Array.isArray(raw)) throw new Error('課程資料的格式和預期不同');
  return raw.filter(r => typeof r?.['科號'] === 'string' && typeof r['課程中文名稱'] === 'string').map(r => {
    const get = (k: string) => decodeEntities(String(r[k] ?? ''));
    const text = (k: string) => get(k).trim();
    const list = (k: string, sep: string) => get(k).split(sep).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
    const lines = (k: string) => get(k).split('\n').filter(l => l.trim()).map(l => l.split('\t').map(s => s.trim()));
    return {
      code: String(r['科號']), nameZh: text('課程中文名稱'), nameEn: text('課程英文名稱'), credits: text('學分數'),
      cap: text('人限'), lang: text('授課語言'), note: text('備註'), limit: text('課程限制說明'), stopped: text('停開註記') !== '',
      slots: lines('教室與上課時間').map(([room, time = '']) => ({ room: room.replace(/\s+/g, ' '), time })),
      teachers: lines('授課教師').map(([zh, en = '']) => ({ zh, en })),
      required: list('必選修說明', '\t'), specialty: list('第一二專長對應', '\t'), programs: list('學分學程對應', '/'),
      reserve: text('新生保留人數'), geTarget: text('通識對象'), geCategory: text('通識類別'), prereq: plainText(String(r['擋修說明'] ?? '')), noExtra: text('不可加簽說明'),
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
  slots: ChangeSlot[]; teachers: string[]; required: string[]; specialty: string[]; programs: string[];
  cap: string; noCap: boolean; reserve: string; limit: string; note: string; lang: string; credits: string; nameZh: string; nameEn: string;
  geTarget: string; geCategory: string; prereq: string; noExtra: '' | 'yes' | 'no'; stopReason: string;
} & TimeAnswers;
/** 時間異動要另外回答的事項；取消「上課時間」時全部清空 */
type TimeAnswers = {
  notice: '' | KeyOf<'notice'>; clash: '' | KeyOf<'clash'>; clashNote: string;
  /** 沒有科系必修時 */
  kind: '' | KeyOf<'kind'>;
  /** 有科系必修時；moveTo 空白＝不異動開課學期 */
  majors: KeyOf<'majors'>[]; moveTo: '' | KeyOf<'terms'>; applyYear: string; applyTerm: '' | KeyOf<'terms'>;
  checks: KeyOf<'checks'>[]; reason: string; attach: KeyOf<'attach'>[];
};

/** 科號開頭的學期，例如 11520 → 115、20 */
const termOf = (c: Course) => ({ year: c.code.slice(0, 3), term: c.code.slice(3, 5) });
const timeAnswers = (c: Course): TimeAnswers => {
  const { year, term } = termOf(c);
  return { notice: '', clash: '', clashNote: '', kind: '', majors: [], moveTo: '', applyYear: year, applyTerm: term in CONFIRM.terms ? term as KeyOf<'terms'> : '', checks: [], reason: '', attach: [] };
};
/** 列為必修的科系（必選修說明裡「○○系115BA 必修」的那幾筆） */
export const requiredBy = (c: Course) => c.required.filter(r => r.endsWith('必修')).map(r => r.replace(/\s*[A-Z]?必修$/, ''));
/** 可以改到哪些學期（原本的學期除外） */
export const otherTerms = (c: Course) => (Object.entries(CONFIRM.terms) as [KeyOf<'terms'>, string][]).filter(([t]) => t !== termOf(c).term);

const originalSlots = (c: Course): ChangeSlot[] => c.slots.map((s, from) => ({ ...s, from }));

export function newChange(c: Course): Change {
  return {
    on: {}, slots: originalSlots(c), teachers: c.teachers.map(t => t.zh), required: [...c.required], specialty: [...c.specialty], programs: [...c.programs],
    cap: c.cap, noCap: false, reserve: c.reserve, limit: c.limit, note: c.note, lang: '', credits: c.credits, nameZh: c.nameZh, nameEn: c.nameEn,
    geTarget: c.geTarget, geCategory: c.geCategory, prereq: c.prereq, noExtra: '', stopReason: '',
    ...timeAnswers(c),
  };
}

/** 複選的勾選；「非專長必修」和第一、第二專長必修不能並存 */
export function toggleMajor(ch: Change, key: KeyOf<'majors'>, on: boolean): void {
  const rest = ch.majors.filter(m => m !== key && (!on || (key === 'none' ? false : m !== 'none')));
  ch.majors = on ? [...rest, key] : rest;
}

/** 勾選或取消一個異動項目；取消時該項目恢復原始資料 */
export function toggleField(c: Course, ch: Change, field: Field, on: boolean): void {
  ch.on[field] = on;
  if (field === 'time' && on && !ch.slots.length) ch.slots.push({ room: '', time: '', from: null });
  if (isList(field) && on && !ch[field].length) ch[field].push('');
  if (on) return;
  const fresh = newChange(c);
  switch (field) {
    case 'room': for (const s of ch.slots) if (s.from !== null) s.room = c.slots[s.from].room; break;
    case 'time': {
      const rooms = new Map(ch.slots.map(s => [s.from, s.room]));
      ch.slots = fresh.slots.map(s => ({ ...s, room: rooms.get(s.from) ?? s.room }));
      Object.assign(ch, timeAnswers(c));
      break;
    }
    case 'teachers': case 'required': case 'specialty': case 'programs': ch[field] = fresh[field]; break;
    case 'stop': ch.stopReason = ''; break;
    case 'noExtra': ch.noExtra = ''; break;
    case 'cap': ch.cap = fresh.cap; ch.noCap = false; break;
    case 'name': ch.nameZh = fresh.nameZh; ch.nameEn = fresh.nameEn; break;
    default: ch[field] = fresh[field];
  }
}

const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => same(x, b[i]));
const filled = (list: string[]) => list.map(t => t.trim()).filter(Boolean);
const namesOf = (c: Course, f: ListField) => (f === 'teachers' ? c.teachers.map(t => t.zh) : c[f]);

/** 時間異動是否要填衝堂與協調情形；day 是送件日期 YYYY-MM-DD */
export const needsClash = (day: string) => day >= CLASH_FROM;

export type Problem = { field?: Field; text: string };

export function validate(c: Course, ch: Change, day: string): Problem[] {
  const out: Problem[] = [];
  const bad = (field: Field, text: string) => out.push({ field, text });
  if (!Object.values(ch.on).some(Boolean)) return [{ text: '請至少勾選一個異動項目。' }];

  if (ch.on.stop) {
    if (c.stopped) bad('stop', '這門課已經停開。');
    if (Object.entries(ch.on).some(([f, on]) => on && f !== 'stop')) bad('stop', '停開不能和其他異動項目一起申請，請取消其他項目，或取消「停開」。');
    if (!ch.stopReason.trim()) bad('stop', '請填寫停開理由。');
  }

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
    else if (!ch.moveTo && sameList(times, c.slots.map(s => normalizeTime(s.time) || s.time))) bad('time', '上課時間和原始資料相同。');
    if (!requiredBy(c).length) {
      if (!ch.kind) bad('time', '請選擇課程屬性。');
    } else {
      if (!ch.majors.length) bad('time', '請勾選是否為專長必修。');
      if (!/^\d{3}$/.test(ch.applyYear.trim()) || !ch.applyTerm) bad('time', '請填寫適用學期，學年度填三位數字，例如 115。');
      if (ch.checks.length < Object.keys(CONFIRM.checks).length) bad('time', '請確認三項衝堂檢核並全部勾選。');
      if (!ch.reason.trim()) bad('time', '請填寫異動原因說明。');
      if (ch.attach.length < Object.keys(CONFIRM.attach).length) bad('time', '請備妥系課委會與院課委會通過紀錄並勾選。');
    }
    if (!ch.notice) bad('time', '請選擇通知修課學生的情形。');
    if (needsClash(day)) {
      if (!ch.clash) bad('time', '請選擇衝堂與協調情形。');
      else if (ch.clash === 'settled' && !ch.clashNote.trim()) bad('time', '請說明衝堂的協調情形。');
    }
  }

  for (const f of LIST_FIELDS) {
    if (!ch.on[f]) continue;
    if (f === 'teachers' && !filled(ch.teachers).length) bad(f, '請至少填一位教師。');
    else if (sameList(filled(ch[f]), namesOf(c, f))) bad(f, `${FIELDS[f]}和原始資料相同。`);
  }
  if (ch.on.cap) {
    const cap = ch.cap.trim();
    if (ch.noCap) { if (!c.cap) bad('cap', '這門課原本就沒有人數限制。'); }
    else if (!/^\d{1,3}$/.test(cap)) bad('cap', '人限請填 0 到 999 的整數，或勾選「無人數限制」。');
    else if (c.cap && Number(cap) === Number(c.cap)) bad('cap', '人限和原始資料相同。');
  }
  if (ch.on.reserve) {
    const reserve = ch.reserve.trim(), cap = !ch.on.cap ? c.cap : ch.noCap ? '' : ch.cap.trim();
    if (!/^\d{1,3}$/.test(reserve)) bad('reserve', '新生保留人數請填 0 到 999 的整數。');
    else if (Number(reserve) === Number(c.reserve)) bad('reserve', '新生保留人數和原始資料相同。');
    else if (/^\d+$/.test(cap) && Number(reserve) > Number(cap)) bad('reserve', `新生保留人數不能超過人限 ${Number(cap)} 人。`);
  }
  for (const f of TEXT_FIELDS) if (ch.on[f] && same(ch[f], c[f])) bad(f, `${FIELDS[f]}和原始資料相同。`);
  if (ch.on.noExtra) {
    if (!ch.noExtra) bad('noExtra', '請選擇是否接受加簽。');
    else if ((ch.noExtra === 'yes') === !!c.noExtra) bad('noExtra', '不可加簽說明和原始資料相同。');
  }
  if (ch.on.lang) {
    if (!ch.lang) bad('lang', '請選擇授課語言。');
    // 公開資料的「英」分不出英語授課或條件式英語授課，所以只擋得掉「中」改「中文授課」
    else if (c.lang === '中' && ch.lang === LANGS[0]) bad('lang', '授課語言和原始資料相同。');
  }
  if (ch.on.credits) {
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(ch.credits.trim())) bad('credits', '學分數請填數字，例如 3 或 0.5。');
    else if (Number(ch.credits) === Number(c.credits)) bad('credits', '學分數和原始資料相同。');
  }
  if (ch.on.name) {
    if (!ch.nameZh.trim() || !ch.nameEn.trim()) bad('name', '中文與英文課名都要填。');
    else if (same(ch.nameZh, c.nameZh) && same(ch.nameEn, c.nameEn)) bad('name', '課程名稱和原始資料相同。');
    for (const [key, label] of [['nameZh', '中文'], ['nameEn', '英文']] as const) {
      const n = halfWidth(ch[key].trim());
      if (!same(ch[key], c[key]) && n > MAX_LENGTH[key]) bad('name', `${label}課名超過 ${MAX_LENGTH[key]} bytes（目前 ${n}），請縮短。`);
    }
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
  if (ch.on.time && ch.moveTo) add('開課學期', [CONFIRM.terms[termOf(c).term as KeyOf<'terms'>] ?? ''], [CONFIRM.terms[ch.moveTo]]);
  const list = (f: ListField) => { if (ch.on[f]) add(FIELDS[f], [namesOf(c, f).join('、')], [filled(ch[f]).join('、') || '（刪除）']); };
  const text = (f: (typeof TEXT_FIELDS)[number]) => { if (ch.on[f]) add(FIELDS[f], c[f].split('\n'), ch[f].trim() ? ch[f].trim().split('\n') : ['（刪除）']); };
  list('teachers');
  if (ch.on.cap) {
    const people = (n: string) => (n ? `${Number(n)} 人` : '無人數限制');
    add('人限', [people(c.cap)], [people(ch.noCap ? '' : ch.cap.trim())]);
  }
  if (ch.on.reserve) add(FIELDS.reserve, [`${Number(c.reserve)} 人`], [`${Number(ch.reserve)} 人`]);
  text('limit'); text('note');
  if (ch.on.lang) add('授課語言', [c.lang], [ch.lang]);
  if (ch.on.credits) add('學分數', [c.credits], [String(Number(ch.credits))]);
  if (ch.on.name) {
    const zh = !same(ch.nameZh, c.nameZh), en = !same(ch.nameEn, c.nameEn);
    if (zh) add('中文課名', [c.nameZh], [ch.nameZh.trim()]);
    if (en) add('英文課名', [c.nameEn], [ch.nameEn.trim()]);
  }
  text('geTarget'); text('geCategory'); list('specialty'); list('programs'); text('prereq');
  if (ch.on.noExtra) add(FIELDS.noExtra, [c.noExtra], [ch.noExtra === 'yes' ? NO_EXTRA : '（刪除，可加簽）']);
  list('required');
  if (ch.on.stop) add('停開註記', [c.stopped ? '停開' : ''], ['停開']);
  return items;
}

const boxes = <K extends string>(options: Record<K, string>, on: readonly string[]) =>
  (Object.entries(options) as [K, string][]).map(([k, label]) => `${on.includes(k) ? '☑' : '☐'}${label}`).join('　');

/** 一門課在申請單上另外附的說明（時間異動的確認事項、停開的必選修說明與理由） */
export function extraLines(c: Course, ch: Change, day: string): { label: string; text: string }[] {
  const required = { label: '必選修說明', text: c.required.join('、') || '無資料' };
  if (ch.on.stop) return [required, { label: '停開理由', text: ch.stopReason.trim() }];
  if (!ch.on.time) return [];
  return [
    required,
    { label: '第一二專長對應', text: c.specialty.join('、') || '無資料' },
    ...(requiredBy(c).length ? [
      { label: '專長必修', text: boxes(CONFIRM.majors, ch.majors) },
      { label: '開課學期', text: `原 ${boxes(CONFIRM.terms, [termOf(c).term])}　異動為 ${boxes(CONFIRM.terms, [ch.moveTo])}` },
      { label: '適用學期', text: `${ch.applyYear.trim()} 學年度 ${boxes(CONFIRM.terms, [ch.applyTerm])} 起開始適用` },
      { label: '衝堂檢核', text: boxes(CONFIRM.checks, ch.checks) },
      { label: '異動原因說明', text: ch.reason.trim() },
      { label: '應檢附資料', text: boxes(CONFIRM.attach, ch.attach) },
    ] : [{ label: '課程屬性', text: ch.kind ? CONFIRM.kind[ch.kind] : '' }]),
    { label: '學生通知', text: ch.notice ? CONFIRM.notice[ch.notice] : '' },
    ...(needsClash(day) ? [{ label: '衝堂與協調', text: (ch.clash ? CONFIRM.clash[ch.clash] : '') + (ch.clash === 'settled' ? `：${ch.clashNote.trim()}` : '') }] : []),
  ];
}

type Filled = { course: Course; change: Change };
const needsFlow = ({ course, change }: Filled) => !!change.on.time && requiredBy(course).length > 0;

/** 表格下方的說明文字，每種只列一次 */
export function sheetNotes(list: Filled[]): { label: string; text: string }[] {
  return [
    ...(list.some(needsFlow) ? [{ label: '必修課程時間異動申請流程', text: TEXTS.flow }, { label: '提出日期', text: TEXTS.flowDate }] : []),
    ...(list.some(e => e.change.on.time) ? [{ label: '時間異動注意事項', text: TEXTS.time[0] }, { label: '', text: TEXTS.time[1] }] : []),
    ...(list.some(e => e.change.on.stop) ? [{ label: '停開注意事項', text: TEXTS.stop[0] }, { label: '', text: TEXTS.stop[1] }] : []),
  ];
}

/** 簽章欄：一般只有單位主管；必修課時間異動加院長；停開三關 */
export function signers(list: Filled[]): string[] {
  const stop = list.some(e => e.change.on.stop);
  return [...(stop ? ['任課教師簽章'] : []), '單位主管簽章', ...(stop || list.some(needsFlow) ? ['院長簽章'] : [])];
}

/** 清單裡的課屬於哪些系所代碼 */
export const deptsOf = (courses: Course[]) => [...new Set(courses.map(c => deptOf(c.code)))];
