/**
 * 小程序端跨页面共享格式化与 TabBar 同步辅助工具
 */

/** 根据赴约状态码与后台动态文案返回对应展示文字 */
function getRsvpLabel(rsvpStatus, uiCopy) {
  const copy = uiCopy || {};
  if (rsvpStatus === 'going') return copy.rsvpGoingLabel || '欣然赴约';
  if (rsvpStatus === 'maybe') return copy.rsvpMaybeLabel || '还在确认';
  return copy.rsvpDeclinedLabel || '这次来不了';
}

/** 将回执菜品明细列表格式化为单行可读摘要（按份模式附带 xN） */
function formatDishItemsSummary(items) {
  return (items || [])
    .map((i) => (i.countMode === 'portion' ? `${i.dishName} x${i.quantity}` : i.dishName))
    .join('、');
}

/** 同步当前 Tab 页对应的自定义 TabBar 选中态与主题 */
function syncPageTabBar(pageCtx, selectedIndex) {
  if (pageCtx && typeof pageCtx.getTabBar === 'function' && pageCtx.getTabBar()) {
    pageCtx.getTabBar().syncState(selectedIndex);
  }
}

/** 控制自定义 TabBar 临时显隐（供 Tab 页弹出底部抽屉时防遮挡） */
function setPageTabBarHidden(pageCtx, hidden) {
  if (pageCtx && typeof pageCtx.getTabBar === 'function' && pageCtx.getTabBar()) {
    const bar = pageCtx.getTabBar();
    if (typeof bar.setHidden === 'function') {
      bar.setHidden(hidden);
    }
  }
}

module.exports = {
  getRsvpLabel,
  formatDishItemsSummary,
  syncPageTabBar,
  setPageTabBarHidden,
};
