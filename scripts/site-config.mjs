// 網站設定，建置時代入（scripts/build-site.mjs）。環境變數可暫時覆寫，供本機測試。

/** 搜尋統計服務（worker/analytics）的網址；還沒部署時留空，上傳頁的「搜尋分析」會顯示尚未啟用 */
export const ANALYTICS_URL = process.env.NSS_ANALYTICS_URL ?? 'https://nthu-syllabus-analytics.philosophysis.workers.dev';

/** 搜尋頁是否記錄（2026-12-24 起開啟）。改成 false 就停止記錄，搜尋頁也不顯示熱門搜尋 */
export const RECORD_SEARCHES = process.env.NSS_RECORD_SEARCHES ? process.env.NSS_RECORD_SEARCHES === '1' : true;

/** 學校公開課程 JSON 的轉送服務（nthu-courses-excel 的 worker.js）：學校網站不允許其他網頁直接讀取。課程異動申請單用 */
export const COURSE_DATA_URL = process.env.NSS_COURSE_DATA_URL ?? 'https://nthu-courses-proxy.philosophysis.workers.dev/';
