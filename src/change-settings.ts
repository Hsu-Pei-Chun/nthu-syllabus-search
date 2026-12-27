// 課程異動申請單的管理者設定：各選課階段的時間異動期限與選課起訖時間。
// 後台存成 uploads/change-form.json，建置時複製到 site/data/change-settings.json 給申請單頁面讀。只有純函式。

/** 後台存檔的位置（worker/upload-worker.js 只准寫這個檔名） */
export const SETTINGS_PATH = 'uploads/change-form.json';
/** 發布後的位置，見 scripts/build-site.mjs */
export const SETTINGS_URL = 'data/change-settings.json';

/** period：要不要設定選課起訖時間（異動人限的警示只看第 1 到 3 次選課） */
export const PHASES = [
  { id: 'p1', label: '第1次選課', period: true },
  { id: 'p2', label: '第2次選課', period: true },
  { id: 'p3', label: '第3次選課', period: true },
  { id: 'add', label: '加退選', period: false },
] as const;
export type PhaseId = (typeof PHASES)[number]['id'];
/** deadline 是照原文顯示的文字；start、end 是台灣時間 YYYY-MM-DDTHH:mm */
export type PhaseSetting = { deadline: string; start: string; end: string };
export type ChangeSettings = { semester: string; phases: Record<PhaseId, PhaseSetting>; updatedAt: string; updatedBy: string };

export const emptySettings = (semester = ''): ChangeSettings => ({
  semester, updatedAt: '', updatedBy: '',
  phases: Object.fromEntries(PHASES.map(p => [p.id, { deadline: '', start: '', end: '' }])) as ChangeSettings['phases'],
});

/** 讀設定檔；缺欄位時補空白，檔案不存在或格式不對時等於沒有設定 */
export function parseSettings(raw: unknown): ChangeSettings {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const src = (raw && typeof raw === 'object' ? raw : {}) as { semester?: unknown; updatedAt?: unknown; updatedBy?: unknown; phases?: Record<string, Partial<PhaseSetting> | undefined> };
  const out = emptySettings(text(src.semester));
  out.updatedAt = text(src.updatedAt);
  out.updatedBy = text(src.updatedBy);
  for (const p of PHASES) {
    const from = src.phases?.[p.id];
    out.phases[p.id] = { deadline: text(from?.deadline), start: p.period ? text(from?.start) : '', end: p.period ? text(from?.end) : '' };
  }
  return out;
}

export function validateSettings(s: ChangeSettings): string[] {
  const out: string[] = [];
  for (const p of PHASES) {
    const { start, end } = s.phases[p.id];
    if (!!start !== !!end) out.push(`${p.label}的選課開始和結束要一起填。`);
    else if (start && start >= end) out.push(`${p.label}的選課結束要晚於開始。`);
  }
  return out;
}

/** 要顯示的期限；設定的學期和課程資料不同時（換學期後還沒更新）不顯示，避免看到上學期的日期 */
export const deadlinesFor = (s: ChangeSettings, semester: string): [label: string, deadline: string][] =>
  (s.semester === semester ? PHASES.filter(p => s.phases[p.id].deadline).map(p => [p.label, s.phases[p.id].deadline] as [string, string]) : []);

/** 現在（台灣時間 YYYY-MM-DDTHH:mm）是第幾次選課期間；不在期間內回傳空字串 */
export const electionPhase = (s: ChangeSettings, semester: string, now: string): string =>
  (s.semester === semester ? PHASES.find(p => { const { start, end } = s.phases[p.id]; return !!start && start <= now && now <= end; })?.label ?? '' : '');
