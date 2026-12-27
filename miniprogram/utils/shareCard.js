/**
 * 微信转发 5:4 邀请卡片 Canvas 2D 绘制工具
 * 实时生成 500x400px 杂志风邀请图，支持嵌入场次 4:3 封面图，无图或加载失败时优雅回退色块。
 */
const { formatDisplayDate } = require('./date');
const { getPaletteSpec } = require('./theme');

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadCanvasImage(canvas, src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = canvas.createImage();
    const timer = setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function drawInviteShareImage(pageCtx, canvasSelector, gathering, coverUrl, paletteKey) {
  return new Promise((resolve) => {
    if (!gathering) return resolve('');
    const pal = getPaletteSpec(paletteKey);
    const bgHex = pal.dayBg || '#F9F7F2';
    const cardHex = pal.dayCard || '#FFFEFB';
    const lineHex = pal.dayLine || '#E6E2D8';
    const inkHex = pal.dayInk || '#333531';
    const ink2Hex = pal.dayInk2 || '#6B6C66';
    const accentHex = pal.dayAccent || '#467A6E';
    const primaryTextHex = pal.dayPrimaryText || '#3B6A5F';
    const primaryTintHex = pal.dayPrimaryTint || '#E5F0EC';

    const query = pageCtx.createSelectorQuery();
    query
      .select(canvasSelector)
      .fields({ node: true, size: true })
      .exec(async (res) => {
        if (!res || !res[0] || !res[0].node) {
          return resolve('');
        }
        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const width = 500;
        const height = 400;
        canvas.width = width;
        canvas.height = height;

        // 当前胶片色系日间相纸底
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, width, height);

        // 内卡相纸白圆角
        ctx.fillStyle = cardHex;
        drawRoundedRectPath(ctx, 24, 24, width - 48, height - 48, 20);
        ctx.fill();
        ctx.strokeStyle = lineHex;
        ctx.lineWidth = 2;
        ctx.stroke();

        // 左上期号
        ctx.fillStyle = ink2Hex;
        ctx.font = '18px Georgia, serif';
        ctx.fillText(`Mi Casa · ${gathering.issueNo || 'Vol.01'}`, 48, 72);

        // 发丝线
        ctx.fillStyle = lineHex;
        ctx.fillRect(48, 90, 72, 2);

        // 中部 H1 场次标题
        ctx.fillStyle = inkHex;
        ctx.font = '600 32px sans-serif';
        const title = (gathering.title || '欢迎来到我家').slice(0, 12);
        ctx.fillText(title, 48, 154);

        // 副标提示
        ctx.fillStyle = ink2Hex;
        ctx.font = '18px sans-serif';
        ctx.fillText('点开卡片，挑几道今晚想吃的菜', 48, 194);

        // 左下 Display 日期与时间
        const dateObj = formatDisplayDate(gathering.eventDate);
        ctx.fillStyle = accentHex;
        ctx.font = '600 44px sans-serif';
        ctx.fillText(dateObj.md, 48, 314);

        ctx.fillStyle = ink2Hex;
        ctx.font = '18px sans-serif';
        ctx.fillText(`${dateObj.weekday} ${gathering.eventTime || ''}`.trim(), 48, 344);

        // 右下 4:3 圆角封面图（无图或加载失败时回退当前胶片浅底徽章）
        const boxX = 296;
        const boxY = 236;
        const boxW = 156;
        const boxH = 117;
        const coverImg = await loadCanvasImage(canvas, coverUrl);

        ctx.save();
        drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, 14);
        ctx.clip();
        if (coverImg && coverImg.width && coverImg.height) {
          const scale = Math.max(boxW / coverImg.width, boxH / coverImg.height);
          const dw = coverImg.width * scale;
          const dh = coverImg.height * scale;
          const dx = boxX + (boxW - dw) / 2;
          const dy = boxY + (boxH - dh) / 2;
          ctx.drawImage(coverImg, dx, dy, dw, dh);
        } else {
          ctx.fillStyle = primaryTintHex;
          ctx.fillRect(boxX, boxY, boxW, boxH);
          ctx.fillStyle = primaryTextHex;
          ctx.font = '20px Georgia, serif';
          ctx.fillText('MI CASA', boxX + 34, boxY + 66);
        }
        ctx.restore();

        wx.canvasToTempFilePath({
          canvas,
          width,
          height,
          destWidth: width,
          destHeight: height,
          fileType: 'png',
          success(r) {
            resolve(r.tempFilePath || '');
          },
          fail() {
            resolve('');
          },
        });
      });
  });
}

module.exports = {
  drawInviteShareImage,
};
