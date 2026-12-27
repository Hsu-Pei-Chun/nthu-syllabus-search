// 給系所秘書用的課程異動申請單頁面（site/change-form.html）：不需登入，只有申請單工具，碰不到後台的上傳與統計。
// 內容和後台的「課程異動申請單」頁籤是同一個元件。
import { createChangeForm } from './admin-change.ts';

const $ = (id: string) => document.getElementById(id)!;
createChangeForm($('change'), $('change-sheet')).setVisible(true);
