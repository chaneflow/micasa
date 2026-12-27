#!/usr/bin/env node
/**
 * MiCasa 视觉 Token 生成与对比度校验脚本（零外部依赖）
 * 数据源：design/tokens.json
 * 用法：
 *   node scripts/gen-tokens.mjs          写入全部生成产物
 *   node scripts/gen-tokens.mjs --check  仅校验对比度与产物一致性，不写入文件
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TOKENS_PATH = path.join(ROOT, 'design/tokens.json');
const CHECK_ONLY = process.argv.includes('--check');

const BANNER = '/* 自动生成自 design/tokens.json，禁止手改。请运行: node scripts/gen-tokens.mjs */';

function parseHex(hex) {
  const clean = hex.replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function hexToRgba(hex, alpha) {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function luminance(hex) {
  const [r, g, b] = parseHex(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function hueOf(hex) {
  const [r, g, b] = parseHex(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.round(((h * 60) + 360) % 360);
}

function hueDistance(a, b) {
  const diff = Math.abs(hueOf(a) - hueOf(b));
  return Math.min(diff, 360 - diff);
}

function resolveSemantic(tokens, palette, mode) {
  const base = tokens.semantic[mode];
  const resolved = {};
  for (const key of ['sage', 'malt', 'mist', 'rose']) {
    const variantKey = palette.semanticOverride?.[key];
    resolved[key] = variantKey ? tokens.semanticVariants[variantKey][mode] : base[key];
    if (!resolved[key]) {
      throw new Error(`Missing semantic "${key}" (variant "${variantKey}") for ${palette.key}.${mode}`);
    }
  }
  return resolved;
}

function resolveRole(roleKey, semantic, modeTokens) {
  if (roleKey === 'primary') {
    return {
      fill: modeTokens.primaryFill,
      text: modeTokens.primaryText,
      tint: modeTokens.primaryTint,
    };
  }
  const found = semantic[roleKey];
  if (!found) {
    throw new Error(`Unknown role target "${roleKey}"`);
  }
  return found;
}

function resolvePaletteMode(tokens, palette, mode) {
  const m = palette[mode];
  const semantic = resolveSemantic(tokens, palette, mode);
  const onPrimary = m.onPrimary || tokens.onPrimary[mode];
  const maybe = resolveRole(palette.roles.maybe, semantic, m);
  const statDish = resolveRole(palette.roles.statDish, semantic, m);
  const statDrink = resolveRole(palette.roles.statDrink, semantic, m);
  return {
    ...m,
    onPrimary,
    semantic,
    maybe,
    statDish,
    statDrink,
    shadows: tokens.shadows[mode],
  };
}

function runChecks(tokens) {
  const errors = [];
  const warnings = [];
  const check = (label, fg, bg, min) => {
    const ratio = contrastRatio(fg, bg);
    if (ratio < min) {
      errors.push(`[CONTRAST] ${label}: ${fg} on ${bg} = ${ratio.toFixed(2)}:1 (< ${min}:1)`);
    }
  };

  for (const p of tokens.palettes) {
    for (const mode of ['light', 'night']) {
      const r = resolvePaletteMode(tokens, p, mode);
      const tag = `${p.key}.${mode}`;
      check(`${tag} ink/bg`, r.ink, r.bg, 4.5);
      check(`${tag} ink/card`, r.ink, r.card, 4.5);
      check(`${tag} ink2/bg`, r.ink2, r.bg, 4.5);
      check(`${tag} ink2/card`, r.ink2, r.card, 4.5);
      check(`${tag} ink3/bg`, r.ink3, r.bg, 4.5);
      check(`${tag} ink3/card`, r.ink3, r.card, 4.5);
      check(`${tag} onPrimary/primaryFill`, r.onPrimary, r.primaryFill, 4.5);
      check(`${tag} primaryText/card`, r.primaryText, r.card, 4.5);
      check(`${tag} primaryText/primaryTint`, r.primaryText, r.primaryTint, 4.5);
      for (const sk of ['sage', 'malt', 'mist', 'rose']) {
        const s = r.semantic[sk];
        check(`${tag} ${sk}.text/${sk}.tint`, s.text, s.tint, 4.5);
      }
      if (mode === 'light') {
        const semKeys = ['sage', 'malt', 'mist', 'rose'];
        for (const sk of semKeys) {
          const dist = hueDistance(r.primaryFill, r.semantic[sk].fill);
          if (dist < 25) {
            warnings.push(`[HUE] ${tag}: primary (${r.primaryFill}, ${hueOf(r.primaryFill)}deg) vs ${sk} (${r.semantic[sk].fill}, ${hueOf(r.semantic[sk].fill)}deg) = ${dist}deg (< 25deg)`);
          }
        }
        for (let i = 0; i < semKeys.length; i += 1) {
          for (let j = i + 1; j < semKeys.length; j += 1) {
            const a = semKeys[i];
            const b = semKeys[j];
            const dist = hueDistance(r.semantic[a].fill, r.semantic[b].fill);
            if (dist < 25) {
              warnings.push(`[HUE] ${tag}: ${a} (${r.semantic[a].fill}, ${hueOf(r.semantic[a].fill)}deg) vs ${b} (${r.semantic[b].fill}, ${hueOf(r.semantic[b].fill)}deg) = ${dist}deg (< 25deg)`);
            }
          }
        }
      }
    }
  }

  for (let i = 0; i < tokens.avatar.length; i += 1) {
    const av = tokens.avatar[i];
    check(`avatar[${i}] ${av.name}`, tokens.onPrimary.light, av.bg, 3.0);
  }

  return { errors, warnings };
}

function renderMiniVars(r) {
  return [
    `  --c-bg: ${r.bg};`,
    `  --c-card: ${r.card};`,
    `  --c-surface: ${r.surface};`,
    `  --c-ink: ${r.ink};`,
    `  --c-ink-2: ${r.ink2};`,
    `  --c-ink-3: ${r.ink3};`,
    `  --c-line: ${r.line};`,
    `  --c-mute: ${r.mute};`,
    `  --c-on-primary: ${r.onPrimary};`,
    '',
    `  --c-primary-fill: ${r.primaryFill};`,
    `  --c-primary-text: ${r.primaryText};`,
    `  --c-primary-tint: ${r.primaryTint};`,
    `  --c-primary-tint-2: ${r.primaryTint2};`,
    `  --c-hero-bg: ${r.heroBg};`,
    `  --c-hero-scrim: ${r.heroScrim};`,
    '',
    `  --c-sage-fill: ${r.semantic.sage.fill};`,
    `  --c-sage-text: ${r.semantic.sage.text};`,
    `  --c-sage-tint: ${r.semantic.sage.tint};`,
    `  --c-malt-fill: ${r.semantic.malt.fill};`,
    `  --c-malt-text: ${r.semantic.malt.text};`,
    `  --c-malt-tint: ${r.semantic.malt.tint};`,
    `  --c-mist-fill: ${r.semantic.mist.fill};`,
    `  --c-mist-text: ${r.semantic.mist.text};`,
    `  --c-mist-tint: ${r.semantic.mist.tint};`,
    `  --c-rose-fill: ${r.semantic.rose.fill};`,
    `  --c-rose-text: ${r.semantic.rose.text};`,
    `  --c-rose-tint: ${r.semantic.rose.tint};`,
    `  --c-maybe-fill: ${r.maybe.fill};`,
    `  --c-maybe-text: ${r.maybe.text};`,
    `  --c-maybe-tint: ${r.maybe.tint};`,
    `  --c-stat-dish-fill: ${r.statDish.fill};`,
    `  --c-stat-dish-text: ${r.statDish.text};`,
    `  --c-stat-dish-tint: ${r.statDish.tint};`,
    `  --c-stat-drink-fill: ${r.statDrink.fill};`,
    `  --c-stat-drink-text: ${r.statDrink.text};`,
    `  --c-stat-drink-tint: ${r.statDrink.tint};`,
    '',
    `  --shadow-card: ${r.shadows.card};`,
    `  --shadow-sheet: ${r.shadows.sheet};`,
  ].join('\n');
}

function genMiniprogramTokensWxss(tokens) {
  const def = tokens.palettes.find((p) => p.key === tokens.default);
  const blocks = [BANNER, ''];
  blocks.push(`/* 默认胶片色系：${def.fullLabel}（${def.filmName}） */`);
  blocks.push(`page {\n${renderMiniVars(resolvePaletteMode(tokens, def, 'light'))}\n}`);
  for (const p of tokens.palettes) {
    blocks.push('');
    blocks.push(`/* ${p.fullLabel}（${p.filmName}） - 日间相纸 */`);
    blocks.push(`.page-root.palette-${p.key} {\n${renderMiniVars(resolvePaletteMode(tokens, p, 'light'))}\n}`);
    blocks.push('');
    blocks.push(`/* ${p.fullLabel}（${p.filmName}） - 夜宴深色 */`);
    blocks.push(`.page-root.palette-${p.key}.theme-night {\n${renderMiniVars(resolvePaletteMode(tokens, p, 'night'))}\n}`);
  }
  return `${blocks.join('\n')}\n`;
}

function genTabbarTokensWxss(tokens) {
  const renderTb = (r) => [
    `  --tb-bg: ${hexToRgba(r.card, 0.88)};`,
    `  --tb-border: ${r.shadows.tabbarBorder};`,
    `  --tb-ink: ${r.ink2};`,
    `  --tb-active-bg: ${r.primaryTint};`,
    `  --tb-active-fg: ${r.primaryText};`,
    `  --tb-shadow: ${r.shadows.tabbarShadow};`,
  ].join('\n');

  const def = tokens.palettes.find((p) => p.key === tokens.default);
  const blocks = [BANNER, ''];
  blocks.push(`.tabbar-pill {\n${renderTb(resolvePaletteMode(tokens, def, 'light'))}\n}`);
  for (const p of tokens.palettes) {
    blocks.push('');
    blocks.push(`.tabbar-pill.palette-${p.key} {\n${renderTb(resolvePaletteMode(tokens, p, 'light'))}\n}`);
    blocks.push('');
    blocks.push(`.tabbar-pill.palette-${p.key}.theme-night {\n${renderTb(resolvePaletteMode(tokens, p, 'night'))}\n}`);
  }
  return `${blocks.join('\n')}\n`;
}

function genAvatarTokensWxss(tokens) {
  const lines = [BANNER, ''];
  tokens.avatar.forEach((av, idx) => {
    lines.push(`/* ${av.name} */`);
    lines.push(`.av-c${idx} {`);
    lines.push(`  background-color: ${av.bg};`);
    lines.push(`  color: ${tokens.onPrimary.light};`);
    lines.push('}');
    lines.push('');
  });
  return `${lines.join('\n')}`;
}

function genMiniprogramPalettesJs(tokens) {
  const list = tokens.palettes.map((p) => {
    const lightResolved = resolvePaletteMode(tokens, p, 'light');
    const nightResolved = resolvePaletteMode(tokens, p, 'night');
    return {
      key: p.key,
      label: p.label,
      fullLabel: p.fullLabel,
      filmName: p.filmName,
      desc: p.desc,
      swatch: p.light.primaryFill,
      dayBg: p.light.bg,
      nightBg: p.night.bg,
      dayCard: p.light.card,
      nightCard: p.night.card,
      dayInk: p.light.ink,
      dayInk2: p.light.ink2,
      dayLine: p.light.lineSolid,
      dayPrimaryText: p.light.primaryText,
      dayPrimaryTint: p.light.primaryTint,
      dayAccent: p.light.primaryFill,
      nightAccent: p.night.primaryFill,
      dayRose: lightResolved.semantic.rose.fill,
      nightRose: nightResolved.semantic.rose.fill,
    };
  });
  return [
    BANNER,
    `const DEFAULT_PALETTE = ${JSON.stringify(tokens.default)};`,
    `const LEGACY_ALIASES = ${JSON.stringify(tokens.legacyAliases, null, 2)};`,
    `const FILM_PALETTES = ${JSON.stringify(list, null, 2)};`,
    '',
    'module.exports = {',
    '  DEFAULT_PALETTE,',
    '  LEGACY_ALIASES,',
    '  FILM_PALETTES,',
    '};',
    '',
  ].join('\n');
}

function renderAdminVars(r) {
  return [
    `  --c-bg: ${r.bg};`,
    `  --c-card: ${r.card};`,
    `  --c-surface: ${r.surface};`,
    `  --c-ink: ${r.ink};`,
    `  --c-ink-2: ${r.ink2};`,
    `  --c-ink-3: ${r.ink3};`,
    `  --c-line: ${r.lineSolid};`,
    `  --c-mute: ${r.mute};`,
    `  --c-primary-fill: ${r.primaryFill};`,
    `  --c-primary-text: ${r.primaryText};`,
    `  --c-primary-tint: ${r.primaryTint};`,
    `  --c-sage-fill: ${r.semantic.sage.fill};`,
    `  --c-sage-text: ${r.semantic.sage.text};`,
    `  --c-sage-tint: ${r.semantic.sage.tint};`,
    `  --c-malt-fill: ${r.semantic.malt.fill};`,
    `  --c-malt-text: ${r.semantic.malt.text};`,
    `  --c-malt-tint: ${r.semantic.malt.tint};`,
    `  --c-mist-fill: ${r.semantic.mist.fill};`,
    `  --c-mist-text: ${r.semantic.mist.text};`,
    `  --c-mist-tint: ${r.semantic.mist.tint};`,
    `  --c-rose-fill: ${r.semantic.rose.fill};`,
    `  --c-rose-text: ${r.semantic.rose.text};`,
    `  --c-rose-tint: ${r.semantic.rose.tint};`,
  ].join('\n');
}

function genAdminTokensCss(tokens) {
  const def = tokens.palettes.find((p) => p.key === tokens.default);
  const blocks = [BANNER, ''];
  blocks.push(`:root,\nhtml.palette-${def.key} {\n${renderAdminVars(resolvePaletteMode(tokens, def, 'light'))}\n}`);
  for (const p of tokens.palettes) {
    if (p.key !== def.key) {
      blocks.push('');
      blocks.push(`html.palette-${p.key} {\n${renderAdminVars(resolvePaletteMode(tokens, p, 'light'))}\n}`);
    }
    blocks.push('');
    blocks.push(`html.palette-${p.key}.theme-night {\n${renderAdminVars(resolvePaletteMode(tokens, p, 'night'))}\n}`);
  }
  return `${blocks.join('\n')}\n`;
}

function genAdminPalettesJs(tokens) {
  const list = tokens.palettes.map((p) => ({
    key: p.key,
    label: p.label,
    fullLabel: p.fullLabel,
    filmName: p.filmName,
    swatch: p.light.primaryFill,
  }));
  const buildOverrides = (mode) => {
    const map = {};
    for (const p of tokens.palettes) {
      const r = resolvePaletteMode(tokens, p, mode);
      map[p.key] = {
        common: {
          primaryColor: r.primaryFill,
          primaryColorHover: r.primaryHover,
          primaryColorPressed: r.primaryPressed,
          primaryColorSuppl: r.primaryFill,
          successColor: r.semantic.sage.fill,
          warningColor: r.semantic.malt.fill,
          errorColor: r.semantic.rose.fill,
          infoColor: r.semantic.mist.fill,
          bodyColor: r.bg,
          cardColor: r.card,
          modalColor: r.card,
          popoverColor: r.card,
          textColorBase: r.ink,
          textColor1: r.ink,
          textColor2: r.ink2,
          textColor3: r.ink3,
          dividerColor: r.lineSolid,
          borderColor: r.lineSolid,
          borderRadius: tokens.borderRadius,
          fontFamily: tokens.fontFamily,
        },
      };
    }
    return map;
  };

  return [
    BANNER,
    `export const DEFAULT_PALETTE = ${JSON.stringify(tokens.default)};`,
    `export const LEGACY_ALIASES = ${JSON.stringify(tokens.legacyAliases, null, 2)};`,
    `export const FILM_PALETTES = ${JSON.stringify(list, null, 2)};`,
    `export const LIGHT_OVERRIDES_MAP = ${JSON.stringify(buildOverrides('light'), null, 2)};`,
    `export const NIGHT_OVERRIDES_MAP = ${JSON.stringify(buildOverrides('night'), null, 2)};`,
    '',
  ].join('\n');
}

function main() {
  const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'));
  const { errors, warnings } = runChecks(tokens);

  for (const w of warnings) {
    console.warn(w);
  }
  if (errors.length > 0) {
    for (const e of errors) console.error(e);
    process.exit(1);
  }

  const outputs = [
    ['miniprogram/styles/tokens.wxss', genMiniprogramTokensWxss(tokens)],
    ['miniprogram/custom-tab-bar/tokens.wxss', genTabbarTokensWxss(tokens)],
    ['miniprogram/components/name-avatar/tokens.wxss', genAvatarTokensWxss(tokens)],
    ['miniprogram/utils/palettes.js', genMiniprogramPalettesJs(tokens)],
    ['admin/src/styles/tokens.css', genAdminTokensCss(tokens)],
    ['admin/src/palettes.generated.js', genAdminPalettesJs(tokens)],
  ];

  let stale = 0;
  for (const [rel, content] of outputs) {
    const abs = path.join(ROOT, rel);
    if (CHECK_ONLY) {
      const existing = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
      if (existing !== content) {
        console.error(`[STALE] ${rel} does not match design/tokens.json`);
        stale += 1;
      }
    } else {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, 'utf8');
      console.log(`[WRITE] ${rel}`);
    }
  }

  if (CHECK_ONLY && stale > 0) {
    process.exit(1);
  }
  console.log(
    CHECK_ONLY
      ? `[OK] ${outputs.length} generated files up to date, contrast checks passed (${warnings.length} hue warnings).`
      : `[OK] Generated ${outputs.length} files, contrast checks passed (${warnings.length} hue warnings).`,
  );
}

main();
