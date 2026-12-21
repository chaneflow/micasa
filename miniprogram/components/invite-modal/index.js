/**
 * 聚会口令校验居中弹窗组件
 * 仅在未携带合法 inviteToken 且目标场次设置了邀请口令时弹出拦截。
 */
Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '输入聚会口令' },
    subtitle: { type: String, value: '这场聚会仅对受邀亲友开放' },
    placeholder: { type: String, value: '请输入主人告知的口令' },
    submitText: { type: String, value: '验证进入' },
    gatheringTitle: { type: String, value: '' },
    gatheringMeta: { type: String, value: '' },
    closable: { type: Boolean, value: true },
    loading: { type: Boolean, value: false },
  },

  observers: {
    show(val) {
      if (!val && this.data.code) {
        this.setData({ code: '' });
      }
    },
  },

  data: {
    code: '',
    focused: false,
  },

  methods: {
    onInput(e) {
      this.setData({ code: e.detail.value });
    },
    onFocus() {
      this.setData({ focused: true });
    },
    onBlur() {
      this.setData({ focused: false });
    },
    onClose() {
      if (!this.properties.closable) return;
      this.triggerEvent('close');
    },
    onSubmit() {
      const val = (this.data.code || '').trim();
      if (!val) {
        wx.showToast({ title: '请先输入口令', icon: 'none' });
        return;
      }
      this.triggerEvent('submit', { inviteCode: val });
    },
  },
});
