/**
 * 姓名字标圆形头像组件
 * 不采集微信头像，取真实姓名最后一个字，按 userId % 5 固定映射五色胶片复古实底与暖白字（#FDFBF7）。
 */
const PALETTE_CLASSES = ['av-c0', 'av-c1', 'av-c2', 'av-c3', 'av-c4'];

Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    userId: { type: Number, value: 0 },
    name: { type: String, value: '' },
    size: { type: Number, value: 64 },
    stacked: { type: Boolean, value: false },
  },

  data: {
    char: '客',
    colorClass: 'av-c0',
    fontSize: 28,
  },

  observers: {
    'userId, name, size': function (userId, name, size) {
      const clean = (name || '').trim();
      const char = clean ? clean.slice(-1) : '客';
      const idx = Math.abs(Number(userId) || 0) % 5;
      const fontSize = Math.max(22, Math.round((size || 64) * 0.42));
      this.setData({
        char,
        colorClass: PALETTE_CLASSES[idx],
        fontSize,
      });
    },
  },
});
