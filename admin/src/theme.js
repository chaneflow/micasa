/**
 * 管理后台多胶片复古色系与日/夜宴双态配置
 * 色系元数据与 Naive UI themeOverrides 均由 design/tokens.json 生成至 ./palettes.generated.js。
 * 通过 html.palette-* / html.theme-night 类名同步生效，历史别名（如 portra -> pro400h）自动迁移。
 */
import { ref, computed } from 'vue';
import { darkTheme } from 'naive-ui';
import {
  DEFAULT_PALETTE,
  LEGACY_ALIASES,
  FILM_PALETTES,
  LIGHT_OVERRIDES_MAP,
  NIGHT_OVERRIDES_MAP,
} from './palettes.generated.js';

export { FILM_PALETTES };
export const lightThemeOverrides = LIGHT_OVERRIDES_MAP[DEFAULT_PALETTE];
export const nightThemeOverrides = NIGHT_OVERRIDES_MAP[DEFAULT_PALETTE];

const THEME_STORAGE_KEY = 'micasa_admin_theme';
const PALETTE_STORAGE_KEY = 'micasa_admin_palette';

function normalizePalette(p) {
  const mapped = LEGACY_ALIASES[p] || p;
  return LIGHT_OVERRIDES_MAP[mapped] ? mapped : DEFAULT_PALETTE;
}

const savedTheme = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : 'light';
const savedPalette = typeof localStorage !== 'undefined' ? localStorage.getItem(PALETTE_STORAGE_KEY) : DEFAULT_PALETTE;

const isNight = ref(savedTheme === 'night');
const palette = ref(normalizePalette(savedPalette));

function applyHtmlTheme(night, pal) {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  el.classList.toggle('theme-night', night);
  for (const item of FILM_PALETTES) {
    el.classList.remove(`palette-${item.key}`);
  }
  for (const alias of Object.keys(LEGACY_ALIASES)) {
    el.classList.remove(`palette-${alias}`);
  }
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
