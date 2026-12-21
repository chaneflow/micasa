/**
 * 小程序日间燕麦米与夜宴深色主题持久化及原生窗口同步工具
 * 切换主题时同步调用 wx.setNavigationBarColor 与 wx.setBackgroundColor 适配状态栏与下拉区。
 */
const THEME_STORAGE_KEY = 'micasa_theme_mode';

function getStoredThemeMode() {
  return wx.getStorageSync(THEME_STORAGE_KEY) || '';
}

function setStoredThemeMode(mode) {
  wx.setStorageSync(THEME_STORAGE_KEY, mode);
}

function resolveIsNight(mode) {
  const m = mode || 'light';
  if (m === 'night') return true;
  if (m === 'light') return false;
  try {
    const info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync();
    return info.theme === 'dark';
  } catch (e) {
    return false;
  }
}

function syncNativeChrome(isNight) {
  const bg = isNight ? '#1C1917' : '#F5F0E8';
  const front = isNight ? '#ffffff' : '#000000';
  try {
    wx.setNavigationBarColor({
      frontColor: front,
      backgroundColor: bg,
      animation: { duration: 200, timingFunc: 'easeOut' },
    });
  } catch (e) {}
  try {
    wx.setBackgroundColor({
      backgroundColor: bg,
      backgroundColorTop: bg,
      backgroundColorBottom: bg,
    });
  } catch (e) {}
}

module.exports = {
  getStoredThemeMode,
  setStoredThemeMode,
  resolveIsNight,
  syncNativeChrome,
};
