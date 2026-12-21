/**
 * 管理后台双主题配置（日间燕麦米与夜宴深色）
 * 严格遵循 micasa-PRD.md 5.9 色板，通过 Naive UI themeOverrides 与 html.theme-night 同步生效。
 */
import { ref, computed } from 'vue';
import { darkTheme } from 'naive-ui';

/** 日间燕麦米主题覆盖 */
export const lightThemeOverrides = {
  common: {
    primaryColor: '#A8644B',
    primaryColorHover: '#B5735A',
    primaryColorPressed: '#8F5440',
    primaryColorSuppl: '#A8644B',
    successColor: '#7F8F72',
    warningColor: '#C9A46C',
    errorColor: '#B98579',
    infoColor: '#7D8C9C',
    bodyColor: '#F5F0E8',
    cardColor: '#FDFBF7',
    modalColor: '#FDFBF7',
    popoverColor: '#FDFBF7',
    textColorBase: '#3B3431',
    textColor1: '#3B3431',
    textColor2: '#75695F',
    textColor3: '#B8AEA5',
    dividerColor: '#E8E0D5',
    borderColor: '#E8E0D5',
    borderRadius: '10px',
    fontFamily: 'PingFang SC, -apple-system, "Helvetica Neue", sans-serif',
  },
};

/** 夜宴深色主题覆盖 */
export const nightThemeOverrides = {
  common: {
    primaryColor: '#D08E72',
    primaryColorHover: '#DDA086',
    primaryColorPressed: '#B87A60',
    primaryColorSuppl: '#D08E72',
    successColor: '#A3B396',
    warningColor: '#D9B87F',
    errorColor: '#D4A195',
    infoColor: '#A3B2C2',
    bodyColor: '#1C1917',
    cardColor: '#262220',
    modalColor: '#262220',
    popoverColor: '#262220',
    textColorBase: '#EDE6DC',
    textColor1: '#EDE6DC',
    textColor2: '#A89D94',
    textColor3: '#6E645D',
    dividerColor: '#3A3431',
    borderColor: '#3A3431',
    borderRadius: '10px',
    fontFamily: 'PingFang SC, -apple-system, "Helvetica Neue", sans-serif',
  },
};

const STORAGE_KEY = 'micasa_admin_theme';
const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : 'light';
const isNight = ref(saved === 'night');

function applyHtmlTheme(night) {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('theme-night', night);
  }
}

applyHtmlTheme(isNight.value);

/** 全局响应式主题切换 Composable */
export function useAdminTheme() {
  const naiveTheme = computed(() => (isNight.value ? darkTheme : null));
  const themeOverrides = computed(() =>
    isNight.value ? nightThemeOverrides : lightThemeOverrides
  );

  function toggleTheme() {
    isNight.value = !isNight.value;
    localStorage.setItem(STORAGE_KEY, isNight.value ? 'night' : 'light');
    applyHtmlTheme(isNight.value);
  }

  return {
    isNight,
    naiveTheme,
    themeOverrides,
    toggleTheme,
  };
}
