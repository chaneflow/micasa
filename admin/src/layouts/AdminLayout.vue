<template>
  <n-layout has-sider class="admin-shell" :class="{ 'is-desktop': !isMobile }">
    <n-layout-sider
      v-if="!isMobile"
      bordered
      :width="232"
      class="admin-sider"
      content-style="padding: 20px 14px 16px; display: flex; flex-direction: column; height: 100%; box-sizing: border-box;"
    >
      <div class="brand-box">
        <div class="mi-overline">Mi Casa</div>
        <div class="brand-cn">欢迎来到我家</div>
      </div>

      <div class="sider-menu-wrap">
        <n-menu
          :value="activeKey"
          :options="menuOptions"
          @update:value="handleSelect"
        />
      </div>

      <div class="sider-footer">
        <div class="palette-bar">
          <button
            v-for="item in filmPalettes"
            :key="item.key"
            type="button"
            class="palette-chip"
            :class="{ 'is-active': palette === item.key }"
            :title="item.fullLabel"
            @click="setPalette(item.key)"
          >
            <span class="palette-dot" :style="{ backgroundColor: item.swatch }"></span>
            <span>{{ item.label }}</span>
          </button>
        </div>
        <n-button quaternary block size="small" @click="toggleTheme">
          {{ isNight ? '切换日间相纸' : '切换夜宴深色' }}
        </n-button>
        <n-button quaternary block size="small" @click="handleLogout">
          退出管理后台
        </n-button>
      </div>
    </n-layout-sider>

    <n-layout class="admin-main" :native-scrollbar="true">
      <n-layout-header v-if="isMobile" bordered class="mobile-header">
        <div class="mobile-header-left">
          <n-button size="small" secondary @click="drawerOpen = true">菜单</n-button>
          <div>
            <span class="mi-overline">Mi Casa</span>
            <span class="mobile-title">管理后台</span>
          </div>
        </div>
        <n-button size="small" quaternary @click="toggleTheme">
          {{ isNight ? '日间' : '夜宴' }}
        </n-button>
      </n-layout-header>

      <n-layout-content content-style="padding: 20px; max-width: 1280px; margin: 0 auto; width: 100%;">
        <router-view />
      </n-layout-content>
    </n-layout>

    <n-drawer v-model:show="drawerOpen" placement="left" :width="240">
      <n-drawer-content title="Mi Casa 管理后台" closable>
        <n-menu :value="activeKey" :options="menuOptions" @update:value="handleSelectMobile" />
        <div class="palette-bar" style="margin-top: 20px">
          <button
            v-for="item in filmPalettes"
            :key="item.key"
            type="button"
            class="palette-chip"
            :class="{ 'is-active': palette === item.key }"
            :title="item.fullLabel"
            @click="setPalette(item.key)"
          >
            <span class="palette-dot" :style="{ backgroundColor: item.swatch }"></span>
            <span>{{ item.label }}</span>
          </button>
        </div>
        <div style="margin-top: 16px">
          <n-button block secondary @click="handleLogout">退出登录</n-button>
        </div>
      </n-drawer-content>
    </n-drawer>
  </n-layout>
</template>

<script setup>
/**
 * 管理后台主布局壳
 * 桌面端展示固定侧边导航栏，窄屏（< 840px）自动切换为顶部吸顶栏 + 左侧滑出抽屉菜单。
 */
import { ref, computed, h, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  NLayout,
  NLayoutSider,
  NLayoutHeader,
  NLayoutContent,
  NMenu,
  NButton,
  NDrawer,
  NDrawerContent,
} from 'naive-ui';
import { useAdminTheme } from '../theme.js';
import { setAdminToken } from '../api/http.js';
import { pendingDropInCount, refreshPendingDropInCount } from '../api/admin.js';

const route = useRoute();
const router = useRouter();
const { isNight, palette, filmPalettes, toggleTheme, setPalette } = useAdminTheme();

const drawerOpen = ref(false);
const windowWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1200);
const isMobile = computed(() => windowWidth.value < 840);
let badgeTimer = null;

function onResize() {
  windowWidth.value = window.innerWidth;
}

onMounted(() => {
  window.addEventListener('resize', onResize);
  refreshPendingDropInCount();
  badgeTimer = setInterval(refreshPendingDropInCount, 30000);
});
onUnmounted(() => {
  window.removeEventListener('resize', onResize);
  if (badgeTimer) clearInterval(badgeTimer);
});

const menuOptions = computed(() => [
  {
    label: () =>
      pendingDropInCount.value > 0
        ? h(
            'div',
            { style: 'display:flex;align-items:center;justify-content:space-between;width:100%;gap:8px;' },
            [
              h('span', null, '聚会工作台'),
              h(
                'span',
                { class: 'mi-pill mi-pill-primary', style: 'padding:0 6px;font-size:11px;line-height:18px;' },
                String(pendingDropInCount.value)
              ),
            ]
          )
        : '聚会工作台',
    key: 'dashboard',
  },
  { label: '聚会场次', key: 'gatherings' },
  { label: '菜品与分类', key: 'dishes' },
  { label: '预设活动', key: 'activities' },
  { label: '来客档案', key: 'users' },
  { label: '到家指南', key: 'guide' },
  { label: '前端配置与运维', key: 'settings' },
]);

const activeKey = computed(() => String(route.name || 'dashboard'));

function handleSelect(key) {
  router.push(`/${key}`);
}

function handleSelectMobile(key) {
  drawerOpen.value = false;
  router.push(`/${key}`);
}

function handleLogout() {
  setAdminToken('');
  router.replace('/login');
}
</script>

<style scoped>
.admin-shell {
  min-height: 100vh;
}
.admin-shell.is-desktop {
  height: 100vh;
  overflow: hidden;
}
.admin-sider {
  height: 100vh;
}
.admin-shell.is-desktop .admin-main {
  height: 100vh;
}
.brand-box {
  padding: 6px 12px 20px;
  border-bottom: 1px solid var(--c-line);
  margin-bottom: 12px;
  flex-shrink: 0;
}
.sider-menu-wrap {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.brand-cn {
  font-size: 18px;
  font-weight: 600;
  color: var(--c-ink);
  margin-top: 2px;
}
.sider-footer {
  flex-shrink: 0;
  margin-top: auto;
  border-top: 1px solid var(--c-line);
  padding-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.palette-bar {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.palette-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  background-color: var(--c-surface);
  color: var(--c-ink-2);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: all 160ms ease;
}
.palette-chip:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
.palette-chip.is-active {
  background-color: var(--c-primary-tint);
  border-color: var(--c-primary-fill);
  color: var(--c-primary-text);
}
.palette-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}
.mobile-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  position: sticky;
  top: 0;
  z-index: 20;
}
.mobile-header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.mobile-title {
  margin-left: 8px;
  font-size: 15px;
  font-weight: 600;
}
</style>
