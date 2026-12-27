/**
 * 大字号时间选择底部抽屉组件
 * 替代原生 <picker mode="time"> 在部分机型/工具下字体过小且无法定制主题的问题，
 * 采用 <picker-view> 40rpx 大字号滚轮 + 顶部 52rpx 实时预览，完美适配日间与夜宴主题。
 */
const { getPaletteSpec, hexToRgbaString } = require('../../utils/theme');

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

function buildWheelStyles(isNight, palette) {
  const spec = getPaletteSpec(palette);
  const accent = isNight ? spec.nightAccent : spec.dayAccent;
  const card = (isNight ? spec.nightCard : spec.dayCard) || (isNight ? '#222726' : '#FFFEFB');
  const lineRgba = hexToRgbaString(accent, 0.28);
  const maskHi = hexToRgbaString(card, 0.92);
  const maskLo = hexToRgbaString(card, 0.25);
  return {
    // 微信原生 picker-view 的 indicator-style 仅稳定识别 px 行高，此处保持 48px 与 .tp-item 对齐
    indicatorStyle: `height: 48px; border-top: 1px solid ${lineRgba}; border-bottom: 1px solid ${lineRgba};`,
    maskStyle: `background-image: linear-gradient(180deg, ${maskHi}, ${maskLo}), linear-gradient(0deg, ${maskHi}, ${maskLo});`,
  };
}

function parseTimeIndices(val) {
  const m = String(val || '18:30').match(/^(\d{1,2}):(\d{1,2})$/);
  if (!m) return [18, 30];
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return [h, min];
}

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '选择具体时间' },
    value: { type: String, value: '18:30' },
    isNight: { type: Boolean, value: false },
    palette: { type: String, value: 'fuji' },
  },

  data: {
    hours: HOURS,
    minutes: MINUTES,
    pickerVal: [18, 30],
    selectedVal: [18, 30],
    previewText: '18:30',
    indicatorStyle: 'height: 48px; border-top: 1px solid rgba(70, 122, 110, 0.28); border-bottom: 1px solid rgba(70, 122, 110, 0.28);',
    maskStyle: 'background-image: linear-gradient(180deg, rgba(255, 254, 251, 0.92), rgba(255, 254, 251, 0.25)), linear-gradient(0deg, rgba(255, 254, 251, 0.92), rgba(255, 254, 251, 0.25));',
  },

  observers: {
    'isNight, palette'(isNight, palette) {
      this.setData(buildWheelStyles(isNight, palette));
    },
    'show, value'(show, val) {
      if (show) {
        const indices = parseTimeIndices(val);
        this.setData(
          Object.assign(buildWheelStyles(this.properties.isNight, this.properties.palette), {
            pickerVal: indices,
            selectedVal: indices,
            previewText: `${HOURS[indices[0]]}:${MINUTES[indices[1]]}`,
          })
        );
        wx.nextTick(() => {
          this.setData({ pickerVal: indices });
        });
      }
    },
  },

  methods: {
    noop() {},

    onChange(e) {
      const vals = (e.detail && e.detail.value) || [18, 30];
      const h = vals[0] || 0;
      const m = vals[1] || 0;
      this.setData({
        selectedVal: [h, m],
        previewText: `${HOURS[h]}:${MINUTES[m]}`,
      });
    },

    onCancel() {
      this.triggerEvent('close');
    },

    onConfirm() {
      const [h, m] = this.data.selectedVal;
      const formatted = `${HOURS[h]}:${MINUTES[m]}`;
      this.triggerEvent('confirm', { value: formatted });
    },
  },
});
