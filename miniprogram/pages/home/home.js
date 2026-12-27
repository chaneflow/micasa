/**
 * 欢迎首页（核心入口与主人快捷态）
 * 承担 pendingInvite 自动授权、口令门禁、场次主卡、厨房进度、到家指南、
 * 主人快捷建局/进度播报及 5:4 微信邀请分享卡片转发；前台每 20s 温和轮询同步。
 */
const { request } = require('../../utils/request');
const { resolveAssetUrl } = require('../../utils/config');
const { syncNativeChrome, getAccentColor } = require('../../utils/theme');
const { formatDisplayDate, formatClock, formatYmd, getOffsetYmd, getWeekendYmd } = require('../../utils/date');
const { drawInviteShareImage } = require('../../utils/shareCard');
const { getRsvpLabel, syncPageTabBar, setPageTabBarHidden } = require('../../utils/format');

Page({
  data: {
    isNight: false,
    palette: 'fuji',
    themeClass: 'palette-fuji',
    pageBgColor: '#F9F7F2',
    accentColor: '#467A6E',
    scrolled: false,
    loading: true,
    loadError: false,
    user: null,
    gathering: null,
    coverFullUrl: '',
    displayDate: { md: '--.--', weekday: '' },
    kitchenStages: [],
    currentStageIndex: 0,
    currentStageLabel: '',
    kitchenUpdatedClock: '',
    confirmedGuests: [],
    confirmedOverflow: 0,
    confirmedPeopleTotal: 0,
    myOrder: null,
    myOrderSummary: '',
    guideItems: [],
    locationGuide: null,
    availableGatherings: [],
    scheduleGatherings: [],
    requiresInviteCode: false,
    showInviteModal: false,
    inviteModalMeta: '',
    verifyingCode: false,
    myLatestDropIn: null,
    pendingDropInCount: 0,
    uiCopy: {},
    moduleConfig: {},
    sectionOrder: [],
    sectionEnabledMap: {},
    visibleEntries: [],

    // 客人临时起意预约抽屉
    showDropInSheet: false,
    submittingDropIn: false,
    dropInQuickDates: [],
    dropInForm: {
      desiredDate: '',
      desiredTime: '18:30',
      partySize: 1,
      message: '',
    },

    // 主人审批临时起意来访抽屉
    showHostDropInSheet: false,
    loadingHostDropIns: false,
    hostDropIns: [],
    reviewingDropInId: 0,

    // 主人快捷抽屉（新建与编辑本场复用同一表单）
    showHostFormSheet: false,
    hostFormMode: 'create',
    showSwitchSheet: false,
    showStageSheet: false,
    hostForm: {
      title: '',
      eventDate: '',
      eventTime: '18:30',
      inviteCode: '',
      announcement: '',
      isLocked: false,
    },
    savingHostForm: false,
    shareImagePath: '',

    // 复用大字号时间选择抽屉（供临时起意与主人建局/编辑共用）
    showTimePicker: false,
    timePickerTarget: '',
    timePickerTitle: '选择时间',
    timePickerValue: '18:30',
  },

  _pollTimer: null,
  _isFetching: false,
  _lastDigest: '',
  _lastShareDigest: '',
  _dropInSubscribeTemplateId: '',
  _dismissedInviteGatheringId: null,

  onLoad(options) {
    const app = getApp();
    if (options && (options.gatheringId || options.scene)) {
      app.captureInvite({ query: options });
    }
  },

  onShow() {
    const app = getApp();
    syncNativeChrome(app.globalData.isNight, app.globalData.palette);
    this.setData({
      isNight: app.globalData.isNight,
      palette: app.globalData.palette,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
      accentColor: getAccentColor(app.globalData.isNight, app.globalData.palette),
    });

    syncPageTabBar(this, 0);
    setPageTabBarHidden(this, false);

    this.bootstrapAndLoad();
    this.startPolling();
  },

  onHide() {
    this.stopPolling();
    setPageTabBarHidden(this, false);
  },

  onUnload() {
    this.stopPolling();
  },

  onPageScroll(e) {
    const scrolled = e.scrollTop > 20;
    if (scrolled !== this.data.scrolled) {
      this.setData({ scrolled });
    }
  },

  onPullDownRefresh() {
    this.loadHome(false).finally(() => wx.stopPullDownRefresh());
  },

  startPolling() {
    this.stopPolling();
    this._pollTimer = setInterval(() => {
      const anyModalOpen =
        this.data.showInviteModal ||
        this.data.showDropInSheet ||
        this.data.showHostDropInSheet ||
        this.data.showHostFormSheet ||
        this.data.showSwitchSheet ||
        this.data.showStageSheet;
      if (!anyModalOpen) {
        this.loadHome(true);
      }
    }, 20000);
  },

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  },

  async bootstrapAndLoad() {
    const app = getApp();
    try {
      const user = await app.ensureLogin();
      if (!user) {
        this.stopPolling();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      if (!user.isRegistered) {
        this.stopPolling();
        wx.redirectTo({ url: '/pages/register/register' });
        return;
      }
      await this.loadHome(false);
    } catch (e) {
      if (e && (e.statusCode === 401 || e.code === 4034)) {
        return;
      }
      this.setData({ loading: false, loadError: !this.data.gathering });
    }
  },

  /** 弱网加载失败时手动重试 */
  onRetryLoad() {
    this.setData({ loading: true, loadError: false });
    this._lastDigest = '';
    this.bootstrapAndLoad();
  },

  async loadHome(silent) {
    if (this._isFetching) return;
    this._isFetching = true;

    const app = getApp();
    const pending = app.globalData.pendingInvite;
    const gid = (pending && pending.gatheringId) || app.globalData.activeGatheringId || '';
    const token = (pending && pending.inviteToken) || '';

    let url = '/api/mini/home';
    const qs = [];
    if (gid) qs.push(`gatheringId=${gid}`);
    if (token) qs.push(`inviteToken=${encodeURIComponent(token)}`);
    if (qs.length) url += `?${qs.join('&')}`;

    try {
      const data = await request({ url, silent, useEtag: true });
      this._dropInSubscribeTemplateId = data.dropInSubscribeTemplateId || '';
      const digest = JSON.stringify(data);
      // 静默轮询若核心内容无任何变化，跳过 setData 避免页面重绘抖动
      if (silent && digest === this._lastDigest && !this.data.loading) {
        return;
      }
      this._lastDigest = digest;

      app.globalData.user = data.user;
      app.syncRemoteConfig({
        uiCopy: data.uiCopy,
        moduleConfig: data.moduleConfig,
        dictionaries: data.dictionaries,
      });

      const isOpenGathering =
        data.gathering &&
        !data.requiresInviteCode &&
        (data.gathering.status === 'active' || data.gathering.status === 'locked');
      if (isOpenGathering) {
        app.globalData.activeGatheringId = data.gathering.id;
        app.globalData.activeGathering = data.gathering;
        app.globalData.pendingInvite = null;
      } else {
        app.globalData.activeGatheringId = null;
        app.globalData.activeGathering = null;
      }

      const isNight = app.globalData.isNight;
      const palette = app.globalData.palette;
      syncNativeChrome(isNight, palette);

      const gathering = data.gathering;
      const stages = (app.globalData.dictionaries && app.globalData.dictionaries.kitchenStages) || [];
      const stageIdx = gathering
        ? Math.max(0, stages.findIndex((s) => s.key === gathering.kitchenStatus))
        : 0;
      const currentStage = stages[stageIdx] || stages[0] || { label: '' };

      const guests = data.confirmedGuests || [];
      const shownGuests = guests.slice(0, 5);
      const overflow = Math.max(0, guests.length - 5);

      const modCfg = app.globalData.moduleConfig;
      const sectionEnabledMap = {};
      (modCfg.homeSections || []).forEach((s) => {
        sectionEnabledMap[s.key] = Boolean(s.enabled);
      });
      const enabledSections = (modCfg.homeSections || []).filter((s) => s.enabled).map((s) => s.key);
      const visibleEntries = (modCfg.homeEntries || []).filter((e) => e.enabled);

      const myOrder = data.myOrder || null;
      let myOrderSummary = '';
      if (myOrder) {
        const rsvpText = getRsvpLabel(myOrder.rsvpStatus, app.globalData.uiCopy);
        myOrderSummary =
          myOrder.rsvpStatus === 'declined'
            ? `${rsvpText} · 已留下祝福`
            : `${rsvpText} · ${myOrder.partySize} 人 · 已选 ${myOrder.items.length} 道菜`;
      }

      // 预处理近期聚会排期卡片展示数据（未授权私密场次仅呈现日期、时间与「私密聚会（需邀请码）」）
      const activeId = gathering ? gathering.id : 0;
      const scheduleGatherings = (data.scheduleGatherings || []).map((item) => {
        const dt = formatDisplayDate(item.eventDate);
        return {
          id: item.id,
          eventDate: item.eventDate || '',
          eventTime: item.eventTime || '',
          md: dt.md,
          weekday: dt.weekday,
          timeLabel: item.eventTime || '时间待定',
          status: item.status,
          hasInviteCode: Boolean(item.hasInviteCode),
          hasAccess: Boolean(item.hasAccess),
          title: item.hasAccess ? item.title : '私密聚会',
          isCurrent: item.id === activeId,
        };
      });

      const displayDate = gathering ? formatDisplayDate(gathering.eventDate) : { md: '--.--', weekday: '' };
      const requiresInviteCode = Boolean(data.requiresInviteCode);
      const inviteModalMeta =
        requiresInviteCode && gathering
          ? `${displayDate.md}${displayDate.weekday ? ` ${displayDate.weekday}` : ''}${gathering.eventTime ? ` ${gathering.eventTime}` : ''} · 私密聚会（需邀请码）`
          : '';

      // 仅在未手动关闭本场口令弹窗时自动拉起，避免客人被困无法浏览其他排期或提交临时起意申请
      const shouldShowInviteModal =
        requiresInviteCode &&
        Boolean(gathering) &&
        this._dismissedInviteGatheringId !== gathering.id;

      if (shouldShowInviteModal) {
        setPageTabBarHidden(this, true);
      } else if (
        !this.data.showDropInSheet &&
        !this.data.showHostDropInSheet &&
        !this.data.showHostFormSheet &&
        !this.data.showSwitchSheet &&
        !this.data.showStageSheet
      ) {
        setPageTabBarHidden(this, false);
      }

      this.setData({
        loading: false,
        loadError: false,
        isNight,
        palette,
        themeClass: app.globalData.themeClass,
        pageBgColor: app.globalData.pageBgColor,
        accentColor: getAccentColor(isNight, palette),
        user: data.user,
        gathering,
        coverFullUrl: gathering && gathering.coverUrl && !requiresInviteCode ? resolveAssetUrl(gathering.coverUrl) : '',
        displayDate,
        kitchenStages: stages,
        currentStageIndex: stageIdx,
        currentStageLabel: currentStage.label || '',
        kitchenUpdatedClock: gathering ? formatClock(gathering.kitchenUpdatedAt) : '',
        confirmedGuests: shownGuests,
        confirmedOverflow: overflow,
        confirmedPeopleTotal: data.confirmedPeopleTotal || 0,
        myOrder,
        myOrderSummary,
        guideItems: data.guideItems || [],
        locationGuide: data.locationGuide || null,
        availableGatherings: data.availableGatherings || [],
        scheduleGatherings,
        requiresInviteCode,
        showInviteModal: shouldShowInviteModal,
        inviteModalMeta,
        myLatestDropIn: data.myLatestDropIn || null,
        pendingDropInCount: data.pendingDropInCount || 0,
        uiCopy: app.globalData.uiCopy,
        moduleConfig: modCfg,
        sectionOrder: enabledSections,
        sectionEnabledMap,
        visibleEntries,
      });

      syncPageTabBar(this, 0);

      if (gathering && !data.requiresInviteCode) {
        const coverFull = gathering.coverUrl ? resolveAssetUrl(gathering.coverUrl) : '';
        const shareDigest = JSON.stringify({
          id: gathering.id,
          issueNo: gathering.issueNo,
          title: gathering.title,
          eventDate: gathering.eventDate,
          eventTime: gathering.eventTime,
          coverFull,
          palette,
        });
        if (shareDigest !== this._lastShareDigest || !this.data.shareImagePath) {
          drawInviteShareImage(this, '#shareCanvas', gathering, coverFull, palette).then((imgPath) => {
            if (imgPath) {
              this._lastShareDigest = shareDigest;
              this.setData({ shareImagePath: imgPath });
            }
          });
        }
      }
    } catch (e) {
      this.setData({
        loading: false,
        loadError: !silent && !this.data.gathering,
      });
    } finally {
      this._isFetching = false;
    }
  },

  async onSubmitInviteCode(e) {
    const inviteCode = e.detail.inviteCode;
    const gathering = this.data.gathering;
    if (!gathering) return;
    this.setData({ verifyingCode: true });
    try {
      await request({
        url: `/api/mini/gatherings/${gathering.id}/verify-code`,
        method: 'POST',
        data: { inviteCode },
      });
      this._dismissedInviteGatheringId = null;
      this._lastDigest = '';
      setPageTabBarHidden(this, false);
      this.setData({ showInviteModal: false });
      await this.loadHome(false);
    } catch (err) {
      // toast handled
    } finally {
      this.setData({ verifyingCode: false });
    }
  },

  /** 客人暂不输入口令，关闭弹窗以便查看其他排期或提交临时起意申请 */
  onCloseInviteModal() {
    const g = this.data.gathering;
    this._dismissedInviteGatheringId = g ? g.id : null;
    setPageTabBarHidden(this, false);
    this.setData({ showInviteModal: false });
  },

  /** 在脱敏私密聚会卡上主动重新打开口令输入框 */
  reopenInviteModal() {
    if (!this.data.requiresInviteCode) return;
    this._dismissedInviteGatheringId = null;
    setPageTabBarHidden(this, true);
    this.setData({ showInviteModal: true });
  },

  /** 点击近期排期中的任意时间场次：切换过去，未解锁的私密场次将自动弹出邀请码框 */
  onTapScheduleCard(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    const app = getApp();
    app.globalData.activeGatheringId = id;
    app.globalData.pendingInvite = null;
    this._dismissedInviteGatheringId = null;
    this._lastDigest = '';
    this.loadHome(false);
  },

  /** 打开「临时起意想来做客」申请抽屉 */
  openDropInSheet() {
    const latest = this.data.myLatestDropIn;
    if (latest && latest.status === 'pending') {
      wx.showToast({ title: '你已有一条待主人确认的申请', icon: 'none' });
      return;
    }
    const today = getOffsetYmd(0);
    const tomorrow = getOffsetYmd(1);
    const weekend = getWeekendYmd();
    const quickDates = [
      { label: '今天', value: today },
      { label: '明天', value: tomorrow },
    ];
    if (weekend !== today && weekend !== tomorrow) {
      quickDates.push({ label: '本周末', value: weekend });
    }
    setPageTabBarHidden(this, true);
    this.setData({
      showDropInSheet: true,
      dropInQuickDates: quickDates,
      dropInForm: {
        desiredDate: today,
        desiredTime: '18:30',
        partySize: 1,
        message: '',
      },
    });
  },

  closeDropInSheet() {
    setPageTabBarHidden(this, false);
    this.setData({ showDropInSheet: false });
  },

  pickDropInQuickDate(e) {
    const val = e.currentTarget.dataset.value;
    if (!val) return;
    this.setData({ 'dropInForm.desiredDate': val });
  },

  onDropInFieldChange(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`dropInForm.${field}`]: e.detail.value });
  },

  /** 打开大字号时间选择抽屉（复用给临时起意期望时间与主人开席时间） */
  openHomeTimePicker(e) {
    const target = e.currentTarget.dataset.target;
    const isDropIn = target === 'dropIn';
    this.setData({
      showTimePicker: true,
      timePickerTarget: target,
      timePickerTitle: isDropIn ? '选择期望到达时间' : '选择开席时间',
      timePickerValue: isDropIn
        ? this.data.dropInForm.desiredTime || '18:30'
        : this.data.hostForm.eventTime || '18:30',
    });
  },

  closeHomeTimePicker() {
    this.setData({ showTimePicker: false });
  },

  onHomeTimeConfirm(e) {
    const val = (e.detail && e.detail.value) || '18:30';
    if (this.data.timePickerTarget === 'dropIn') {
      this.setData({
        showTimePicker: false,
        'dropInForm.desiredTime': val,
      });
    } else {
      this.setData({
        showTimePicker: false,
        'hostForm.eventTime': val,
      });
    }
  },

  stepDropInPartySize(e) {
    const delta = Number(e.currentTarget.dataset.delta || 0);
    const next = Math.min(10, Math.max(1, (this.data.dropInForm.partySize || 1) + delta));
    this.setData({ 'dropInForm.partySize': next });
  },

  /** 提交临时起意申请（若服务端配置了订阅模板 ID 则顺带申请一次性审批结果通知） */
  async submitDropInRequest() {
    const f = this.data.dropInForm;
    if (!f.desiredDate) {
      wx.showToast({ title: '请选择期望来访日期', icon: 'none' });
      return;
    }
    if (this._dropInSubscribeTemplateId && wx.requestSubscribeMessage) {
      await new Promise((resolve) => {
        wx.requestSubscribeMessage({
          tmplIds: [this._dropInSubscribeTemplateId],
          complete: resolve,
        });
      });
    }
    this.setData({ submittingDropIn: true });
    try {
      await request({
        url: '/api/mini/drop-ins',
        method: 'POST',
        data: {
          desiredDate: f.desiredDate,
          desiredTime: f.desiredTime || '18:30',
          partySize: f.partySize || 1,
          message: (f.message || '').trim(),
        },
      });
      setPageTabBarHidden(this, false);
      this.setData({ showDropInSheet: false });
      this._lastDigest = '';
      wx.showToast({ title: '已通知主人，请等待确认', icon: 'none' });
      await this.loadHome(false);
    } catch (err) {
      // toast handled
    } finally {
      this.setData({ submittingDropIn: false });
    }
  },

  /** 客人撤回尚未处理的临时做客申请 */
  withdrawMyDropIn() {
    const latest = this.data.myLatestDropIn;
    if (!latest || latest.status !== 'pending') return;
    wx.showModal({
      title: '撤回申请',
      content: '确定撤回这条临时做客申请吗？',
      confirmColor: getAccentColor(this.data.isNight, this.data.palette),
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await request({
            url: `/api/mini/drop-ins/${latest.id}`,
            method: 'DELETE',
          });
          this._lastDigest = '';
          wx.showToast({ title: '已撤回申请', icon: 'none' });
          await this.loadHome(false);
        } catch (e) {
          // toast handled
        }
      },
    });
  },

  /** 主人审批通过后，一键直达关联聚会场次 */
  enterAcceptedDropIn() {
    const latest = this.data.myLatestDropIn;
    if (!latest || !latest.gatheringId) return;
    const app = getApp();
    app.globalData.activeGatheringId = latest.gatheringId;
    app.globalData.pendingInvite = null;
    this._dismissedInviteGatheringId = null;
    this._lastDigest = '';
    this.loadHome(false);
  },

  /** 主人端打开临时起意申请审批抽屉 */
  async openHostDropInSheet() {
    setPageTabBarHidden(this, true);
    this.setData({ showHostDropInSheet: true, loadingHostDropIns: true });
    try {
      const list = await request({ url: '/api/mini/host/drop-ins', silent: true });
      this.setData({ hostDropIns: list || [] });
    } catch (e) {
      wx.showToast({ title: '加载申请列表失败', icon: 'none' });
    } finally {
      this.setData({ loadingHostDropIns: false });
    }
  },

  closeHostDropInSheet() {
    setPageTabBarHidden(this, false);
    this.setData({ showHostDropInSheet: false });
  },

  /** 主人端快捷审批（同意建新局 / 邀入本场 / 婉拒） */
  reviewHostDropIn(e) {
    const id = Number(e.currentTarget.dataset.id);
    const action = e.currentTarget.dataset.action;
    const guestName = e.currentTarget.dataset.guest || '朋友';
    if (!id || !action) return;

    const g = this.data.gathering;
    if (action === 'accept_existing' && (!g || (g.status !== 'active' && g.status !== 'locked'))) {
      wx.showToast({ title: '当前没有可邀入的进行中场次', icon: 'none' });
      return;
    }

    const modalMap = {
      accept_new: {
        title: '同意并建新局',
        content: `按「${guestName}」期望的时间新建一场聚会并自动为其放行？`,
      },
      accept_existing: {
        title: '邀入当前场次',
        content: `同意「${guestName}」加入「${g ? g.title : '当前聚会'}」（免口令直达）？`,
      },
      decline: {
        title: '婉拒来访申请',
        content: `确定婉拒「${guestName}」的这次临时做客申请吗？`,
      },
    };
    const cfg = modalMap[action];

    wx.showModal({
      title: cfg.title,
      content: cfg.content,
      confirmColor: getAccentColor(this.data.isNight, this.data.palette),
      success: async (res) => {
        if (!res.confirm) return;
        this.setData({ reviewingDropInId: id });
        try {
          const payload = { action };
          if (action === 'accept_existing' && g) {
            payload.gatheringId = g.id;
          }
          const result = await request({
            url: `/api/mini/host/drop-ins/${id}/review`,
            method: 'POST',
            data: payload,
          });
          if (result && result.createdGatheringId) {
            getApp().globalData.activeGatheringId = result.createdGatheringId;
          }
          const list = await request({ url: '/api/mini/host/drop-ins', silent: true });
          this.setData({ hostDropIns: list || [] });
          this._lastDigest = '';
          wx.showToast({
            title: action === 'decline' ? '已婉拒该申请' : '已通过申请',
            icon: 'none',
          });
          await this.loadHome(false);
        } catch (err) {
          // toast handled
        } finally {
          this.setData({ reviewingDropInId: 0 });
        }
      },
    });
  },

  goEntry(e) {
    const target = e.currentTarget.dataset.target;
    const g = this.data.gathering;
    if (target === 'wall') {
      wx.switchTab({ url: '/pages/wall/wall' });
      return;
    }
    if (target === 'profile') {
      wx.switchTab({ url: '/pages/profile/profile' });
      return;
    }
    if (!g || (g.status !== 'active' && g.status !== 'locked')) {
      wx.showToast({ title: '当前没有进行中的聚会，暂时无法点餐', icon: 'none' });
      return;
    }
    if (target === 'activity') {
      wx.navigateTo({ url: `/pages/activity/activity?gatheringId=${g.id}` });
    } else {
      wx.navigateTo({ url: `/pages/menu/menu?gatheringId=${g.id}` });
    }
  },

  goMainAction() {
    const g = this.data.gathering;
    if (!g || (g.status !== 'active' && g.status !== 'locked')) {
      wx.showToast({ title: '当前没有进行中的聚会，暂时无法点餐', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: `/pages/menu/menu?gatheringId=${g.id}` });
  },

  goDecline() {
    const g = this.data.gathering;
    if (!g || (g.status !== 'active' && g.status !== 'locked')) {
      wx.showToast({ title: '当前没有进行中的聚会', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: `/pages/activity/activity?gatheringId=${g.id}&presetRsvp=declined` });
  },

  copyGuideContent(e) {
    const content = e.currentTarget.dataset.content;
    if (!content) return;
    wx.setClipboardData({
      data: content,
      success() {
        wx.showToast({ title: '已复制到剪贴板', icon: 'none' });
      },
    });
  },

  openMapLocation() {
    const loc = this.data.locationGuide;
    if (!loc) return;
    wx.openLocation({
      latitude: Number(loc.latitude),
      longitude: Number(loc.longitude),
      name: loc.name,
      address: loc.address || loc.name,
      scale: 16,
    });
  },

  // 主人快捷工具条动作
  openSwitchSheet() {
    setPageTabBarHidden(this, true);
    this.setData({ showSwitchSheet: true });
  },

  closeSwitchSheet() {
    setPageTabBarHidden(this, false);
    this.setData({ showSwitchSheet: false });
  },

  selectGathering(e) {
    const id = Number(e.currentTarget.dataset.id);
    const app = getApp();
    app.globalData.activeGatheringId = id;
    app.globalData.pendingInvite = null;
    setPageTabBarHidden(this, false);
    this.setData({ showSwitchSheet: false });
    this._lastDigest = '';
    this.loadHome(false);
  },

  openCreateSheet() {
    const today = formatYmd(new Date());
    setPageTabBarHidden(this, true);
    this.setData({
      showHostFormSheet: true,
      hostFormMode: 'create',
      hostForm: {
        title: '',
        eventDate: today,
        eventTime: '18:30',
        inviteCode: '',
        announcement: '',
        isLocked: false,
      },
    });
  },

  /** 主人快捷编辑当前场次（改标题/日期时间/口令/公告及一键锁菜解锁） */
  openEditSheet() {
    const g = this.data.gathering;
    if (!g) return;
    setPageTabBarHidden(this, true);
    this.setData({
      showHostFormSheet: true,
      hostFormMode: 'edit',
      hostForm: {
        title: g.title || '',
        eventDate: g.eventDate || formatYmd(new Date()),
        eventTime: g.eventTime || '18:30',
        inviteCode: g.inviteCode || '',
        announcement: g.announcement || '',
        isLocked: g.status === 'locked',
      },
    });
  },

  closeHostFormSheet() {
    setPageTabBarHidden(this, false);
    this.setData({ showHostFormSheet: false });
  },

  onHostFormFieldChange(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`hostForm.${field}`]: e.detail.value });
  },

  async submitHostForm() {
    const f = this.data.hostForm;
    if (!f.title.trim()) {
      wx.showToast({ title: '请输入聚会标题', icon: 'none' });
      return;
    }
    this.setData({ savingHostForm: true });
    try {
      if (this.data.hostFormMode === 'edit' && this.data.gathering) {
        const g = this.data.gathering;
        await request({
          url: `/api/mini/host/gatherings/${g.id}`,
          method: 'PUT',
          data: {
            title: f.title.trim(),
            eventDate: f.eventDate,
            eventTime: f.eventTime,
            inviteCode: f.inviteCode.trim(),
            announcement: f.announcement.trim(),
            status: f.isLocked ? 'locked' : 'active',
          },
        });
        setPageTabBarHidden(this, false);
        this.setData({ showHostFormSheet: false });
        this._lastDigest = '';
        wx.showToast({ title: '场次信息已更新', icon: 'none' });
        await this.loadHome(false);
      } else {
        const created = await request({
          url: '/api/mini/host/gatherings',
          method: 'POST',
          data: {
            title: f.title.trim(),
            eventDate: f.eventDate,
            eventTime: f.eventTime,
            inviteCode: f.inviteCode.trim(),
            announcement: f.announcement.trim(),
            isDefault: true,
          },
        });
        const app = getApp();
        app.globalData.activeGatheringId = created.id;
        setPageTabBarHidden(this, false);
        this.setData({ showHostFormSheet: false });
        this._lastDigest = '';
        wx.showToast({ title: '已创建并切换至新场次', icon: 'none' });
        await this.loadHome(false);
      }
    } finally {
      this.setData({ savingHostForm: false });
    }
  },

  openStageSheet() {
    setPageTabBarHidden(this, true);
    this.setData({ showStageSheet: true });
  },

  closeStageSheet() {
    setPageTabBarHidden(this, false);
    this.setData({ showStageSheet: false });
  },

  async pickKitchenStage(e) {
    const key = e.currentTarget.dataset.key;
    const g = this.data.gathering;
    if (!g) return;
    await request({
      url: `/api/mini/host/gatherings/${g.id}`,
      method: 'PUT',
      data: { kitchenStatus: key },
    });
    setPageTabBarHidden(this, false);
    this.setData({ showStageSheet: false });
    this._lastDigest = '';
    wx.showToast({ title: '厨房进度已更新', icon: 'none' });
    await this.loadHome(false);
  },

  onShareAppMessage() {
    const g = this.data.gathering;
    const user = this.data.user;
    const copy = this.data.uiCopy;
    if (!g || this.data.requiresInviteCode) {
      return {
        title: copy.brandTitle || '欢迎来到我家',
        path: '/pages/home/home',
      };
    }
    const tpl = copy.shareTitleTemplate || '{hostName}邀请你来家里吃「{title}」';
    const title = tpl
      .replace('{hostName}', (user && user.realName) || '主人')
      .replace('{title}', g.title);

    const tokenParam = g.inviteToken ? `&inviteToken=${encodeURIComponent(g.inviteToken)}` : '';
    return {
      title,
      path: `/pages/home/home?gatheringId=${g.id}${tokenParam}`,
      imageUrl: this.data.shareImagePath || this.data.coverFullUrl || '',
    };
  },
});
