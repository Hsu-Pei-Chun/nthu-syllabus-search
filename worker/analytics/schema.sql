-- 搜尋統計資料庫（Cloudflare D1）。只存「哪一天、哪個項目、幾次」，沒有逐筆紀錄，也沒有 IP、裝置或使用者識別碼。
CREATE TABLE IF NOT EXISTS counts (
  kind TEXT NOT NULL,                 -- 項目種類，見 index.js 的 KIND
  day  TEXT NOT NULL,                 -- 台灣日期 YYYY-MM-DD
  key  TEXT NOT NULL COLLATE NOCASE,  -- 關鍵字、課程或條件；總次數為空字串。不分大小寫合併
  n    INTEGER NOT NULL,
  PRIMARY KEY (kind, day, key)
) WITHOUT ROWID;
-- 管理者設為不公開的熱門關鍵字
CREATE TABLE IF NOT EXISTS hidden (
  word TEXT NOT NULL COLLATE NOCASE PRIMARY KEY
) WITHOUT ROWID;
-- popular_on（是否在搜尋頁公開熱門搜尋）、popular（算好的熱門搜尋，每小時更新）
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT NOT NULL PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
