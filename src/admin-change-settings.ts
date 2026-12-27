// 後台「課程異動申請單」頁籤最上方的設定：各選課階段的時間異動期限與選課起訖時間。
// 只有後台會放這一塊，給秘書的頁面沒有。讀寫由 src/admin.ts 提供，資料格式在 src/change-settings.ts。
import * as ui from './admin-ui.ts';
import { semesterLabel } from './semester.ts';
import { attachDatePickers } from './date-picker.ts';
import { PHASES, emptySettings, missingPeriods, validateSettings, type ChangeSettings, type PhaseId, type PhaseSetting } from './change-settings.ts';

/** save 存檔後回傳補上時間與帳號的設定 */
export type SettingsStore = { read: () => Promise<ChangeSettings | null>; save: (s: ChangeSettings) => Promise<ChangeSettings> };

/** 在 host 畫出設定表單；onSaved 讓同一頁的申請單立刻改用新設定 */
export function mountSettings(host: HTMLElement, semester: string, stored: ChangeSettings, store: SettingsStore, onSaved: (s: ChangeSettings) => void, when: (iso: string) => string): void {
  const outdated = !!stored.semester && stored.semester !== semester;
  let draft = structuredClone(stored.semester === semester ? stored : emptySettings(semester));
  const savedText = (s: ChangeSettings) => (s.updatedAt ? `上次儲存：${when(s.updatedAt)}${s.updatedBy ? `，${s.updatedBy}` : ''}` : '尚未設定');

  const cell = (id: PhaseId, key: keyof PhaseSetting, label: string, o: Parameters<typeof ui.dateInput>[1]) =>
    ui.dateField(label, `set-${id}-${key}`, ui.dateInput(draft.phases[id][key], o, { id: `set-${id}-${key}`, 'data-phase': id, 'data-key': key }));
  const missingHtml = () => { const m = missingPeriods(draft); return m.length ? ui.warning(`${m.join('、')}還沒填選課開始和結束`, '這段期間異動人限時，不會出現警語。') : ''; };
  host.innerHTML = `<section class="panel"><h2>時間異動期限（${ui.esc(semesterLabel(semester))}）</h2>
    ${ui.hint('存檔後，秘書選擇異動上課時間時會看到這些期限，超過期限仍可申請。約 2 到 3 分鐘後生效。')}
    ${outdated ? ui.warning(`目前的設定是${semesterLabel(stored.semester)}的`, '課程資料已換到新學期，舊的期限不會再顯示，請填寫新的期限。') : ''}
    <div data-missing>${missingHtml()}</div>
    ${PHASES.map(p => `<div class="phase" role="group" aria-label="${p.label}"><b>${p.label}</b>${cell(p.id, 'deadline', '時間異動期限', { time: 'optional' })}${
      cell(p.id, 'start', '選課開始', { time: 'required', defaultTime: '00:00' })}${cell(p.id, 'end', '選課結束', { time: 'required', defaultTime: '23:59' })}</div>`).join('')}
    <div data-msg aria-live="polite"></div>
    ${ui.actions(ui.button('儲存期限', { action: 'settings-save' }))}
    <p class="hint" data-saved>${ui.esc(savedText(outdated ? emptySettings() : stored))}</p></section>`;

  attachDatePickers(host);
  const msg = host.querySelector<HTMLElement>('[data-msg]')!, saveButton = host.querySelector<HTMLButtonElement>('[data-action="settings-save"]')!;
  host.oninput = ev => {
    const { phase, key } = (ev.target as HTMLElement).dataset;
    if (!phase || !key) return;
    draft.phases[phase as PhaseId][key as keyof PhaseSetting] = (ev.target as HTMLInputElement).value;
    host.querySelector('[data-missing]')!.innerHTML = missingHtml();
    msg.innerHTML = '';
  };
  saveButton.onclick = async () => {
    const wrong = validateSettings(draft);
    if (wrong.length) { msg.innerHTML = ui.problems('請先修正', wrong); return; }
    saveButton.disabled = true;
    msg.innerHTML = ui.progressBar();
    try {
      const saved = await store.save(draft);
      draft = structuredClone(saved);
      msg.innerHTML = ui.message('已儲存。秘書的頁面約 2 到 3 分鐘後更新。', 'done');
      host.querySelector('[data-saved]')!.textContent = savedText(saved);
      onSaved(saved);
    } catch (e) {
      msg.innerHTML = ui.message(`儲存失敗：${e instanceof TypeError ? '連不到上傳服務，請稍後再試。' : e instanceof Error ? e.message : String(e)}`, 'error');
    }
    saveButton.disabled = false;
  };
}
