/**
 * 小程序多胶片复古色系（富士经典负片 / 柯达金 200 / 日式海风胶片）与日/夜宴主题工具
 * 切换主题或色系时同步调用 wx.setNavigationBarColor 与 wx.setBackgroundColor 适配状态栏与下拉区。
 */
const THEME_STORAGE_KEY = 'micasa_theme_mode';
const PALETTE_STORAGE_KEY = 'micasa_film_palette';

const FILM_PALETTES = [
  {
    key: 'fuji',
    label: '富士经典负片',
    desc: '复古松青',
    swatch: '#467A6E',
    dayBg: '#F9F7F2',
    nightBg: '#181C1B',
    dayAccent: '#467A6E',
    nightAccent: '#76ADA1',
  },
  {
    key: 'kodak',
    label: '柯达金 200',
    desc: '暖阳琥珀',
    swatch: '#9E6828',
    dayBg: '#FAF7F1',
    nightBg: '#1C1916',
    dayAccent: '#9E6828',
    nightAccent: '#DDA25B',
  },
  {
    key: 'portra',
    label: '日式海风胶片',
    desc: '克制胶片蓝',
    swatch: '#527896',
    dayBg: '#F8F8F5',
    nightBg: '#181C20',
    dayAccent: '#527896',
    nightAccent: '#82A6C4',
  },
];

const PALETTE_MAP = FILM_PALETTES.reduce((acc, item) => {
  acc[item.key] = item;
  return acc;
}, {});

function normalizePalette(palette) {
  return PALETTE_MAP[palette] ? palette : 'fuji';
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
