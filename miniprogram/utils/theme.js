/**
 * 小程序多胶片复古色系与日/夜宴主题工具
 * 色系元数据来自 design/tokens.json 生成的 ./palettes.js，历史别名（如 portra -> pro400h）自动平滑迁移。
 * 切换主题或色系时同步调用 wx.setNavigationBarColor 与 wx.setBackgroundColor 适配状态栏与下拉区。
 */
const { DEFAULT_PALETTE, LEGACY_ALIASES, FILM_PALETTES } = require('./palettes.js');

const THEME_STORAGE_KEY = 'micasa_theme_mode';
const PALETTE_STORAGE_KEY = 'micasa_film_palette';

const PALETTE_MAP = FILM_PALETTES.reduce((acc, item) => {
  acc[item.key] = item;
  return acc;
}, {});

function normalizePalette(palette) {
  const mapped = LEGACY_ALIASES[palette] || palette;
  return PALETTE_MAP[mapped] ? mapped : DEFAULT_PALETTE;
}

function getStoredThemeMode() {
  return wx.getStorageSync(THEME_STORAGE_KEY) || '';
}

function setStoredThemeMode(mode) {
  wx.setStorageSync(THEME_STORAGE_KEY, mode);
}

function getStoredPalette() {
  return normalizePalette(wx.getStorageSync(PALETTE_STORAGE_KEY) || 'fuji');
}

function setStoredPalette(palette) {
  wx.setStorageSync(PALETTE_STORAGE_KEY, normalizePalette(palette));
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

function getPageBgColor(isNight, palette) {
  const cfg = PALETTE_MAP[normalizePalette(palette || getStoredPalette())];
  return isNight ? cfg.nightBg : cfg.dayBg;
}

function buildThemeClass(isNight, palette) {
  const p = normalizePalette(palette || getStoredPalette());
  return isNight ? `palette-${p} theme-night` : `palette-${p}`;
}

function syncNativeChrome(isNight, palette) {
  const bg = getPageBgColor(isNight, palette);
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
  FILM_PALETTES,
  normalizePalette,
  getStoredThemeMode,
  setStoredThemeMode,
  getStoredPalette,
  setStoredPalette,
  resolveIsNight,
  getPageBgColor,
  buildThemeClass,
  syncNativeChrome,
};
