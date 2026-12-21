/**
 * 小程序安全日期格式化工具
 * 强制先将连字符替换为斜杠（.replace(/-/g, '/')），避免 iOS WebView 构造 Date 报 Invalid Date。
 */
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function safeParseDate(str) {
  if (!str) return null;
  // iOS 不支持 YYYY-MM-DD 直接构造 Date，必须先替换为 /
  const normalized = String(str).replace(/-/g, '/').replace('T', ' ').replace(/\.\d+Z$/, '');
  const d = new Date(normalized);
  return isNaN(d.getTime()) ? null : d;
}

function formatDisplayDate(eventDate) {
  if (!eventDate) return { md: '--.--', weekday: '' };
  const d = safeParseDate(eventDate);
  if (!d) return { md: eventDate, weekday: '' };
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return {
    md: `${mm}.${dd}`,
    weekday: WEEKDAYS[d.getDay()],
  };
}

function formatClock(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) {
    const fallback = safeParseDate(isoStr);
    if (!fallback) return '';
    return `${String(fallback.getHours()).padStart(2, '0')}:${String(fallback.getMinutes()).padStart(2, '0')}`;
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 按本地时区格式化为 YYYY-MM-DD，避免 UTC 偏移导致凌晨日期错位 */
function formatYmd(date) {
  const d = date instanceof Date ? date : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 计算本地日期偏移 N 天后的 YYYY-MM-DD */
function getOffsetYmd(days) {
  const d = new Date();
  d.setDate(d.getDate() + (Number(days) || 0));
  return formatYmd(d);
}

/** 计算最近一个周六的本地日期（若今天是周六则返回今天，周日返回今天） */
function getWeekendYmd() {
  const d = new Date();
  const wd = d.getDay();
  if (wd === 0 || wd === 6) return formatYmd(d);
  d.setDate(d.getDate() + (6 - wd));
  return formatYmd(d);
}

module.exports = {
  safeParseDate,
  formatDisplayDate,
  formatClock,
  formatYmd,
  getOffsetYmd,
  getWeekendYmd,
};
