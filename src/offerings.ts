// 課務組提供的歷年開課資料（Excel，一列一個「科號＋教師」）。沒有上課時間與課綱內容，
// 但有學分、授課語言、大學部／研究所、開課系所與學院全名，用來補齊歷年開課紀錄與篩選條件。
// 欄位依標題列尋找（C_KEY、課程名稱、Credit、授課語言、教師、Program Level、開課系所全名…），順序不拘。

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
};
export type DeptInfo = { zh: string; en: string; college: string; collegeEn: string };

const COLUMNS = {
  code: /^C_KEY$/i,
  name: /^課程名稱$/,
  nameEn: /^C_NAME_EN$/i,
  credits: /^Credit$/i,
  lang: /^授課語言$/,
  teacher: /^教師$/,
  teacherEn: /^(Instructor|TEA_NAME_EN|教師英文名?)$/i,
  level: /^Program Level$/i,
  dept: /^系所代碼$/,
  deptZh: /^開課系所全名$/,
  collegeZh: /^開課學院全名$/,
  deptEn: /^Offering Department$/i,
  collegeEn: /^Offering College$/i,
} as const;
type Col = keyof typeof COLUMNS;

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
    if (prev) { if (teacher && !prev.teachers.includes(teacher)) { prev.teachers.push(teacher); prev.ens.push(en); } continue; }
    byCode.set(code, {
      code, name: get('name').replace(/\s+/g, ' '), nameEn: get('nameEn').replace(/\s+/g, ' '),
      credits: get('credits'), lang: langOf(get('lang')), level: levelOf(get('level')),
      teacher: '', teachers: teacher ? [teacher] : [], ens: teacher ? [en] : [],
    });
    const dept = (get('dept') || code.slice(5, 9)).trim();
    if (dept && !depts[dept] && get('deptZh')) {
      depts[dept] = { zh: get('deptZh'), en: get('deptEn'), college: get('collegeZh'), collegeEn: get('collegeEn') };
    }
  }
  const offerings = [...byCode.values()]
    .map(({ teachers, ens, ...o }) => ({ ...o, teacher: teachers.join(','), ...(ens.some(Boolean) ? { teacherEn: ens } : {}) }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return { offerings, depts };
}
