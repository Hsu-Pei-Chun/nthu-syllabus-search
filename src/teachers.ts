// 教師英文名。資料裡的教師一律只存中文名（多位以逗號分隔），英文名另存對照表，顯示時再補上，
// 讓同一位老師在每個學期都一致。英文名的來源（可信度由高到低）：
//   1. 課務組歷年開課資料 Excel 的 Instructor 欄：一列一位教師，中英文一一對應
//   2. 簡述 Excel 的「教師英文名」欄：同一科號多位教師擠在一格，英文名順序與中文不一定相同
//   3. 課綱總表的教師欄「中文名 英文名」：只有主授教師，且只有少數老師有填
// 同名不同人（例：兩位「陳國華」）：全校對照表取最常見的英文名，個別科號的英文名不同時另記在 byCode。

export type TeacherNames = {
  /** 中文名 → 英文名 */
  teacherEn?: Record<string, string>;
  /** 個別科號的例外：科號 → 中文名 → 英文名 */
  teacherEnAt?: Record<string, Record<string, string>>;
};

/** 課綱總表的教師欄是「中文名 英文名」（例：焦傳金 Chiao Chuan-Chin），拆成中文名與英文名；不是這種格式時 en 為空 */
export function splitTeacher(s: string): { zh: string; en: string } {
  const m = s.trim().match(/^(\p{Script=Han}[\p{Script=Han}·．‧]*)\s+(.*[A-Za-z].*)$/u);
  return m ? { zh: m[1], en: m[2].trim() } : { zh: s.trim(), en: '' };
}

export const splitZh = (s: string) => s.split(/\s*[,，、;；]\s*/).map(x => x.trim()).filter(Boolean);

/**
 * 簡述 Excel 一格裡的多個英文名。英文名本身常是「姓, 名」（CHOU, HSIU-CHUAN），
 * 有分號時以分號分隔；沒有分號時，以逗號切開後把「全大寫單字的姓」與後面的名接回去。
 */
export function splitEn(s: string): string[] {
  const v = s.trim();
  if (!v || /^#/.test(v)) return [];
  if (v.includes(';')) return v.split(/\s*;\s*/).map(x => x.trim()).filter(Boolean);
  const parts = v.split(/\s*,\s*/).map(x => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (i + 1 < parts.length && /^[A-Z][A-Z'-]*$/.test(parts[i])) { out.push(`${parts[i]}, ${parts[i + 1]}`); i++; }
    else out.push(parts[i]);
  }
  return out;
}

/** 不是真正教師姓名的佔位字（聘任中），不配英文名 */
export const isPlaceholder = (zh: string) => /^聘任中$/.test(zh.trim());

/** 比較英文名是否為同一人：只看字母（大小寫、標點、空白不計） */
const norm = (en: string) => en.toUpperCase().replace(/[^A-Z]/g, '');

/** 一筆教師資料：某科號的中文名與英文名；aligned 表示兩邊順序一一對應 */
export type TeacherEvidence = { code: string; zh: string[]; en: string[]; aligned: boolean; level: 1 | 2 | 3 };

export function resolveTeacherNames(list: TeacherEvidence[]): Required<TeacherNames> {
  // 每個來源層級各自計票，全校對照表取最高層級裡票數最多的英文名
  const votes = new Map<string, Map<number, Map<string, number>>>();
  const vote = (zh: string, en: string, level: number) => {
    if (!zh || !en || isPlaceholder(zh) || /[\p{Script=Han}]/u.test(en)) return;
    const byLevel = votes.get(zh) ?? new Map<number, Map<string, number>>();
    votes.set(zh, byLevel);
    const m = byLevel.get(level) ?? new Map<string, number>();
    byLevel.set(level, m);
    m.set(en, (m.get(en) ?? 0) + 1);
  };
  const global: Record<string, string> = {};
  const settle = () => {
    for (const [zh, byLevel] of votes) {
      const best = Math.min(...byLevel.keys());
      global[zh] = [...byLevel.get(best)!].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    }
  };
  /** 一筆資料能確定的配對（中文名 → 英文名） */
  const pairsOf = (e: TeacherEvidence): [string, string][] => {
    if (e.aligned) return e.zh.map((z, i) => [z, e.en[i] ?? ''] as [string, string]).filter(p => p[1]);
    if (e.zh.length === 1 && e.en.length === 1) return [[e.zh[0], e.en[0]]];
    if (e.zh.length !== e.en.length || e.zh.length < 2) return [];
    // 刪去法：已知英文名的老師配掉之後，只剩一位時配給他
    const left = new Set(e.en.map(norm));
    const out: [string, string][] = [];
    const unknown: string[] = [];
    for (const z of e.zh) {
      const g = global[z];
      if (g && left.has(norm(g))) { left.delete(norm(g)); out.push([z, e.en.find(x => norm(x) === norm(g))!]); } else unknown.push(z);
    }
    if (unknown.length === 1 && left.size === 1) out.push([unknown[0], e.en.find(x => left.has(norm(x)))!]);
    return out;
  };
  for (const e of list) if (e.aligned || e.zh.length === 1) for (const [z, en] of pairsOf(e)) vote(z, en, e.level);
  settle();
  for (let pass = 0; pass < 3; pass++) {
    for (const e of list) if (!e.aligned && e.zh.length > 1) for (const [z, en] of pairsOf(e)) vote(z, en, e.level);
    settle();
  }
  // 個別科號：只看開課資料與簡述（課綱的英文名寫法較隨意），和全校對照表不是同一人時另記
  const at: Record<string, Record<string, string>> = {};
  for (const e of list) {
    if (e.level === 3) continue;
    for (const [z, en] of pairsOf(e)) {
      if (norm(en) !== norm(global[z] ?? '')) (at[e.code] ??= {})[z] = en;
    }
  }
  const sorted = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort((a, b) => a[0].localeCompare(b[0])));
  return { teacherEn: sorted(global), teacherEnAt: sorted(at) };
}

/**
 * 一次開課的教師（中文名，多位以逗號分隔）補上英文名，多位以「、」分隔。
 * 例：「焦傳金,黃貞祥」→「焦傳金 CHIAO, CHUAN-CHIN、黃貞祥 NG, CHEN SIANG」
 */
export function teacherText(teacher: string, names: TeacherNames = {}, code = ''): string {
  const at = (code && names.teacherEnAt?.[code]) || {};
  return splitZh(teacher).map(n => {
    // 課務組要求：聘任中一律不顯示英文名；個別科號記為空字串（該次開課資料沒有英文名）時也不顯示
    const en = isPlaceholder(n) ? '' : n in at ? at[n] : names.teacherEn?.[n];
    return en ? `${n} ${en}` : n;
  }).join('、');
}
