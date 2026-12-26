/**
 * 活动与行程确认页
 * 承载赴约三态切换、饭后预设活动多选、同行人数、ETA、本场忌口微调、自由定制愿望与回执提交确认抽屉。
 */
const { request } = require('../../utils/request');
const { syncNativeChrome } = require('../../utils/theme');
const { formatDisplayDate } = require('../../utils/date');
const { getRsvpLabel } = require('../../utils/format');

Page({
  data: {
    isNight: false,
    palette: 'fuji',
    themeClass: 'palette-fuji',
    pageBgColor: '#F9F7F2',
    loading: true,
    submitting: false,
    gatheringId: null,
    gathering: null,
    uiCopy: {},
    controls: {},
    etaOptions: [],
    dietaryOptions: [],
    activities: [],

    isUpdate: false,
    rsvpStatus: 'going',
    partySize: 1,
    eta: '准点到达',
    customTime: '18:30',
    showTimePicker: false,
    selectedActMap: {},
    selectedDietaryMap: {},
    dietaryNote: '',
    customActivity: '',
    remark: '',
    items: [],

    // 提交成功抽屉
    showConfirmSheet: false,
    confirmSummary: {
      issueNo: '',
      dateLabel: '',
      dishCount: 0,
      rsvpText: '',
    },
  },

  onLoad(options) {
    const app = getApp();
    const gid = Number(options.gatheringId) || app.globalData.activeGatheringId;
    const presetRsvp = options.presetRsvp || '';
    const dict = app.globalData.dictionaries || {};
    this.setData({
      gatheringId: gid,
      isNight: app.globalData.isNight,
      palette: app.globalData.palette,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
      uiCopy: app.globalData.uiCopy,
      controls: (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {},
      etaOptions: dict.etaOptions || [],
      dietaryOptions: dict.dietaryTags || [],
      presetRsvp,
    });
    syncNativeChrome(app.globalData.isNight, app.globalData.palette);
    if (gid) {
      this.loadInitialData(gid, presetRsvp);
    }
  },

  onShow() {
    const app = getApp();
    if (this.data.isNight !== app.globalData.isNight || this.data.palette !== app.globalData.palette) {
      syncNativeChrome(app.globalData.isNight, app.globalData.palette);
      this.setData({
        isNight: app.globalData.isNight,
        palette: app.globalData.palette,
        themeClass: app.globalData.themeClass,
        pageBgColor: app.globalData.pageBgColor,
      });
    }
  },

  async loadInitialData(gid, presetRsvp) {
    this.setData({ loading: true });
    const app = getApp();
    try {
      const [activities, existingOrder] = await Promise.all([
        request({ url: `/api/mini/gatherings/${gid}/activities` }),
        request({ url: `/api/mini/gatherings/${gid}/order` }),
      ]);

      const user = app.globalData.user || {};
      const draft = app.globalData.draftOrder;
      const items =
        draft && draft.gatheringId === gid && Array.isArray(draft.items)
          ? draft.items
          : (existingOrder && existingOrder.items) || [];

      const rsvpStatus =
        presetRsvp || (existingOrder && existingOrder.rsvpStatus) || 'going';

      const actMap = {};
      ((existingOrder && existingOrder.activityIds) || []).forEach((id) => {
        actMap[id] = true;
      });

      const dietTags = existingOrder
        ? existingOrder.dietaryTags || []
        : user.dietaryTags || [];
      const dietMap = {};
      dietTags.forEach((t) => {
        dietMap[t] = true;
      });

      const eta =
        (existingOrder && existingOrder.eta) ||
        (this.data.etaOptions && this.data.etaOptions[0]) ||
        '准点到达';

      this.setData({
        loading: false,
        gathering: app.globalData.activeGathering,
        activities,
        isUpdate: Boolean(existingOrder),
        rsvpStatus,
        partySize: (existingOrder && existingOrder.partySize) || 1,
        eta,
        selectedActMap: actMap,
        selectedDietaryMap: dietMap,
        dietaryNote: existingOrder ? existingOrder.dietaryNote || '' : user.dietaryNote || '',
        customActivity: (existingOrder && existingOrder.customActivity) || '',
        remark: (existingOrder && existingOrder.remark) || '',
        items,
      });
    } catch (e) {
      this.setData({ loading: false });
    }
  },

  selectRsvp(e) {
    const val = e.currentTarget.dataset.val;
    this.setData({ rsvpStatus: val });
  },

  toggleActivity(e) {
    const id = Number(e.currentTarget.dataset.id);
    const map = Object.assign({}, this.data.selectedActMap);
    if (map[id]) {
      delete map[id];
    } else {
      map[id] = true;
    }
    this.setData({ selectedActMap: map });
  },

  changePartySize(e) {
    const delta = Number(e.currentTarget.dataset.delta);
    const next = Math.max(1, Math.min(10, this.data.partySize + delta));
    this.setData({ partySize: next });
  },

  pickEtaChip(e) {
    const val = e.currentTarget.dataset.val;
    this.setData({ eta: val });
  },

  openTimePicker() {
    this.setData({ showTimePicker: true });
  },

  closeTimePicker() {
    this.setData({ showTimePicker: false });
  },

  onTimeChange(e) {
    const val = (e.detail && e.detail.value) || '18:30';
    this.setData({
      showTimePicker: false,
      customTime: val,
      eta: `预计 ${val} 到`,
    });
  },

  toggleDietary(e) {
    const tag = e.currentTarget.dataset.tag;
    const map = Object.assign({}, this.data.selectedDietaryMap);
    if (map[tag]) {
      delete map[tag];
    } else {
      map[tag] = true;
    }
    this.setData({ selectedDietaryMap: map });
  },

  onFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value });
  },

  async onSubmit() {
    this.setData({ submitting: true });
    const app = getApp();
    try {
      const activityIds = Object.keys(this.data.selectedActMap).map(Number);
      const dietaryTags = Object.keys(this.data.selectedDietaryMap);
      const cleanItems = (this.data.items || [])
        .filter((i) => i.dishId)
        .map((i) => ({ dishId: i.dishId, quantity: i.quantity || 1 }));

      const saved = await request({
        url: `/api/mini/gatherings/${this.data.gatheringId}/order`,
        method: 'PUT',
        data: {
          rsvpStatus: this.data.rsvpStatus,
          partySize: this.data.rsvpStatus === 'declined' ? 0 : this.data.partySize,
          eta: this.data.rsvpStatus === 'declined' ? '' : this.data.eta,
          activityIds: this.data.rsvpStatus === 'declined' ? [] : activityIds,
          customActivity: this.data.rsvpStatus === 'declined' ? '' : this.data.customActivity.trim(),
          dietaryTags,
          dietaryNote: this.data.dietaryNote.trim(),
          remark: this.data.remark.trim(),
          items: this.data.rsvpStatus === 'declined' ? [] : cleanItems,
        },
      });

      app.globalData.draftOrder = null;

      const g = this.data.gathering || app.globalData.activeGathering || {};
      const dateObj = formatDisplayDate(g.eventDate);
      const rsvpText = getRsvpLabel(saved.rsvpStatus, this.data.uiCopy);

      this.setData({
        isUpdate: true,
        showConfirmSheet: true,
        confirmSummary: {
          issueNo: g.issueNo || 'Mi Casa',
          dateLabel: `${dateObj.md} ${dateObj.weekday} ${g.eventTime || ''}`.trim(),
          dishCount: (saved.items || []).length,
          rsvpText,
        },
      });
    } catch (e) {
      // toast handled
    } finally {
      this.setData({ submitting: false });
    }
  },

  goWall() {
    this.setData({ showConfirmSheet: false });
    wx.switchTab({ url: '/pages/wall/wall' });
  },

  goHome() {
    this.setData({ showConfirmSheet: false });
    wx.switchTab({ url: '/pages/home/home' });
  },
});
