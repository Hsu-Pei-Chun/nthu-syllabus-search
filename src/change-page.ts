// 給系所秘書用的課程異動申請單頁面（site/change-form.html）：不需登入，只有申請單工具，碰不到後台的上傳與統計。
// 內容和後台的「課程異動申請單」頁籤是同一個元件。
import { createChangeForm } from './admin-change.ts';
import { COMBO_CSS } from './widget-style.ts';

const $ = (id: string) => document.getElementById(id)!;
const style = document.createElement('style');
style.textContent = COMBO_CSS; // 輸入建議清單和下拉選單共用樣式
document.head.append(style);
createChangeForm($('change'), $('change-sheet')).setVisible(true);
