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
  /** 沒有大學部班級列為必修時二選一 */
  kind: { grad: '研究所課程，且非１專或２專必修', under: '大學部課程，非系必修、非１專或２專必修、非校定必修' },
  /** 以下四項用在有大學部班級列為必修時 */
  majors: { none: '非專長必修', first: '第一專長必修', second: '第二專長必修' },
  checks: { school: '不與校定必修衝堂', college: '不與院定必修衝堂', dept: '不與本系同年級必修衝堂' },
  attach: { dept: '系課委會通過紀錄', college: '院課委會通過紀錄' },
  terms: { '10': '上學期', '20': '下學期' },
  /** 增開課程的課程性質 */
  nature: { before: '曾開設', approved: '課綱之前已審過，因故未開', first: '首次開設新課' },
  notice: { sent: '已通知修課學生', none: '目前沒有修課學生，無需通知' },
  /** 停開時通知修課學生的情形；＿＿＿ 換成目前修課人數 */
  stopNotice: { told: '目前修課學生＿＿＿人，已通知', none: '目前尚無學生選課，無須通知' },
  /** 停開時勾選的課程資料：每位教師的專兼別、課程屬性、必選別 */
  stopStaff: { full: '專任', part: '兼任' },
  stopLevel: { under: '大學部', grad: '研究所' },
  stopNeed: { must: '必修', elective: '選修' },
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
  cap: '第１～３次暨新生選課進行期間，原本【無人限】課程不可改為【有人限】，【有人限】科目也不能改為【無人限】，課務組會待關機亂數處理後才異動。',
  stop: [
    '學士班必修課程(含校定必修)停開：需檢附系課程委員會議的同意停開記錄。由課務組送交教務長核定。',
    '學士班選修及研究所課程停開：課務組逕行受理。',
  ],
  stopNotify: '請利用「校務資訊管理系統→選課→修課名單暨點名單」之寄信功能，通知所有已選課學生（含已選上及待亂數分發者）本課程停開訊息，以利學生及早調整修課規劃。',
  nameZh: '中文課程名稱：限 20 個中文字以內（對應系統上限為 40 bytes）。請注意：標點符號與空格亦計入字數，超過部分將無法儲存或導致顯示異常。',
  nameEn: '英文課程名稱：限 100 bytes。以英文字母為主計算，若含特殊符號、空格或非英文字元亦納入總長度。',
  category: '此欄限通識中心才能異動',
  /** 增開課程的通識類別 */
  categoryNew: '由通識中心判定，系所可以略過不填。',
  /** 增開課程申請表另外加註 */
  added: '課務組儘可能於收件當天建置完成，請開課單位上網確認後，迅速通知教師上網維護課程大綱。',
  contact: ['課務組傳真5721960   分機31392~31395、34438、34439', '原則上課務組收件當天即會更新，請於次日上網確認異動結果。'],
} as const;

export const LANGS = ['中文授課', '英語授課（課程從開始到期末皆以英語授課）', '條件式英語授課（加退選結束時，若無外籍生修習，可改為中文授課。）'] as const;

/** 通識對象的代碼與說明 */
export const GE_TARGETS: Record<string, string> = {
  '*1': '全校學生修讀後，均計入通識學分。',
  '*3': '開課系所所屬學院之學生修讀後，計入一般學分；其餘學生計入通識學分。',
  '*6': '師資培育中心開設之課程，非師培生修讀後，計入通識學分。',
  '*7': '開課學系本系學生修讀後，計入一般學分；其餘學生計入通識學分。',
};
export const geTargetText = (code: string) => (GE_TARGETS[code] ? `${code} ${GE_TARGETS[code]}` : code);

/** 可以異動的項目（畫面上的順序，也是申請單上的順序）；公開資料的每個欄位都可以異動，科號除外 */
export const FIELDS = {
  room: '教室', time: '上課時間', teachers: '任課教師', cap: '人限', reserve: '新生保留人數', limit: '限制條件',
  note: '備註文字', lang: '授課語言', credits: '學分數', nameZh: '中文課名', nameEn: '英文課名', geTarget: '通識對象', geCategory: '通識類別',
  specialty: '第一二專長對應', programs: '學分學程對應', prereq: '擋修說明', noExtra: '不可加簽說明', required: '必選修說明', stop: '停開',
} as const;
export type Field = keyof typeof FIELDS;
/** 不用這張申請單辦理的項目：勾選時只顯示要去哪裡辦，不能填寫，也不印在申請表上 */
export const GUIDES: Partial<Record<Field, { title: string; text: string }>> = {
  prereq: { title: '請另填寫擋修科目申請表', text: '' },
  noExtra: { title: '請至校務資訊管理系統設定', text: '不論是改為《不接受加簽 No extra selection》，或改為接受加簽，請至校務資訊管理系統→選課→不可加簽課程 處設定。' },
};
/** 多筆的欄位：一筆一列，可增刪。名稱同時是 Course 與 Change 的欄位 */
export const LIST_FIELDS = ['teachers', 'required', 'specialty', 'programs'] as const;
export type ListField = (typeof LIST_FIELDS)[number];
export const isList = (f: string): f is ListField => (LIST_FIELDS as readonly string[]).includes(f);
/** 一段文字的欄位：可以清空（等於刪除） */
export const TEXT_FIELDS = ['limit', 'note', 'geCategory'] as const;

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
  /** 通識對象的代碼；'' 還沒選，'none' 刪除 */
  geTarget: string; geCategory: string;
  /** 停開：各教師的專兼別（順序同課程的教師）、課程屬性、必選別 */
  stopStaff: ('' | KeyOf<'stopStaff'>)[]; stopLevel: '' | KeyOf<'stopLevel'>; stopNeed: '' | KeyOf<'stopNeed'>;
  /** 停開：理由、通知修課學生的情形、目前修課人數（已通知時才有） */
  stopReason: string; stopNotice: '' | KeyOf<'stopNotice'>; stopCount: string;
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
/** 列為必修的大學部班級。例如「資工系114BA 必修」：114 是學年度，B 是大學部，A 是班別；M、D、P 等是研究所或專班，不算 */
export const requiredBy = (c: Course) => c.required.filter(r => /\d{3}B[A-Z]?\s*[A-Z]?必修$/.test(r)).map(r => r.replace(/\s*[A-Z]?必修$/, ''));
/** 可以改到哪些學期（原本的學期除外） */
export const otherTerms = (c: Course) => (Object.entries(CONFIRM.terms) as [KeyOf<'terms'>, string][]).filter(([t]) => t !== termOf(c).term);

const originalSlots = (c: Course): ChangeSlot[] => c.slots.map((s, from) => ({ ...s, from }));

/** 停開要填的資料，還沒填的狀態 */
const stopAnswers = (c: Course) => ({ stopStaff: c.teachers.map(() => '' as const), stopLevel: '' as const, stopNeed: '' as const, stopReason: '', stopNotice: '' as const, stopCount: '' });

export function newChange(c: Course): Change {
  return {
    on: {}, slots: originalSlots(c), teachers: c.teachers.map(t => t.zh), required: [...c.required], specialty: [...c.specialty], programs: [...c.programs],
    cap: c.cap, noCap: false, reserve: c.reserve, limit: c.limit, note: c.note, lang: '', credits: c.credits, nameZh: c.nameZh, nameEn: c.nameEn,
    geTarget: '', geCategory: c.geCategory, ...stopAnswers(c),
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
    case 'stop': Object.assign(ch, stopAnswers(c)); break;
    case 'prereq': case 'noExtra': break;
    case 'cap': ch.cap = fresh.cap; ch.noCap = false; break;
    default: ch[field] = fresh[field];
  }
}

const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => same(x, b[i]));
const filled = (list: string[]) => list.map(t => t.trim()).filter(Boolean);
const namesOf = (c: Course, f: ListField) => (f === 'teachers' ? c.teachers.map(t => t.zh) : c[f]);

/** 時間異動是否要填衝堂與協調情形；day 是送件日期 YYYY-MM-DD */
export const needsClash = (day: string) => day >= CLASH_FROM;

/** 學分學程等多筆欄位的增刪 */
export const listDiff = (before: string[], after: string[]) => ({
  removed: before.filter(b => !after.some(a => same(a, b))),
  added: after.filter((a, i) => !before.some(b => same(a, b)) && after.findIndex(x => same(x, a)) === i),
});
export const programLines = (c: Course, ch: Change) => {
  const { removed, added } = listDiff(c.programs, filled(ch.programs));
  return [...removed.map(p => `刪除「${p}」`), ...added.map(p => `新增「${p}」`)];
};

/** 人限是否由無人限改為有人限（含 0），或由有人限改為無人限 */
export const capCrosses = (c: Course, ch: Change) => !!ch.on.cap && (c.cap === '') !== ch.noCap;

/** 勾選的項目中，真的要印在申請表上的 */
const printed = (ch: Change) => (Object.keys(FIELDS) as Field[]).filter(f => ch.on[f] && !GUIDES[f]);

/** at 是出問題的欄位（卡片裡的選擇器），畫面用來標紅框和跳過去；note 是欄位下方的短說明，沒給就用 text */
export type Problem = { field?: Field; text: string; at?: string; note?: string };
/** 欄位的選擇器：k 是共用欄位（data-k），a 是增開課程才有的欄位（data-a） */
const atK = (key: string, i?: number) => `[data-k="${key}"]${i === undefined ? '' : `[data-i="${i}"]`}`;
const atA = (key: string, who?: string) => `[data-a="${key}"]${who ? `[data-m="${who}"]` : ':not([data-m])'}`;
/** FIELDS 以外的欄位名稱，和畫面上的標籤相同 */
const LABELS: Record<string, string> = {
  on: '異動項目', 'slot-room': '教室', 'slot-time': '上課時間', kind: '課程屬性', majors: '專長必修', applyYear: '適用學年度', applyTerm: '適用學期',
  checks: '增列衝堂檢核', reason: '異動原因說明', attach: '應檢附資料', notice: '學生通知情形', clash: '衝堂與協調情形', clashNote: '協調情形說明',
  stopStaff: '教師專兼別', stopLevel: '課程屬性', stopNeed: '課程必選別', stopNotice: '通知修課學生的情形', stopCount: '目前修課人數', stopReason: '停開理由',
  nature: '課程性質', dept: '代碼', no: '科號', group: '組別', unit: '開課單位',
};
/** 問題清單上的短名稱：出問題的是哪個欄位；詳細說明寫在欄位下方 */
export function problemLabel({ at = '', text }: Problem): string {
  const who = at.match(/data-m="(\w+)"/)?.[1], key = at.match(/data-[ka]="([\w-]+)"/)?.[1] ?? '';
  return who ? (who === 'dept' ? '系(班)課委會' : '院課委會') : LABELS[key] ?? FIELDS[key as Field] ?? text;
}

export function validate(c: Course, ch: Change, day: string): Problem[] {
  const out: Problem[] = [];
  const bad = (field: Field, text: string, at = atK(field)) => out.push({ field, text, at });
  if (!Object.values(ch.on).some(Boolean)) return [{ text: '請至少勾選一個異動項目。', at: atK('on') }];
  if (!printed(ch).length) return [{ text: '勾選的項目不用這張申請單辦理，請依說明處理；沒有其他異動時，請移除這門課。', at: atK('on') }];

  if (ch.on.stop) {
    if (c.stopped) bad('stop', '這門課已經停開。', atK('on'));
    if (printed(ch).some(f => f !== 'stop')) bad('stop', '停開不能和其他異動項目一起申請，請取消其他項目，或取消「停開」。', atK('on'));
    if (ch.stopStaff.some(s => !s)) bad('stop', c.teachers.length > 1 ? '請選擇每位教師是專任或兼任。' : '請選擇教師是專任或兼任。', atK('stopStaff', ch.stopStaff.findIndex(s => !s)));
    if (!ch.stopLevel) bad('stop', '請選擇課程屬性。', atK('stopLevel'));
    if (!ch.stopNeed) bad('stop', '請選擇課程必選別。', atK('stopNeed'));
    if (!ch.stopNotice) bad('stop', '請選擇通知修課學生的情形。', atK('stopNotice'));
    else if (ch.stopNotice === 'told' && !/^[1-9]\d{0,3}$/.test(ch.stopCount.trim())) bad('stop', '請填寫目前修課人數（1 以上的整數）。', atK('stopCount'));
    if (!ch.stopReason.trim()) bad('stop', '請填寫停開理由。', atK('stopReason'));
  }

  const noRoom = atK('slot-room', ch.slots.findIndex(s => !s.room.trim()));
  if (ch.on.room) {
    if (!c.slots.length && !ch.on.time) bad('room', '這門課目前沒有教室與上課時間，請一併勾選「上課時間」。', atK('on'));
    else if (ch.slots.some(s => !s.room.trim())) bad('room', '請填寫教室；還沒決定時填「未定」。', noRoom);
    else if (c.slots.length && ch.slots.every(s => s.from !== null && same(s.room, c.slots[s.from].room))) bad('room', '教室和原始資料相同。', atK('slot-room'));
  } else if (ch.on.time && ch.slots.some(s => !s.room.trim())) bad('time', '新增的時間要填教室；還沒決定時填「未定」。', noRoom);

  if (ch.on.time) {
    const times = ch.slots.map(s => normalizeTime(s.time));
    const repeated = (t: string) => { const p = t.match(/../g) ?? []; return new Set(p).size !== p.length; };
    if (ch.slots.some(s => !s.time.trim())) bad('time', '請填寫新的上課時間。', atK('slot-time', ch.slots.findIndex(s => !s.time.trim())));
    else if (times.some(t => !t)) bad('time', '上課時間格式不對，請用星期加節次的代碼，例如 M3M4 或 TaTbTc。', atK('slot-time', times.findIndex(t => !t)));
    else if (times.some(repeated)) bad('time', '同一節次重複填寫。', atK('slot-time', times.findIndex(repeated)));
    else if (!ch.moveTo && sameList(times, c.slots.map(s => normalizeTime(s.time) || s.time))) bad('time', '上課時間和原始資料相同。', atK('slot-time'));
    if (!requiredBy(c).length) {
      if (!ch.kind) bad('time', '請選擇課程屬性。', atK('kind'));
    } else {
      if (!ch.majors.length) bad('time', '請勾選是否為專長必修。', atK('majors'));
      if (!/^\d{3}$/.test(ch.applyYear.trim()) || !ch.applyTerm) bad('time', '請填寫適用學期，學年度填三位數字，例如 115。', atK(/^\d{3}$/.test(ch.applyYear.trim()) ? 'applyTerm' : 'applyYear'));
      if (ch.checks.length < Object.keys(CONFIRM.checks).length) bad('time', '請確認三項衝堂檢核並全部勾選。', atK('checks'));
      if (!ch.reason.trim()) bad('time', '請填寫異動原因說明。', atK('reason'));
      if (ch.attach.length < Object.keys(CONFIRM.attach).length) bad('time', '請備妥系課委會與院課委會通過紀錄並勾選。', atK('attach'));
    }
    if (!ch.notice) bad('time', '請選擇通知修課學生的情形。', atK('notice'));
    if (needsClash(day)) {
      if (!ch.clash) bad('time', '請選擇衝堂與協調情形。', atK('clash'));
      else if (ch.clash === 'settled' && !ch.clashNote.trim()) bad('time', '請說明衝堂的協調情形。', atK('clashNote'));
    }
  }

  for (const f of LIST_FIELDS) {
    if (!ch.on[f]) continue;
    if (f === 'teachers' && !filled(ch.teachers).length) bad(f, '請至少填一位教師。');
    else if (f === 'programs' ? !programLines(c, ch).length : sameList(filled(ch[f]), namesOf(c, f))) bad(f, `${FIELDS[f]}和原始資料相同。`);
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
  if (ch.on.geTarget) {
    if (!ch.geTarget) bad('geTarget', '請選擇通識對象。');
    else if (ch.geTarget === (c.geTarget || 'none')) bad('geTarget', '通識對象和原始資料相同。');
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
  for (const key of ['nameZh', 'nameEn'] as const) {
    if (!ch.on[key]) continue;
    const n = halfWidth(ch[key].trim());
    if (!n) bad(key, `請填寫${FIELDS[key]}。`);
    else if (same(ch[key], c[key])) bad(key, `${FIELDS[key]}和原始資料相同。`);
    else if (n > MAX_LENGTH[key]) bad(key, `${FIELDS[key]}超過 ${MAX_LENGTH[key]} bytes（目前 ${n}），請縮短。`);
  }
  return out;
}

/** note：接在擬異動內容後面的小字 */
export type Item = { label: string; before: string[]; after: string[]; note?: string };
const orNone = (lines: string[]) => (lines.some(Boolean) ? lines : ['（無）']);

/** 申請單上的對照內容：只有勾選的項目 */
export function changeItems(c: Course, ch: Change): Item[] {
  const items: Item[] = [];
  const add = (label: string, before: string[], after: string[]) => items.push({ label, before: orNone(before), after: orNone(after) });
  const after = ch.slots.map(s => ({ room: s.room.trim(), time: normalizeTime(s.time) || s.time }));
  const single = c.slots.length === 1 && after.length === 1;
  /** 時間一行、教室一行（課務組 2026-12-28） */
  const pair = (s: Slot) => [timeFull(s.time), s.room];
  if (ch.on.room && ch.on.time) add('上課時間與教室', c.slots.flatMap(pair), after.flatMap(pair));
  else if (ch.on.time) add('上課時間', c.slots.flatMap(single ? s => [timeFull(s.time)] : pair), after.flatMap(single ? s => [timeFull(s.time)] : pair));
  else if (ch.on.room) add('教室', c.slots.flatMap(single ? s => [s.room] : pair), after.flatMap(single ? s => [s.room] : pair));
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
  for (const key of ['nameZh', 'nameEn'] as const) if (ch.on[key]) add(FIELDS[key], [c[key]], [ch[key].trim()]);
  if (ch.on.geTarget) add(FIELDS.geTarget, [geTargetText(c.geTarget)], [ch.geTarget === 'none' ? '（刪除）' : geTargetText(ch.geTarget)]);
  text('geCategory');
  if (ch.on.geCategory) items.at(-1)!.note = `（${TEXTS.category}）`;
  list('specialty');
  if (ch.on.programs) add(FIELDS.programs, [c.programs.join('、')], programLines(c, ch));
  list('required');
  return items;
}

const boxes = <K extends string>(options: Record<K, string>, on: readonly string[]) =>
  (Object.entries(options) as [K, string][]).map(([k, label]) => `${on.includes(k) ? '☑' : '☐'}${label}`).join('　');

/** 停開申請單上一門課的表格，一列一項；strong 是要用粗體的列 */
export function stopRows(c: Course, ch: Change): { label: string; text: string; strong?: boolean }[] {
  const teachers = c.teachers.map((t, i) => { const s = ch.stopStaff[i]; return t.zh + (s ? `（${CONFIRM.stopStaff[s]}）` : ''); });
  const kinds = [ch.stopLevel && CONFIRM.stopLevel[ch.stopLevel], ch.stopNeed && CONFIRM.stopNeed[ch.stopNeed]].filter(Boolean).map(t => `☑${t}`);
  return [
    { label: '科號', text: c.code, strong: true },
    { label: '課名', text: c.nameZh, strong: true },
    { label: '教師', text: teachers.join('、') || '無資料' },
    { label: '課程屬性', text: kinds.join('　　') },
    { label: '必選修說明', text: c.required.join('、') || '無資料' },
    { label: '停開理由', text: ch.stopReason.trim(), strong: true },
    { label: '確認事項', text: ch.stopNotice ? `☑${CONFIRM.stopNotice[ch.stopNotice].replace('＿＿＿', ` ${Number(ch.stopCount)} `)}` : '', strong: true },
  ];
}

/** 一門課在申請單上另外附的說明（人限警語、時間異動的確認事項）；停開的內容在 stopRows；phase 是產生日期所在的選課階段。auto＝系統帶入；其餘是使用者勾選或填寫的，印得比較大 */
export function extraLines(c: Course, ch: Change, day: string, phase = ''): { label: string; text: string; auto?: boolean }[] {
  const cap = phase && capCrosses(c, ch) ? [{ label: `※ 人限異動提醒（產生日期在${phase}期間）`, text: TEXTS.cap, auto: true }] : [];
  if (!ch.on.time) return cap;
  return [
    ...cap,
    { label: '必選修說明', text: c.required.join('、') || '無資料', auto: true },
    { label: '第一二專長對應', text: c.specialty.join('、') || '無資料', auto: true },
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

export type Filled = { course: Course; change: Change };
export type SheetKind = 'change' | 'time' | 'stop' | 'add';
export const SHEET_TITLES: Record<SheetKind, string> = { change: '課程異動申請單', time: '必修課程時間異動申請單', stop: '課程停開申請單', add: '增開課程申請表' };
/** 各種申請表的簽章欄 */
export const SIGNERS: Record<SheetKind, string[]> = {
  change: ['單位主管簽章'], time: ['單位主管簽章', '院長簽章'], stop: ['任課教師簽章', '單位主管簽章', '院長簽章'], add: ['單位主管簽章', '院長簽章'],
};
/** 一張申請表；added 只有增開課程才有 */
export type Sheet = { kind: SheetKind; list: Filled[]; added?: Added };

/**
 * 把清單裡的課分成幾張申請表，因為簽章不同，混在一起會誤以為每一門都要：
 * 一般異動全部在一張；大學部必修課的時間（連同教室）異動一門一張，同一門課的其他異動仍在一般那張；停開的課一起一張；增開一門一張。
 */
export function splitSheets(entries: (Filled & { added?: Added })[]): Sheet[] {
  const only = ({ course, change }: Filled, fields: Field[]): Filled => ({ course, change: { ...change, on: Object.fromEntries(fields.map(f => [f, true])) } });
  const general: Filled[] = [], times: Sheet[] = [], stops: Filled[] = [], adds: Sheet[] = [];
  for (const e of entries) {
    if (e.added) { adds.push({ kind: 'add', list: [{ course: e.course, change: e.change }], added: e.added }); continue; }
    const fields = printed(e.change);
    if (e.change.on.stop) { stops.push(only(e, ['stop'])); continue; }
    const apart = e.change.on.time && requiredBy(e.course).length ? fields.filter(f => f === 'time' || f === 'room') : [];
    if (apart.length) times.push({ kind: 'time', list: [only(e, apart)] });
    const rest = fields.filter(f => !(apart as Field[]).includes(f));
    if (rest.length) general.push(only(e, rest));
  }
  return [...(general.length ? [{ kind: 'change' as const, list: general }] : []), ...times, ...(stops.length ? [{ kind: 'stop' as const, list: stops }] : []), ...adds];
}

/** 表格下方的說明文字，每種只列一次 */
export function sheetNotes({ kind, list }: Sheet): { label: string; text: string }[] {
  return [
    ...(kind === 'time' ? [{ label: '必修課程時間異動申請流程', text: TEXTS.flow }, { label: '提出日期', text: TEXTS.flowDate }] : []),
    ...(list.some(e => e.change.on.time) ? [{ label: '時間異動注意事項', text: TEXTS.time[0] }, { label: '', text: TEXTS.time[1] }] : []),
    ...(kind === 'stop' ? [{ label: '備註', text: '' }, ...[TEXTS.stopNotify, ...TEXTS.stop].map((t, i) => ({ label: '', text: `${i + 1}. ${t}` }))] : []),
  ];
}

// ---------------- 增開課程 ----------------

/** 哪一次課委會通過：學年度、學期（10 上、20 下）、第幾次 */
export type Meeting = { year: string; term: '' | KeyOf<'terms'>; no: string };
/** 科號分四欄填：學年期（系統帶入）、代碼、科號、組別 */
export type CodeParts = { sem: string; dept: string; no: string; group: string };
/** 全形轉半形、去空白、轉大寫 */
export const codePart = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toUpperCase();
const CODE_RULES = [
  ['dept', /^[A-Z]{1,4}$/, '代碼請填 1 到 4 個英文字母，例如 ECON。'],
  ['no', /^\d{4}$/, '科號請填 4 碼數字，例如 1234。'],
  ['group', /^\d{2}$/, '組別請填 2 碼數字，例如 00。'],
] as const;
/** 組成完整科號；代碼不足四碼補空格，和學校課程資料的科號一致（11520CS  123400）。還沒填對時是空字串 */
export const fullCode = (p: CodeParts) => (CODE_RULES.every(([key, re]) => re.test(p[key])) ? p.sem + p.dept.padEnd(4) + p.no + p.group : '');

/** 增開課程才有的欄位；其餘欄位和異動共用 Change */
/** unit 只有代碼查不到開課單位時才由使用者填 */
export type Added = { code: CodeParts; unit: string; nature: '' | KeyOf<'nature'>; dept: Meeting; college: Meeting; later: boolean };

/** 增開課程的空白資料；semester 是課程資料的學期，帶入科號的學年期 */
export function newAdded(semester: string): Filled & { added: Added } {
  const course = parseCourses([{ 科號: semester, 課程中文名稱: '' }])[0];
  const change = newChange(course);
  Object.assign(change, { slots: [{ room: '', time: '', from: null }], teachers: [''], required: [''], specialty: [''], programs: [''] });
  return { course, change, added: { code: { sem: semester, dept: '', no: '', group: '00' }, unit: '', nature: '', dept: { year: '', term: '', no: '' }, college: { year: '', term: '', no: '' }, later: false } };
}

export function validateAdded(ch: Change, a: Added): Problem[] {
  const out: Problem[] = [];
  const bad = (text: string, at: string, note?: string) => out.push({ text, at, note });
  if (!a.nature) bad('請選擇課程性質。', atA('nature'));
  if (a.nature === 'first') {
    const complete = (m: Meeting) => /^\d{3}$/.test(m.year.trim()) && !!m.term && /^\d{1,3}$/.test(m.no.trim());
    /** 三格裡第一個沒填對的 */
    const where = (who: 'dept' | 'college') => atA(!/^\d{3}$/.test(a[who].year.trim()) ? 'year' : !a[who].term ? 'term' : 'no', who);
    if (!complete(a.dept)) bad('請填寫系(班)課委會通過的學年度（三位數字）、學期與第幾次。', where('dept'), '還沒填完整');
    if (!a.later && !complete(a.college)) bad('請填寫院課委會通過的學年度（三位數字）、學期與第幾次；還沒通過時勾選「擬補送」。', where('college'), '還沒填完整');
  }
  for (const [key, re, text] of CODE_RULES) if (!re.test(a.code[key])) bad(text, atA(key), key === 'dept' ? '請填英文代碼' : key === 'no' ? '請填 4 碼數字' : '請填 2 碼數字');
  for (const [key, label] of [['nameZh', '中文'], ['nameEn', '英文']] as const) {
    const n = halfWidth(ch[key].trim());
    if (!n) bad(`請填寫${label}課名。`, atK(key));
    else if (n > MAX_LENGTH[key]) bad(`${label}課名超過 ${MAX_LENGTH[key]} bytes（目前 ${n}），請縮短。`, atK(key));
  }
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(ch.credits.trim())) bad('學分數請填數字，例如 3 或 0.5。', atK('credits'), '請填學分數');
  if (!ch.noCap && !/^\d{1,3}$/.test(ch.cap.trim())) bad('人限請填 0 到 999 的整數，或勾選「無人數限制」。', atK('cap'), '請填人限');
  if (ch.reserve.trim() && !/^\d{1,3}$/.test(ch.reserve.trim())) bad('新生保留人數請填 0 到 999 的整數。', atK('reserve'), '請填整數');
  else if (!ch.noCap && /^\d+$/.test(ch.cap.trim()) && Number(ch.reserve) > Number(ch.cap)) bad(`新生保留人數不能超過人限 ${Number(ch.cap)} 人。`, atK('reserve'), '超過人限');
  const times = ch.slots.filter(s => s.time.trim()).map(s => normalizeTime(s.time));
  if (times.some(t => !t)) bad('上課時間格式不對，請用星期加節次的代碼，例如 M3M4 或 TaTbTc。', atK('slot-time', ch.slots.findIndex(s => s.time.trim() && !normalizeTime(s.time))));
  else if (new Set(times.join('').match(/../g) ?? []).size !== times.join('').length / 2) bad('同一節次重複填寫。', atK('slot-time'));
  if (!filled(ch.teachers).length) bad('請至少填一位任課教師。', atK('teachers'));
  if (!ch.lang) bad('請選擇授課語言。', atK('lang'));
  return out;
}

/** 增開的課是不是通識；不是就不問、也不印通識類別 */
export const isGe = (ch: Change) => !!ch.geTarget && ch.geTarget !== 'none';

const meetingText = (m: Meeting) => `${m.year.trim() || '　　'} 學年度${m.term ? CONFIRM.terms[m.term] : '　　學期'}第 ${m.no.trim() || '　　'} 次`;

/** 增開課程申請表的內容：沒有填的欄位不列 */
export function addedItems(ch: Change, a: Added): Item[] {
  const items: Item[] = [];
  const add = (label: string, after: string[], note?: string) => { const lines = after.map(x => x.trim()).filter(Boolean); if (lines.length) items.push({ label, before: [], after: lines, note }); };
  add('課程性質', [a.nature && `☑${CONFIRM.nature[a.nature]}`], a.nature === 'first' ? `經 ${meetingText(a.dept)}系(班)課委會通過，並經 ${meetingText(a.college)}院課委會通過${a.later ? '（☑擬補送）' : ''}` : undefined);
  add('科號', [fullCode(a.code)]);
  add('中文課名', [ch.nameZh]); add('英文課名', [ch.nameEn]);
  add('學分數', [ch.credits.trim() && String(Number(ch.credits))]);
  add('上課時間與教室', ch.slots.flatMap(s => [s.time.trim() && timeFull(normalizeTime(s.time) || s.time), s.room]));
  add('任課教師', [filled(ch.teachers).join('、')]);
  add('授課語言', [ch.lang]);
  add('人限', [ch.noCap ? '無人數限制' : ch.cap.trim() && `${Number(ch.cap)} 人`]);
  add('新生保留人數', [ch.reserve.trim() && `${Number(ch.reserve)} 人`]);
  add('限制條件', ch.limit.split('\n')); add('備註文字', ch.note.split('\n'));
  if (isGe(ch)) { add('通識對象', [geTargetText(ch.geTarget)]); add('通識類別', [ch.geCategory]); }
  for (const f of ['specialty', 'programs', 'required'] as const) add(FIELDS[f], [filled(ch[f]).join('、')]);
  return items;
}

/** 清單裡的課屬於哪些系所代碼 */
export const deptsOf = (courses: Course[]) => [...new Set(courses.map(c => deptOf(c.code)))];
