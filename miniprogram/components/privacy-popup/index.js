/**
 * 微信内置隐私保护授权弹窗组件
 * 监听 wx.onNeedPrivacyAuthorization，覆盖 nickname 输入与剪贴板复制等隐私接口授权。
 */
Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  data: {
    show: false,
    privacyContractName: '《小程序隐私保护指引》',
  },

  lifetimes: {
    attached() {
      if (wx.onNeedPrivacyAuthorization) {
        wx.onNeedPrivacyAuthorization((resolve) => {
          this._resolvePrivacy = resolve;
          if (wx.getPrivacySetting) {
            wx.getPrivacySetting({
              success: (res) => {
                this.setData({
                  show: true,
                  privacyContractName: res.privacyContractName || '《小程序隐私保护指引》',
                });
              },
              fail: () => this.setData({ show: true }),
            });
          } else {
            this.setData({ show: true });
          }
        });
      }
    },
  },

  methods: {
    openContract() {
      if (wx.openPrivacyContract) {
        wx.openPrivacyContract();
      }
    },
    onDecline() {
      this.setData({ show: false });
      if (this._resolvePrivacy) {
        this._resolvePrivacy({ event: 'disagree' });
        this._resolvePrivacy = null;
      }
    },
    onAgree() {
      this.setData({ show: false });
      if (this._resolvePrivacy) {
        this._resolvePrivacy({ buttonId: 'agree-privacy-btn', event: 'agree' });
        this._resolvePrivacy = null;
      }
    },
  },
});
