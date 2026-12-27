/**
 * 管理后台 750x1334 杂志风聚会小程序码海报 Canvas 合成工具
 * 自动读取当前根元素 CSS 变量（--c-bg / --c-card / --c-line / --c-ink / --c-ink-2 / --c-primary-text）
 * 以匹配当前激活的胶片色系（默认使用日间相纸底色保证打印与扫码对比度）。
 */

function readPosterPalette() {
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') {
    return {
      bg: '#F9F7F2',
      card: '#FFFEFB',
      line: '#E6E2D8',
      ink: '#333531',
      ink2: '#6B6C66',
      accent: '#3B6A5F',
    };
  }
  const el = document.documentElement;
  const isNight = el.classList.contains('theme-night');
  if (isNight) {
    // 海报用于微信群发送与扫码识别，始终采用清爽浅色相纸底配当前色系主色
    return {
      bg: '#F9F7F2',
      card: '#FFFEFB',
      line: '#E6E2D8',
      ink: '#333531',
      ink2: '#6B6C66',
      accent: '#3B6A5F',
    };
  }
  const styles = getComputedStyle(el);
  const pick = (name, fallback) => (styles.getPropertyValue(name) || '').trim() || fallback;
  return {
    bg: pick('--c-bg', '#F9F7F2'),
    card: pick('--c-card', '#FFFEFB'),
    line: pick('--c-line', '#E6E2D8'),
    ink: pick('--c-ink', '#333531'),
    ink2: pick('--c-ink-2', '#6B6C66'),
    accent: pick('--c-primary-text', '#3B6A5F'),
  };
}

/**
 * 将带参小程序码 PNG Blob 与场次信息合成为 750x1334 PNG DataURL
 */
export async function renderGatheringPosterDataUrl(gathering, wxaCodeBlob) {
  const qrImg = await createImageBitmap(wxaCodeBlob);
  const pal = readPosterPalette();

  const canvas = document.createElement('canvas');
  canvas.width = 750;
  canvas.height = 1334;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, 750, 1334);

  // 杂志内卡（兼容旧版手机浏览器，不依赖 ctx.roundRect）
  ctx.fillStyle = pal.card;
  ctx.beginPath();
  const rx = 56;
  const ry = 80;
  const rw = 638;
  const rh = 1174;
  const rr = 32;
  ctx.moveTo(rx + rr, ry);
  ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, rr);
  ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, rr);
  ctx.arcTo(rx, ry + rh, rx, ry, rr);
  ctx.arcTo(rx, ry, rx + rw, ry, rr);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  // 顶部期号与标题
  ctx.fillStyle = pal.ink2;
  ctx.font = '26px MiSerif, Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`Mi Casa · ${gathering.issueNo}`, 375, 190);

  ctx.fillStyle = pal.ink;
  ctx.font = '600 54px "PingFang SC", sans-serif';
  ctx.fillText('欢迎来到我家', 375, 285);

  ctx.strokeStyle = pal.line;
  ctx.beginPath();
  ctx.moveTo(260, 340);
  ctx.lineTo(490, 340);
  ctx.stroke();

  ctx.fillStyle = pal.ink;
  ctx.font = '600 44px "PingFang SC", sans-serif';
  ctx.fillText(gathering.title, 375, 440);

  ctx.fillStyle = pal.accent;
  ctx.font = '600 52px "PingFang SC", sans-serif';
  const dateLine = `${gathering.eventDate || ''} ${gathering.eventTime || ''}`.trim();
  ctx.fillText(dateLine || '期待相聚', 375, 530);

  if (gathering.announcement) {
    ctx.fillStyle = pal.ink2;
    ctx.font = '26px "PingFang SC", sans-serif';
    const txt = gathering.announcement.slice(0, 26);
    ctx.fillText(txt, 375, 620);
  }

  // 居中 280px 小程序码
  ctx.drawImage(qrImg, (750 - 280) / 2, 740, 280, 280);

  ctx.fillStyle = pal.ink2;
  ctx.font = '24px "PingFang SC", sans-serif';
  ctx.fillText('长按识别小程序码，选几道想吃的菜', 375, 1086);

  return canvas.toDataURL('image/png');
}
