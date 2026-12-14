// 課務組提供的歷年開課資料（Excel，一列一個「科號＋教師」）。沒有上課時間與課綱內容，
// 但有學分、授課語言、大學部／研究所、開課系所與學院全名，用來補齊歷年開課紀錄與篩選條件。
// 欄位依標題列尋找（C_KEY、課程名稱／課名、Credit／學分、授課語言、教師、Program Level、（開課）系所全名…），順序不拘。
// 115 學年度起的新版 Excel 另有上課時間、AIA、X-Class、遠距課、通識相關課（中、英各一欄）、擋修等欄位。

export type OfferingRow = {
  code: string; name: string; nameEn: string; credits: string;
  /** 「中」或「英」，與簡述 Excel 的語言欄一致 */
  lang: string;
  /** U：大學部，G：研究所，空字串：未知 */
  level: string;
  /** 多位教師以逗號分隔（Excel 中同一科號每位教師一列） */
  teacher: string;
  /** 與 teacher 順序一一對應的英文名（Instructor 欄）；Excel 沒有這欄時不列 */
  teacherEn?: string[];
  /** 上課時間代碼（例如 W2W3W4；多組以逗號分隔）。115 起的新版 Excel 才有，舊版不列 */
  time?: string;
  /** X-Class 課程 */
  xclass?: true;
  /** AIA 課程（「NOTE:AIA Course」欄，例如「TAICA (AIA course)」） */
  aia?: true;
  /** 遠距課型態（去掉「遠距課:」前綴），例如「面授+同步」；remoteEn 為英文版 */
  remote?: string;
  remoteEn?: string;
  /** 通識相關課類別原文，例如「*7:選修通識(人文學領域)」；舊版是中英混寫「*7:人文歷史類 Humane Studies、Historical Studies」 */
  ge?: string;
  /** 英文的通識相關課類別原文（新版 Excel 另一欄），例如「*7:Elective GE course (Humanities)」 */
  geEn?: string;
  /** 擋修條件（只有中文），已整理成易讀格式（見 prereqText） */
  prereq?: string;
};
export type DeptInfo = { zh: string; en: string; college: string; collegeEn: string };

const COLUMNS = {
  code: /^C_KEY$/i,
  name: /^(課程名稱|課名)$/,
  nameEn: /^C_NAME_EN$/i,
  credits: /^(Credit|學分)$/i,
  lang: /^授課語言$/,
  teacher: /^教師$/,
  teacherEn: /^(Instructor|TEA_NAME_EN|教師英文名?)$/i,
  level: /^Program Level$/i,
  dept: /^(系所代碼|開課代碼)$/,
  deptZh: /^(開課)?系所全名$/,
  collegeZh: /^(開課學院全名|院全名)$/,
  time: /^上課時間$/,
  xclass: /^NOTE\s*:\s*X-Class$/i,
  aia: /^NOTE\s*:\s*AIA\b/i,
  remote: /^備註\s*:\s*遠距課$/,
  remoteEn: /^Note\s*:\s*Distance Learning$/i,
  ge: /^(備註\s*:\s*)?通識相關課/,
  geEn: /^(New\s*:\s*)?General Education\s*[–—-]\s*Related Courses$/i,
  prereq: /^是否有擋修$/,
  deptEn: /^Offering Department$/i,
  collegeEn: /^Offering College$/i,
} as const;
type Col = keyof typeof COLUMNS;

/**
 * 擋修欄原文是一長串沒有分隔的文字，例如
 * 「擋修對象 : 全校   先修科目 : 排球一-成績需C-以上排球二-成績需C-以上上述條件一定要有，則不擋修。」
 * 整理成「擋修對象：全校；先修科目：排球一-成績需C-以上、排球二-成績需C-以上；上述條件一定要有，則不擋修。」
 */
export function prereqText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
    .replace(/擋修對象\s*:\s*/, '擋修對象：')
    .replace(/\s*先修科目\s*:\s*/, '；先修科目：')
    .replace(/以上(?=[^；，。、]|$)(?!上述)/g, '以上、')
    .replace(/([^：、，；且])(曾修|未修過)/g, '$1、$2')
    .replace(/[、]?上述條件/g, '；上述條件')
    .replace(/、$/, '');
}

const remoteOf = (v: string) => v.replace(/^(遠距課|Distance Learning)\s*:\s*/i, '').replace(/＋/g, '+').replace(/\s+/g, ' ').trim()
  .replace(/\bAsyn\b/g, 'Async'); // 108 學年度有幾筆拼成 Asyn

/** 標題列同時有 C_KEY 與「開課系所全名」才是歷年開課資料 */
export function isOfferingSheet(rows: string[][]): boolean {
  return rows.slice(0, 5).some(r => r?.some(c => COLUMNS.code.test((c ?? '').trim())) && r.some(c => COLUMNS.deptZh.test((c ?? '').trim())));
}

const langOf = (v: string) => (/英|english/i.test(v) ? '英' : /中|chinese/i.test(v) ? '中' : v.trim());
const levelOf = (v: string) => (/大學|undergrad/i.test(v) ? 'U' : /研究|graduate/i.test(v) ? 'G' : '');

export function parseOfferingRows(rows: string[][]): { offerings: OfferingRow[]; depts: Record<string, DeptInfo> } {
  const headerAt = rows.findIndex(r => r?.some(c => COLUMNS.code.test((c ?? '').trim())));
  if (headerAt < 0) throw new Error('Excel 裡找不到「C_KEY」欄，這不是歷年開課資料');
  const header = rows[headerAt].map(c => (c ?? '').trim());
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, re]) => [k, header.findIndex(h => re.test(h))])) as Record<Col, number>;
  for (const k of ['name', 'teacher'] as const) if (col[k] < 0) throw new Error(`Excel 裡找不到「${k === 'name' ? '課程名稱' : '教師'}」欄`);

  const byCode = new Map<string, OfferingRow & { teachers: string[]; ens: string[] }>();
  const depts: Record<string, DeptInfo> = {};
  for (const row of rows.slice(headerAt + 1)) {
    if (!row) continue;
    const get = (k: Col) => (col[k] >= 0 ? (row[col[k]] ?? '').trim() : '');
    const code = (row[col.code] ?? '').replace(/ /g, ' ').trimEnd(); // 科號內的補位空格要保留
    if (!/^\d{5}[A-Z]/i.test(code)) continue;
    const teacher = get('teacher');
    const en = get('teacherEn').replace(/^#.*/, '').replace(/\s+/g, ' ');
    const prev = byCode.get(code);
    const extra: Partial<OfferingRow> = {};
    if (get('time')) extra.time = get('time').replace(/\s+/g, '');
    if (/x-class/i.test(get('xclass'))) extra.xclass = true;
    if (/aia/i.test(get('aia'))) extra.aia = true;
    if (get('remote')) extra.remote = remoteOf(get('remote'));
    if (get('remoteEn')) extra.remoteEn = remoteOf(get('remoteEn'));
    if (get('ge')) extra.ge = get('ge').replace(/\s+/g, ' ');
    if (get('geEn')) extra.geEn = get('geEn').replace(/\s+/g, ' ');
    if (get('prereq')) extra.prereq = prereqText(get('prereq'));
    if (prev) {
      if (teacher && !prev.teachers.includes(teacher)) { prev.teachers.push(teacher); prev.ens.push(en); }
      for (const [k, v] of Object.entries(extra)) if (!(k in prev)) (prev as Record<string, unknown>)[k] = v;
      continue;
    }
    byCode.set(code, {
      code, name: get('name').replace(/\s+/g, ' '), nameEn: get('nameEn').replace(/\s+/g, ' '),
      credits: get('credits'), lang: langOf(get('lang')), level: levelOf(get('level')),
      teacher: '', teachers: teacher ? [teacher] : [], ens: teacher ? [en] : [],
      ...extra,
    });
    const dept = (get('dept') || code.slice(5, 9)).trim();
    if (dept && !depts[dept] && get('deptZh')) {
      depts[dept] = { zh: get('deptZh'), en: get('deptEn'), college: get('collegeZh'), collegeEn: get('collegeEn') };
    }
  }
  const offerings = [...byCode.values()]
    .map(({ teachers, ens, time, xclass, aia, remote, remoteEn, ge, geEn, prereq, ...o }) => ({
      ...o, teacher: teachers.join(','), ...(ens.some(Boolean) ? { teacherEn: ens } : {}),
      ...(time ? { time } : {}), ...(xclass ? { xclass } : {}), ...(aia ? { aia } : {}), ...(remote ? { remote } : {}), ...(remoteEn ? { remoteEn } : {}),
      ...(ge ? { ge } : {}), ...(geEn ? { geEn } : {}), ...(prereq ? { prereq } : {}),
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return { offerings, depts };
}
