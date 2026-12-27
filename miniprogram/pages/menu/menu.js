/**
 * 双栏选菜页
 * 支持合餐「想吃投票（vote）」与按位「份数累加（portion）」双模式、锁单冻结、
 * 停供菜品减份兼容及底部双态悬浮清单；通过局部数据路径 setData 降低点菜通信开销。
 */
const { request } = require('../../utils/request');
const { resolveAssetUrl } = require('../../utils/config');
const { syncNativeChrome } = require('../../utils/theme');

Page({
  data: {
    isNight: false,
    palette: 'fuji',
    themeClass: 'palette-fuji',
    pageBgColor: '#F9F7F2',
    loading: true,
    noGathering: false,
    gatheringId: null,
    gathering: null,
    isLocked: false,
    uiCopy: {},
    controls: {},

    // 视图层只存轻量分类列表与当前分类菜品，完整分类菜品保存在 this._tabsData 减少 setData 体积
    tabs: [], // [{ id, name, selectedCount }]
    activeTabId: '',
    currentDishes: [],
    searchKeyword: '',

    selectedList: [],
    selectedTotalCount: 0,

    showCartSheet: false,
    detailDish: null,
  },

  _tabsData: [],
  _allUniqueDishes: [],
  _selectedMap: {},
  _oldQtyMap: {},
  _menuDirty: false,

  onLoad(options) {
    const app = getApp();
    const gid = Number(options.gatheringId) || app.globalData.activeGatheringId;
    this.setData({
      gatheringId: gid,
      isNight: app.globalData.isNight,
      palette: app.globalData.palette,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
      uiCopy: app.globalData.uiCopy,
      controls: (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {},
    });
    syncNativeChrome(app.globalData.isNight, app.globalData.palette);
    if (gid) {
      this.loadMenu(gid);
    } else {
      this.setData({ loading: false, noGathering: true, gathering: null });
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

  /** 若改动过选菜且未点下一步直接返回，自动暂存草稿防误触丢失 */
  onUnload() {
    if (this._menuDirty && !this.data.isLocked && this.data.gatheringId) {
      const app = getApp();
      app.globalData.draftOrder = {
        gatheringId: this.data.gatheringId,
        items: Object.values(this._selectedMap).map((it) => ({
          dishId: it.dishId,
          dishName: it.name,
          countMode: it.countMode,
          quantity: it.quantity,
        })),
      };
    }
  },

  async loadMenu(gid) {
    this.setData({ loading: true });
    try {
      const data = await request({ url: `/api/mini/gatherings/${gid}/menu` });
      if (
        !data.gathering ||
        (data.gathering.status !== 'active' && data.gathering.status !== 'locked')
      ) {
        this.setData({
          loading: false,
          noGathering: true,
          gathering: null,
          tabs: [],
          currentDishes: [],
        });
        return;
      }
      const app = getApp();
      const copy = app.globalData.uiCopy;
      const controls = (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {};

      const normalizeDish = (d) =>
        Object.assign({}, d, {
          thumbFullUrl: d.thumbUrl ? resolveAssetUrl(d.thumbUrl) : '',
          imageFullUrl: d.imageUrl ? resolveAssetUrl(d.imageUrl) : '',
          firstChar: (d.name || '菜').slice(0, 1),
          selectedQty: 0,
        });

      const dishById = {};
      const categories = (data.categories || []).map((c) => {
        const dishes = (c.dishes || []).map((d) => {
          const nd = normalizeDish(d);
          dishById[nd.id] = nd;
          return nd;
        });
        return { id: `cat_${c.id}`, name: c.name, dishes };
      });

      const hotDishes = (data.hotDishes || []).map((d) =>
        Object.assign({}, dishById[d.id] || normalizeDish(d))
      );
      const fullTabs = [];
      if (controls.menuShowHotCategory && hotDishes.length > 0) {
        fullTabs.push({
          id: 'hot',
          name: copy.menuHotCategoryName || '大家已点',
          dishes: hotDishes,
        });
      }
      categories.forEach((c) => fullTabs.push(c));

      const oldQtyMap = {};
      if (data.myOrder && data.myOrder.items) {
        data.myOrder.items.forEach((it) => {
          if (it.dishId) oldQtyMap[it.dishId] = it.quantity;
        });
      }

      const draft = app.globalData.draftOrder;
      const seedItems =
        draft && draft.gatheringId === gid && Array.isArray(draft.items)
          ? draft.items
          : (data.myOrder && data.myOrder.items) || [];

      const selectedMap = {};
      seedItems.forEach((it) => {
        if (!it.dishId) return;
        const dishInfo = dishById[it.dishId];
        selectedMap[it.dishId] = {
          dishId: it.dishId,
          name: (dishInfo && dishInfo.name) || it.dishName || '菜品',
          countMode: (dishInfo && dishInfo.countMode) || it.countMode || 'vote',
          quantity: it.quantity || 1,
          thumbFullUrl: (dishInfo && dishInfo.thumbFullUrl) || '',
          firstChar: ((dishInfo && dishInfo.name) || it.dishName || '菜').slice(0, 1),
          isAvailable: dishInfo ? dishInfo.isAvailable : Boolean(it.isAvailable),
          oldQty: oldQtyMap[it.dishId] || 0,
        };
      });

      this._tabsData = fullTabs;
      this._allUniqueDishes = Object.values(dishById);
      this._selectedMap = selectedMap;
      this._oldQtyMap = oldQtyMap;

      const lightTabs = fullTabs.map((tab) => {
        let count = 0;
        tab.dishes.forEach((d) => {
          const sel = selectedMap[d.id];
          d.selectedQty = sel ? sel.quantity : 0;
          if (d.selectedQty > 0) count += 1;
        });
        return { id: tab.id, name: tab.name, selectedCount: count };
      });

      const activeTabId = fullTabs.length > 0 ? fullTabs[0].id : '';
      const selectedList = Object.values(selectedMap);

      this.setData({
        loading: false,
        noGathering: false,
        gathering: data.gathering,
        isLocked: data.gathering && data.gathering.status === 'locked',
        tabs: lightTabs,
        activeTabId,
        currentDishes: fullTabs.length > 0 ? fullTabs[0].dishes : [],
        selectedList,
        selectedTotalCount: selectedList.length,
      });
    } catch (e) {
      this.setData({ loading: false, noGathering: true, gathering: null });
    }
  },

  // 局部路径更新，仅传输发生变化的字段与当前列表项数量
  applyDishSelectionPatch(changedDishId) {
    const selectedMap = this._selectedMap;
    const patch = {};
    const isSearching = Boolean((this.data.searchKeyword || '').trim());

    this._tabsData.forEach((tab, tabIdx) => {
      let count = 0;
      tab.dishes.forEach((d, dishIdx) => {
        const nextQty = selectedMap[d.id] ? selectedMap[d.id].quantity : 0;
        if (d.selectedQty !== nextQty) {
          d.selectedQty = nextQty;
          if (!isSearching && tab.id === this.data.activeTabId) {
            patch[`currentDishes[${dishIdx}].selectedQty`] = nextQty;
          }
        }
        if (nextQty > 0) count += 1;
      });
      if (this.data.tabs[tabIdx] && this.data.tabs[tabIdx].selectedCount !== count) {
        patch[`tabs[${tabIdx}].selectedCount`] = count;
      }
    });

    // 搜索态下同步更新当前搜索结果中的数量
    if (isSearching && changedDishId !== undefined) {
      this.data.currentDishes.forEach((d, idx) => {
        if (d.id === changedDishId) {
          const nextQty = selectedMap[d.id] ? selectedMap[d.id].quantity : 0;
          patch[`currentDishes[${idx}].selectedQty`] = nextQty;
        }
      });
    } else if (isSearching && changedDishId === undefined) {
      // 清空购物车时刷新搜索列表
      this.data.currentDishes.forEach((d, idx) => {
        if (d.selectedQty !== 0) {
          patch[`currentDishes[${idx}].selectedQty`] = 0;
        }
      });
    }

    const selectedList = Object.values(selectedMap);
    patch.selectedList = selectedList;
    patch.selectedTotalCount = selectedList.length;
    if (selectedList.length === 0 && this.data.showCartSheet) {
      patch.showCartSheet = false;
    }

    if (changedDishId !== undefined && this.data.detailDish && this.data.detailDish.id === changedDishId) {
      patch['detailDish.selectedQty'] = selectedMap[changedDishId] ? selectedMap[changedDishId].quantity : 0;
    }

    this.setData(patch);
  },

  /** 本地关键词搜索菜品（按菜名/简介/标签/口味匹配，不发起网络请求） */
  onSearchInput(e) {
    const kw = (e.detail.value || '').trim();
    if (!kw) {
      const tab = this._tabsData.find((t) => t.id === this.data.activeTabId) || this._tabsData[0];
      this.setData({
        searchKeyword: '',
        currentDishes: tab ? tab.dishes : [],
      });
      return;
    }
    const lower = kw.toLowerCase();
    const matched = this._allUniqueDishes
      .filter((d) => {
        const text = [d.name, d.description, d.spicyLevel].concat(d.tags || []).join(' ').toLowerCase();
        return text.includes(lower);
      })
      .map((d) =>
        Object.assign({}, d, {
          selectedQty: this._selectedMap[d.id] ? this._selectedMap[d.id].quantity : 0,
        })
      );
    this.setData({
      searchKeyword: kw,
      currentDishes: matched,
    });
  },

  clearSearch() {
    const tab = this._tabsData.find((t) => t.id === this.data.activeTabId) || this._tabsData[0];
    this.setData({
      searchKeyword: '',
      currentDishes: tab ? tab.dishes : [],
    });
  },

  selectTab(e) {
    const id = e.currentTarget.dataset.id;
    if (id === this.data.activeTabId && !this.data.searchKeyword) return;
    const tab = this._tabsData.find((t) => t.id === id);
    this.setData({
      activeTabId: id,
      searchKeyword: '',
      currentDishes: tab ? tab.dishes : [],
    });
  },

  toggleVote(e) {
    if (this.data.noGathering || !this.data.gathering) {
      wx.showToast({ title: '当前没有进行中的聚会，暂时无法点餐', icon: 'none' });
      return;
    }
    if (this.data.isLocked) {
      wx.showToast({ title: '已开始备菜，暂不可修改菜品', icon: 'none' });
      return;
    }
    const dish = e.currentTarget.dataset.dish;
    const oldQty = this._oldQtyMap[dish.id] || 0;

    if (this._selectedMap[dish.id]) {
      delete this._selectedMap[dish.id];
    } else {
      if (!dish.isAvailable && oldQty === 0) {
        wx.showToast({ title: this.data.uiCopy.menuUnavailableLabel || '今天不供应', icon: 'none' });
        return;
      }
      this._selectedMap[dish.id] = {
        dishId: dish.id,
        name: dish.name,
        countMode: 'vote',
        quantity: 1,
        thumbFullUrl: dish.thumbFullUrl || '',
        firstChar: dish.firstChar || '菜',
        isAvailable: dish.isAvailable,
        oldQty,
      };
    }

    this._menuDirty = true;
    this.applyDishSelectionPatch(dish.id);
  },

  changePortion(e) {
    if (this.data.noGathering || !this.data.gathering) {
      wx.showToast({ title: '当前没有进行中的聚会，暂时无法点餐', icon: 'none' });
      return;
    }
    if (this.data.isLocked) {
      wx.showToast({ title: '已开始备菜，暂不可修改菜品', icon: 'none' });
      return;
    }
    const dish = e.currentTarget.dataset.dish;
    const delta = Number(e.currentTarget.dataset.delta);
    const cur = this._selectedMap[dish.id] ? this._selectedMap[dish.id].quantity : 0;
    const next = cur + delta;
    const oldQty = this._oldQtyMap[dish.id] || 0;

    if (next <= 0) {
      delete this._selectedMap[dish.id];
    } else if (next > 10) {
      wx.showToast({ title: '单道最多选择 10 份', icon: 'none' });
      return;
    } else {
      if (!dish.isAvailable && next > oldQty) {
        wx.showToast({ title: '该菜品今天已停供，无法增加份数', icon: 'none' });
        return;
      }
      this._selectedMap[dish.id] = {
        dishId: dish.id,
        name: dish.name,
        countMode: 'portion',
        quantity: next,
        thumbFullUrl: dish.thumbFullUrl || '',
        firstChar: dish.firstChar || '菜',
        isAvailable: dish.isAvailable,
        oldQty,
      };
    }

    this._menuDirty = true;
    this.applyDishSelectionPatch(dish.id);
  },

  openDetail(e) {
    const dish = e.currentTarget.dataset.dish;
    this.setData({ detailDish: dish });
  },

  closeDetail() {
    this.setData({ detailDish: null });
  },

  previewLargeImage() {
    const d = this.data.detailDish;
    if (!d) return;
    const url = d.imageFullUrl || d.thumbFullUrl;
    if (!url) return;
    wx.previewImage({
      urls: [url],
      current: url,
    });
  },

  toggleCartSheet() {
    if (this.data.selectedTotalCount === 0) return;
    this.setData({ showCartSheet: !this.data.showCartSheet });
  },

  closeCartSheet() {
    this.setData({ showCartSheet: false });
  },

  removeFromCart(e) {
    if (this.data.isLocked) return;
    const dishId = Number(e.currentTarget.dataset.id);
    delete this._selectedMap[dishId];
    this._menuDirty = true;
    this.applyDishSelectionPatch(dishId);
  },

  clearCart() {
    if (this.data.isLocked) return;
    this._selectedMap = {};
    this._menuDirty = true;
    this.applyDishSelectionPatch();
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },

  goNext() {
    if (this.data.noGathering || !this.data.gathering) {
      wx.showToast({ title: '当前没有进行中的聚会，暂时无法点餐', icon: 'none' });
      return;
    }
    const app = getApp();
    this._menuDirty = false;
    app.globalData.draftOrder = {
      gatheringId: this.data.gatheringId,
      items: this.data.selectedList.map((it) => ({
        dishId: it.dishId,
        dishName: it.name,
        countMode: it.countMode,
        quantity: it.quantity,
      })),
    };
    wx.navigateTo({
      url: `/pages/activity/activity?gatheringId=${this.data.gatheringId}`,
    });
  },
});
