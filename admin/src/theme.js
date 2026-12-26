/**
 * 管理后台多胶片复古色系（富士经典负片 / 柯达金 200 / 日式海风胶片）与日/夜宴双态配置
 * 通过 Naive UI themeOverrides 与 html.palette-* / html.theme-night 类名同步生效。
 */
import { ref, computed } from 'vue';
import { darkTheme } from 'naive-ui';

export const FILM_PALETTES = [
  { key: 'fuji', label: '富士', fullLabel: '富士经典负片', swatch: '#467A6E' },
  { key: 'kodak', label: '柯达', fullLabel: '柯达金 200', swatch: '#C5863C' },
  { key: 'portra', label: '海风', fullLabel: '日式海风胶片', swatch: '#527896' },
];

const COMMON_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Rounded", "PingFang SC", "Helvetica Neue", sans-serif';

const LIGHT_OVERRIDES_MAP = {
  fuji: {
    common: {
      primaryColor: '#467A6E',
      primaryColorHover: '#538B7E',
      primaryColorPressed: '#3B6A5F',
      primaryColorSuppl: '#467A6E',
      successColor: '#598E80',
      warningColor: '#C5863C',
      errorColor: '#C26D5B',
      infoColor: '#527896',
      bodyColor: '#F9F7F2',
      cardColor: '#FFFFFF',
      modalColor: '#FFFFFF',
      popoverColor: '#FFFFFF',
      textColorBase: '#333531',
      textColor1: '#333531',
      textColor2: '#757670',
      textColor3: '#A6A59D',
      dividerColor: '#EAE6DD',
      borderColor: '#E6E2D8',
      borderRadius: '14px',
      fontFamily: COMMON_FONT,
    },
  },
  kodak: {
    common: {
      primaryColor: '#C5863C',
      primaryColorHover: '#D1944A',
      primaryColorPressed: '#A26A27',
      primaryColorSuppl: '#C5863C',
      successColor: '#598E80',
      warningColor: '#C5863C',
      errorColor: '#C26D5B',
      infoColor: '#527896',
      bodyColor: '#FAF7F1',
      cardColor: '#FFFFFF',
      modalColor: '#FFFFFF',
      popoverColor: '#FFFFFF',
      textColorBase: '#3B3128',
      textColor1: '#3B3128',
      textColor2: '#7E7163',
      textColor3: '#AEA294',
      dividerColor: '#ECE5D9',
      borderColor: '#E7DFD2',
      borderRadius: '14px',
      fontFamily: COMMON_FONT,
    },
  },
  portra: {
    common: {
      primaryColor: '#527896',
      primaryColorHover: '#6188A6',
      primaryColorPressed: '#41637E',
      primaryColorSuppl: '#527896',
      successColor: '#598E80',
      warningColor: '#C5863C',
      errorColor: '#C26D5B',
      infoColor: '#527896',
      bodyColor: '#F8F8F5',
      cardColor: '#FFFFFF',
      modalColor: '#FFFFFF',
      popoverColor: '#FFFFFF',
      textColorBase: '#2E363E',
      textColor1: '#2E363E',
      textColor2: '#707B85',
      textColor3: '#A1AAB2',
      dividerColor: '#E6E9EC',
      borderColor: '#E2E6EA',
      borderRadius: '14px',
      fontFamily: COMMON_FONT,
    },
  },
};

const NIGHT_OVERRIDES_MAP = {
  fuji: {
    common: {
      primaryColor: '#76ADA1',
      primaryColorHover: '#88BDB1',
      primaryColorPressed: '#61968A',
      primaryColorSuppl: '#76ADA1',
      successColor: '#84B8AA',
      warningColor: '#DDA25B',
      errorColor: '#D98B7A',
      infoColor: '#82A6C4',
      bodyColor: '#181C1B',
      cardColor: '#222726',
      modalColor: '#222726',
      popoverColor: '#222726',
      textColorBase: '#ECEAE4',
      textColor1: '#ECEAE4',
      textColor2: '#A6ACA8',
      textColor3: '#6E7672',
      dividerColor: '#313836',
      borderColor: '#313836',
      borderRadius: '14px',
      fontFamily: COMMON_FONT,
    },
  },
  kodak: {
    common: {
      primaryColor: '#DDA25B',
      primaryColorHover: '#E7B170',
      primaryColorPressed: '#C78B44',
      primaryColorSuppl: '#DDA25B',
      successColor: '#84B8AA',
      warningColor: '#DDA25B',
      errorColor: '#D98B7A',
      infoColor: '#82A6C4',
      bodyColor: '#1C1916',
      cardColor: '#26221E',
      modalColor: '#26221E',
      popoverColor: '#26221E',
      textColorBase: '#EFE9E0',
      textColor1: '#EFE9E0',
      textColor2: '#B0A597',
      textColor3: '#756B60',
      dividerColor: '#38322C',
      borderColor: '#38322C',
      borderRadius: '14px',
      fontFamily: COMMON_FONT,
    },
  },
  portra: {
    common: {
      primaryColor: '#82A6C4',
      primaryColorHover: '#95B7D3',
      primaryColorPressed: '#6B90B0',
      primaryColorSuppl: '#82A6C4',
      successColor: '#84B8AA',
      warningColor: '#DDA25B',
      errorColor: '#D98B7A',
      infoColor: '#82A6C4',
      bodyColor: '#181C20',
      cardColor: '#22272D',
      modalColor: '#22272D',
      popoverColor: '#22272D',
      textColorBase: '#EAEFF4',
      textColor1: '#EAEFF4',
      textColor2: '#A3B0BC',
      textColor3: '#6C7885',
      dividerColor: '#313840',
      borderColor: '#313840',
      borderRadius: '14px',
      fontFamily: COMMON_FONT,
    },
  },
};

export const lightThemeOverrides = LIGHT_OVERRIDES_MAP.fuji;
export const nightThemeOverrides = NIGHT_OVERRIDES_MAP.fuji;

const THEME_STORAGE_KEY = 'micasa_admin_theme';
const PALETTE_STORAGE_KEY = 'micasa_admin_palette';

function normalizePalette(p) {
  return LIGHT_OVERRIDES_MAP[p] ? p : 'fuji';
}

const savedTheme = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : 'light';
const savedPalette = typeof localStorage !== 'undefined' ? localStorage.getItem(PALETTE_STORAGE_KEY) : 'fuji';

const isNight = ref(savedTheme === 'night');
const palette = ref(normalizePalette(savedPalette));

function applyHtmlTheme(night, pal) {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  el.classList.toggle('theme-night', night);
  el.classList.remove('palette-fuji', 'palette-kodak', 'palette-portra');
  el.classList.add(`palette-${normalizePalette(pal)}`);
}

applyHtmlTheme(isNight.value, palette.value);

/** 全局响应式主题与胶片色系 Composable */
export function useAdminTheme() {
  const naiveTheme = computed(() => (isNight.value ? darkTheme : null));
  const themeOverrides = computed(() => {
    const p = normalizePalette(palette.value);
    return isNight.value ? NIGHT_OVERRIDES_MAP[p] : LIGHT_OVERRIDES_MAP[p];
  });

  function toggleTheme() {
    isNight.value = !isNight.value;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, isNight.value ? 'night' : 'light');
    }
    applyHtmlTheme(isNight.value, palette.value);
  }

  function setPalette(next) {
    const p = normalizePalette(next);
    palette.value = p;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PALETTE_STORAGE_KEY, p);
    }
    applyHtmlTheme(isNight.value, p);
  }

  return {
    isNight,
    palette,
    filmPalettes: FILM_PALETTES,
    naiveTheme,
    themeOverrides,
    toggleTheme,
    setPalette,
  };
}
