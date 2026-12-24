// 搜尋關鍵字存進統計之前的清理。瀏覽器送出前、Worker 收到後各做一次（Worker 不信任瀏覽器送來的內容）。

export const MAX_KEYWORD_LENGTH = 40;

/** 整理成統計用的關鍵字；像是個人資料（email、學號、身分證字號、電話）、網址或太長的內容回傳空字串，不列入統計 */
export function cleanKeyword(raw: string): string {
  const k = String(raw ?? '').normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!k || [...k].length > MAX_KEYWORD_LENGTH) return '';
  if (/@|:\/\/|\bwww\./i.test(k)) return '';
  // 連續 7 碼以上的數字：學號、身分證字號、電話。科號最多連續 6 碼（例如 11520CS 135501），不受影響
  if (/\d{7,}/.test(k.replace(/[\s().+-]/g, ''))) return '';
  return k;
}
