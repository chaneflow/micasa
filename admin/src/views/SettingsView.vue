<template>
  <div>
    <div class="mi-page-header">
      <div>
        <div class="mi-overline">CONFIGURATION CENTER</div>
        <h1 class="mi-page-title">前端配置与系统运维</h1>
      </div>
      <n-space align="center">
        <span v-if="isDirty" class="mi-pill mi-pill-malt">有未保存修改</span>
        <n-button type="primary" :loading="saving" @click="saveAll">保存当前全部配置</n-button>
      </n-space>
    </div>

    <n-spin :show="loading">
      <n-tabs type="line" animated v-if="loaded">
        <!-- Tab 1: 模块编排与页面控件开关 -->
        <n-tab-pane name="modules" tab="模块编排与控件开关">
          <n-grid cols="1 l:2" :x-gap="16" :y-gap="16" responsive="screen">
            <n-grid-item>
              <n-card title="首页区块启停与顺序" size="small" style="margin-bottom: 16px">
                <div v-for="(sec, idx) in moduleConfig.homeSections" :key="sec.key" class="cfg-row">
                  <n-switch v-model:value="sec.enabled" size="small" />
                  <span style="flex: 1; font-weight: 500">{{ sec.label }}</span>
                  <span class="mi-overline" style="font-size: 11px">{{ sec.key }}</span>
                  <n-button size="tiny" quaternary :disabled="idx === 0" @click="moveItem(moduleConfig.homeSections, idx, -1)">上移</n-button>
                  <n-button size="tiny" quaternary :disabled="idx === moduleConfig.homeSections.length - 1" @click="moveItem(moduleConfig.homeSections, idx, 1)">下移</n-button>
                </div>
              </n-card>

              <n-card title="首页 01/02/03 核心入口列表（支持增删改排）" size="small">
                <template #header-extra>
                  <n-button size="tiny" secondary @click="addHomeEntry">+ 新增入口</n-button>
                </template>
                <div v-for="(entry, idx) in moduleConfig.homeEntries" :key="entry.id" class="entry-edit-card">
                  <n-space align="center" justify="space-between" style="margin-bottom: 8px">
                    <n-space align="center" size="small">
                      <n-switch v-model:value="entry.enabled" size="small" />
                      <n-input v-model:value="entry.indexLabel" size="small" style="width: 68px" placeholder="01" />
                      <n-input v-model:value="entry.title" size="small" style="width: 160px" placeholder="入口标题" />
                    </n-space>
                    <n-space size="small">
                      <n-button size="tiny" quaternary :disabled="idx === 0" @click="moveItem(moduleConfig.homeEntries, idx, -1)">上移</n-button>
                      <n-button size="tiny" quaternary :disabled="idx === moduleConfig.homeEntries.length - 1" @click="moveItem(moduleConfig.homeEntries, idx, 1)">下移</n-button>
                      <n-button size="tiny" quaternary type="error" @click="moduleConfig.homeEntries.splice(idx, 1)">删除</n-button>
                    </n-space>
                  </n-space>
                  <n-grid cols="2" :x-gap="8">
                    <n-grid-item>
                      <n-input v-model:value="entry.subtitle" size="small" placeholder="入口副标题说明" />
                    </n-grid-item>
                    <n-grid-item>
                      <n-select
                        v-model:value="entry.target"
                        size="small"
                        :options="[
                          { label: '跳转：双栏选菜页', value: 'menu' },
                          { label: '跳转：活动与确认页', value: 'activity' },
                          { label: '跳转：今晚的餐桌', value: 'wall' },
                          { label: '跳转：我的页面', value: 'profile' },
                        ]"
                      />
                    </n-grid-item>
                  </n-grid>
                </div>
              </n-card>
            </n-grid-item>

            <n-grid-item>
              <n-card title="页面细粒度控件开关" size="small" style="margin-bottom: 16px">
                <div v-for="item in controlLabels" :key="item.key" class="cfg-row">
                  <div style="flex: 1">
                    <div style="font-weight: 500">{{ item.label }}</div>
                    <div style="font-size: 12px; color: var(--c-ink-2)">{{ item.desc }}</div>
                  </div>
                  <n-switch v-model:value="moduleConfig.controls[item.key]" />
                </div>
              </n-card>

              <n-card title="主题与视觉全局选项" size="small">
                <n-form label-placement="top">
                  <n-form-item label="小程序默认外观主题">
                    <n-select
                      v-model:value="moduleConfig.defaultTheme"
                      :options="[
                        { label: '日间相纸 (light)', value: 'light' },
                        { label: '夜宴深色 (night)', value: 'night' },
                        { label: '跟随系统 (system)', value: 'system' },
                      ]"
                    />
                  </n-form-item>
                  <n-form-item label="菜品照片上传自动降饱和（统一暖调莫兰迪观感）">
                    <n-switch v-model:value="moduleConfig.dishImageDesaturate" />
                  </n-form-item>
                </n-form>
              </n-card>
            </n-grid-item>
          </n-grid>
        </n-tab-pane>

        <!-- Tab 2: 全部字典库 CRUD -->
        <n-tab-pane name="dicts" tab="字典库与厨房进度">
          <n-grid cols="1 l:2" :x-gap="16" :y-gap="16" responsive="screen">
            <n-grid-item>
              <n-card title="标签与快捷选项字典" size="small">
                <n-form label-placement="top">
                  <n-form-item label="预设忌口标签库">
                    <n-dynamic-tags v-model:value="dictionaries.dietaryTags" />
                  </n-form-item>
                  <n-form-item label="菜品口味 / 冷热属性字典">
                    <n-dynamic-tags v-model:value="dictionaries.spicyLevels" />
                  </n-form-item>
                  <n-form-item label="菜品推荐标签库">
                    <n-dynamic-tags v-model:value="dictionaries.dishTags" />
                  </n-form-item>
                  <n-form-item label="预计到达时间（ETA）快捷芯片">
                    <n-dynamic-tags v-model:value="dictionaries.etaOptions" />
                  </n-form-item>
                </n-form>
              </n-card>
            </n-grid-item>

            <n-grid-item>
              <n-card title="厨房进度阶段字典（支持配置自动锁菜）" size="small">
                <template #header-extra>
                  <n-button size="tiny" secondary @click="addKitchenStage">+ 新增阶段</n-button>
                </template>
                <div v-for="(st, idx) in dictionaries.kitchenStages" :key="idx" class="entry-edit-card">
                  <n-space align="center" wrap>
                    <n-input v-model:value="st.key" size="small" style="width: 110px" placeholder="英文 key" />
                    <n-input v-model:value="st.label" size="small" style="width: 180px" placeholder="展示文案" />
                    <n-input-number v-model:value="st.sortOrder" size="small" :min="1" placeholder="顺序" style="width: 84px" />
                    <n-checkbox v-model:checked="st.autoLockMenu">自动锁菜</n-checkbox>
                    <n-button
                      size="tiny"
                      quaternary
                      type="error"
                      :disabled="dictionaries.kitchenStages.length <= 1"
                      @click="removeKitchenStage(idx)"
                    >
                      删除
                    </n-button>
                  </n-space>
                </div>
              </n-card>
            </n-grid-item>
          </n-grid>
        </n-tab-pane>

        <!-- Tab 3: 全站文字内容 CRUD -->
        <n-tab-pane name="copy" tab="全站文案内容">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; flex-wrap: wrap; gap: 10px">
            <n-input
              v-model:value="copySearch"
              clearable
              placeholder="搜索文案说明或当前文字（例如：留座 / 锁单 / 首页）"
              style="max-width: 380px"
            />
            <n-button size="small" secondary type="warning" @click="confirmResetCopy">
              一键恢复出厂默认文案
            </n-button>
          </div>

          <n-empty v-if="filteredCopyGroups.length === 0" description="未找到匹配的文案配置项" style="padding: 40px 0" />

          <n-grid v-else cols="1 l:2" :x-gap="16" :y-gap="16" responsive="screen">
            <n-grid-item v-for="group in filteredCopyGroups" :key="group.title">
              <n-card :title="group.title" size="small">
                <n-form label-placement="top" size="small">
                  <n-form-item v-for="field in group.fields" :key="field.key" :label="field.label">
                    <n-input v-model:value="uiCopy[field.key]" />
                  </n-form-item>
                </n-form>
              </n-card>
            </n-grid-item>
          </n-grid>
        </n-tab-pane>

        <!-- Tab 4: Webhook 通知与 SQLite 热备份 -->
        <n-tab-pane name="ops" tab="Webhook 与在线热备份">
          <n-grid cols="1 l:2" :x-gap="16" :y-gap="16" responsive="screen">
            <n-grid-item>
              <n-card title="新单 / 改单 Webhook 推送" size="small">
                <n-form label-placement="top">
                  <n-form-item label="启用 Webhook 推送">
                    <n-switch v-model:value="webhookConfig.enabled" />
                  </n-form-item>
                  <n-form-item label="渠道格式预设">
                    <n-select
                      v-model:value="webhookConfig.channel"
                      :options="[
                        { label: 'Bark (iOS 推送)', value: 'bark' },
                        { label: '飞书机器人', value: 'feishu' },
                        { label: '企业微信机器人', value: 'wecom' },
                        { label: '通用 JSON Webhook', value: 'custom' },
                      ]"
                    />
                  </n-form-item>
                  <n-form-item label="目标 Webhook URL">
                    <n-input v-model:value="webhookConfig.url" placeholder="https://..." />
                  </n-form-item>
                  <n-form-item v-if="webhookConfig.channel === 'custom'" label="自定义校验 Secret（可选，写入 X-MiCasa-Secret 头）">
                    <n-input v-model:value="webhookConfig.secret" />
                  </n-form-item>
                  <n-form-item label="触发事件">
                    <n-space wrap>
                      <n-checkbox v-model:checked="webhookConfig.onOrderCreate">新赴约提交</n-checkbox>
                      <n-checkbox v-model:checked="webhookConfig.onOrderUpdate">来客修改回执</n-checkbox>
                      <n-checkbox v-model:checked="webhookConfig.onOrderCancel">来客取消赴约</n-checkbox>
                      <n-checkbox v-model:checked="webhookConfig.onDropInRequest">客人临时起意申请</n-checkbox>
                    </n-space>
                  </n-form-item>
                  <n-button secondary :loading="testingWebhook" @click="testWebhook">
                    发送测试通知（5s 超时保护）
                  </n-button>
                </n-form>
              </n-card>
            </n-grid-item>

            <n-grid-item>
              <n-space vertical :size="16">
                <n-card title="SQLite 在线一致性热备份" size="small">
                  <p style="font-size: 13px; color: var(--c-ink-2); margin-top: 0">
                    调用 better-sqlite3 原生 <code>db.backup()</code> 在线生成一致性数据库快照，并连同全部已上传的菜品与封面 WebP 图片打包为 ZIP 下载，无需停机。
                  </p>
                  <n-button type="primary" :loading="backingUp" @click="downloadBackup">
                    一键导出完整热备份包 (.zip)
                  </n-button>
                </n-card>

                <n-card title="存储概览与孤儿图片清理" size="small">
                  <template #header-extra>
                    <n-button size="tiny" quaternary @click="loadOpsStats">刷新</n-button>
                  </template>
                  <div v-if="opsStats" style="font-size: 13px; color: var(--c-ink-2); line-height: 1.9">
                    <div>
                      数据量：<strong>{{ opsStats.counts.gatherings }}</strong> 场聚会 ·
                      <strong>{{ opsStats.counts.dishes }}</strong> 道菜 ·
                      <strong>{{ opsStats.counts.users }}</strong> 位来客 ·
                      <strong>{{ opsStats.counts.orders }}</strong> 条有效回执
                    </div>
                    <div>
                      磁盘占用：数据库 <strong>{{ formatBytes(opsStats.dbBytes) }}</strong> ·
                      图片目录 <strong>{{ formatBytes(opsStats.uploadsBytes) }}</strong>（共 {{ opsStats.uploadFileCount }} 个文件）
                    </div>
                    <div>
                      自动本地快照：<strong>{{ opsStats.backupCount || 0 }}</strong> 份（{{ formatBytes(opsStats.backupBytes || 0) }}，场次归档或每周自动存至 <code>data/backups/</code>，保留最新 5 份）
                    </div>
                    <div style="margin-bottom: 12px">
                      未引用孤儿图片：<strong>{{ opsStats.orphanCount }}</strong> 个（可释放 {{ formatBytes(opsStats.orphanBytes) }}，60 秒内新上传文件自动跳过）
                    </div>
                    <n-button
                      size="small"
                      secondary
                      :disabled="opsStats.orphanCount === 0"
                      :loading="cleaningOrphans"
                      @click="cleanupOrphans"
                    >
                      一键清理孤儿图片
                    </n-button>
                  </div>
                </n-card>
              </n-space>
            </n-grid-item>
          </n-grid>
        </n-tab-pane>
      </n-tabs>
    </n-spin>
  </div>
</template>

<script setup>
/**
 * 前端配置中枢与系统运维视图
 * 统一管理首页区块与入口编排、19 项控件开关、5 类字典库、全站文案分组编辑与恢复、
 * Webhook 通知测试及 SQLite 在线热备份 ZIP 导出。
 */
import { ref, computed, onMounted } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import {
  NButton,
  NCard,
  NCheckbox,
  NDynamicTags,
  NEmpty,
  NForm,
  NFormItem,
  NGrid,
  NGridItem,
  NInput,
  NInputNumber,
  NSelect,
  NSpace,
  NSpin,
  NSwitch,
  NTabs,
  NTabPane,
  useMessage,
  useDialog,
} from 'naive-ui';
import { adminApi } from '../api/admin.js';
import { PAGE_CONTROL_DEFS } from '../constants/labels.js';

const message = useMessage();
const dialog = useDialog();

const loading = ref(false);
const loaded = ref(false);
const saving = ref(false);
const testingWebhook = ref(false);
const backingUp = ref(false);
const cleaningOrphans = ref(false);
const copySearch = ref('');
const opsStats = ref(null);
const savedSnapshot = ref('');

const uiCopy = ref({});
const moduleConfig = ref({ homeSections: [], homeEntries: [], controls: {}, defaultTheme: 'light', dishImageDesaturate: false });
const dictionaries = ref({ dietaryTags: [], spicyLevels: [], dishTags: [], etaOptions: [], kitchenStages: [] });
const webhookConfig = ref({
  enabled: false,
  channel: 'custom',
  url: '',
  secret: '',
  onOrderCreate: true,
  onOrderUpdate: true,
  onOrderCancel: true,
  onDropInRequest: true,
});

function buildCurrentSnapshot() {
  return JSON.stringify({
    uiCopy: uiCopy.value,
    moduleConfig: moduleConfig.value,
    dictionaries: dictionaries.value,
    webhookConfig: webhookConfig.value,
  });
}

/** 实时检测当前配置是否存在未保存修改 */
const isDirty = computed(() => loaded.value && buildCurrentSnapshot() !== savedSnapshot.value);

const controlLabels = PAGE_CONTROL_DEFS;

const copyGroups = [
  {
    title: '全局品牌与底部导航',
    fields: [
      { key: 'brandTitle', label: '中文主标题' },
      { key: 'brandSubtitle', label: '英文衬线品牌副标' },
      { key: 'tabHome', label: '底部导航 1（首页）' },
      { key: 'tabWall', label: '底部导航 2（今晚的餐桌）' },
      { key: 'tabProfile', label: '底部导航 3（我的）' },
    ],
  },
  {
    title: '微信登录、首次登记与口令门禁',
    fields: [
      { key: 'loginLead', label: '微信登录页顶部引导语' },
      { key: 'loginWelcomeTitle', label: '微信登录卡片标题' },
      { key: 'loginWelcomeDesc', label: '微信登录卡片说明' },
      { key: 'loginSubmitBtn', label: '微信一键快速登录按钮' },
      { key: 'registerTitle', label: '登记页主标题' },
      { key: 'registerSubtitle', label: '登记页副标题' },
      { key: 'registerInputPlaceholder', label: '姓名输入框占位符' },
      { key: 'registerDietaryTitle', label: '常用忌口区标题' },
      { key: 'registerDietaryNotePlaceholder', label: '常用忌口补充输入框占位符' },
      { key: 'registerPrivacyNotice', label: '实名用途与隐私说明' },
      { key: 'registerInviteRequiredTip', label: '强邀请制新客门禁提示语' },
      { key: 'registerSubmitBtn', label: '登记提交主按钮' },
      { key: 'inviteCodeTitle', label: '口令弹窗标题' },
      { key: 'inviteCodeSubtitle', label: '口令弹窗副标题' },
      { key: 'inviteCodePlaceholder', label: '口令输入框占位符' },
      { key: 'inviteCodeSubmitBtn', label: '口令确认按钮' },
    ],
  },
  {
    title: '欢迎首页与分享卡片',
    fields: [
      { key: 'homeHostBarTitle', label: '主人快捷面板顶栏标题' },
      { key: 'homeMainCta', label: '首页主按钮（未提交态）' },
      { key: 'homeUpdateCta', label: '首页主按钮（已提交态）' },
      { key: 'homeDeclineLink', label: '缺席留言弱链接文字' },
      { key: 'homeGuideOverline', label: '到家指南英文 Overline' },
      { key: 'homeGuideTitle', label: '到家指南标题' },
      { key: 'homeGuideNavBtn', label: '地图导航按钮文字' },
      { key: 'homeLockedBadge', label: '锁单状态标签文字' },
      { key: 'homeEmptyGatheringTitle', label: '无开放聚会空状态主标题' },
      { key: 'homeEmptyGatheringDesc', label: '无开放聚会空状态说明' },
      { key: 'homeScheduleOverline', label: '首页近期排期英文 Overline' },
      { key: 'homeScheduleTitle', label: '首页近期排期区块标题' },
      { key: 'homeDropInBtn', label: '临时起意想来做客按钮文字' },
      { key: 'homeDropInTitle', label: '临时起意预约抽屉标题' },
      { key: 'homeDropInSubtitle', label: '临时起意预约抽屉说明' },
      { key: 'shareTitleTemplate', label: '微信分享卡片标题模板（支持 {hostName} {title}）' },
    ],
  },
  {
    title: '双栏选菜页',
    fields: [
      { key: 'menuOverline', label: '选菜页英文 Overline' },
      { key: 'menuTitle', label: '选菜页标题' },
      { key: 'menuLockedBanner', label: '锁单顶部提示横幅' },
      { key: 'menuHotCategoryName', label: '聚合分类名称' },
      { key: 'menuUnavailableLabel', label: '停供菜品角标' },
      { key: 'menuLockedItemTip', label: '锁单态菜品控件替换提示' },
      { key: 'menuSelectedPrefix', label: '底部悬浮条已选数量前缀' },
      { key: 'menuNextBtn', label: '悬浮条右侧按钮文字' },
      { key: 'menuEmptyTip', label: '菜单为空提示语' },
    ],
  },
  {
    title: '活动与行程确认页',
    fields: [
      { key: 'activityOverline', label: '活动页英文 Overline' },
      { key: 'activityTitle', label: '活动页标题' },
      { key: 'rsvpGoingLabel', label: '赴约态文案（going）' },
      { key: 'rsvpMaybeLabel', label: '待定态文案（maybe）' },
      { key: 'rsvpDeclinedLabel', label: '缺席态文案（declined）' },
      { key: 'activitySectionTitle', label: '预设活动区标题' },
      { key: 'partySizeLabel', label: '同行人数标签' },
      { key: 'etaLabel', label: '预计到达时间标签' },
      { key: 'dietarySectionTitle', label: '本场忌口区标题' },
      { key: 'customActivityTitle', label: '自由定制区标题' },
      { key: 'customActivityPlaceholder', label: '自由定制框占位符' },
      { key: 'remarkTitle', label: '给主人留言区标题' },
      { key: 'remarkPlaceholder', label: '赴约/待定留言输入框占位符' },
      { key: 'declinedRemarkPlaceholder', label: '缺席祝福留言输入框占位符' },
      { key: 'submitCreateBtn', label: '首次提交主按钮' },
      { key: 'submitUpdateBtn', label: '二次修改主按钮' },
      { key: 'confirmSheetTitle', label: '提交成功抽屉标题' },
      { key: 'confirmSheetSubtitle', label: '提交成功抽屉副标题说明' },
      { key: 'confirmSheetWallBtn', label: '提交成功抽屉跳转按钮' },
    ],
  },
  {
    title: '今晚的餐桌与我的页面',
    fields: [
      { key: 'wallOverline', label: '菜单墙英文 Overline' },
      { key: 'wallTitle', label: '菜单墙主标题' },
      { key: 'wallEmptyTip', label: '空菜单墙提示语' },
      { key: 'wallNoGatheringTitle', label: '无聚会时菜单墙标题' },
      { key: 'wallNoGatheringDesc', label: '无聚会时菜单墙说明' },
      { key: 'wallDishSectionTitle', label: '菜单墙菜品热度区标题' },
      { key: 'wallGuestSectionTitle', label: '菜单墙赴约嘉宾区标题' },
      { key: 'wallDeclinedCollapseTitle', label: '待定/缺席折叠区标题' },
      { key: 'wallMyEditLink', label: '本人卡片修改链接文字' },
      { key: 'profileOverline', label: '我的页英文 Overline' },
      { key: 'profileTitle', label: '我的页标题' },
      { key: 'profileMyPlanTitle', label: '本场我的安排标题' },
      { key: 'profileThemeTitle', label: '外观主题区标题' },
      { key: 'profileHistoryTitle', label: '往期做客记录标题' },
      { key: 'profileHistoryEmpty', label: '无往期做客记录空状态提示' },
      { key: 'profileCancelBtn', label: '取消赴约按钮文字' },
      { key: 'profileHostBindTitle', label: '主人身份绑定入口文字' },
    ],
  },
];

const mappedCopyKeySet = new Set(copyGroups.flatMap((g) => g.fields.map((f) => f.key)));

/** 自动兜底尚未手工归组的扩展 ui_copy 字段，确保后台始终 100% 覆盖全部文案项 */
const allCopyGroups = computed(() => {
  const extraKeys = Object.keys(uiCopy.value || {}).filter((k) => !mappedCopyKeySet.has(k));
  if (extraKeys.length === 0) return copyGroups;
  return [
    ...copyGroups,
    {
      title: '其他扩展文案',
      fields: extraKeys.map((k) => ({ key: k, label: k })),
    },
  ];
});

/** 按关键词实时过滤文案分组与字段 */
const filteredCopyGroups = computed(() => {
  const kw = copySearch.value.trim().toLowerCase();
  if (!kw) return allCopyGroups.value;
  return allCopyGroups.value
    .map((group) => ({
      title: group.title,
      fields: group.fields.filter((f) => {
        const curVal = String(uiCopy.value[f.key] || '').toLowerCase();
        return (
          f.label.toLowerCase().includes(kw) ||
          f.key.toLowerCase().includes(kw) ||
          curVal.includes(kw) ||
          group.title.toLowerCase().includes(kw)
        );
      }),
    }))
    .filter((g) => g.fields.length > 0);
});

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

async function loadOpsStats() {
  try {
    opsStats.value = await adminApi.getOpsStats();
  } catch {
    // 静默忽略，避免阻塞主配置加载
  }
}

async function cleanupOrphans() {
  cleaningOrphans.value = true;
  try {
    const res = await adminApi.cleanupOrphanUploads();
    message.success(`已清理 ${res.deletedCount} 个孤儿图片，释放 ${formatBytes(res.freedBytes)}`);
    await loadOpsStats();
  } finally {
    cleaningOrphans.value = false;
  }
}

async function loadSettings() {
  loading.value = true;
  try {
    const data = await adminApi.getSettings();
    uiCopy.value = { ...data.ui_copy };
    moduleConfig.value = JSON.parse(JSON.stringify(data.module_config));
    dictionaries.value = JSON.parse(JSON.stringify(data.dictionaries));
    webhookConfig.value = { ...data.webhook_config };
    loaded.value = true;
    savedSnapshot.value = buildCurrentSnapshot();
  } finally {
    loading.value = false;
  }
}

function moveItem(arr, index, delta) {
  const target = index + delta;
  if (target < 0 || target >= arr.length) return;
  const [item] = arr.splice(index, 1);
  arr.splice(target, 0, item);
}

function addHomeEntry() {
  const nextNum = String(moduleConfig.value.homeEntries.length + 1).padStart(2, '0');
  moduleConfig.value.homeEntries.push({
    id: `entry-${Date.now()}`,
    indexLabel: nextNum,
    title: '新入口',
    subtitle: '',
    target: 'menu',
    enabled: true,
  });
}

function addKitchenStage() {
  const nextOrder = dictionaries.value.kitchenStages.length + 1;
  dictionaries.value.kitchenStages.push({
    key: `stage_${nextOrder}`,
    label: '新阶段',
    sortOrder: nextOrder,
    autoLockMenu: false,
  });
}

function removeKitchenStage(idx) {
  dictionaries.value.kitchenStages.splice(idx, 1);
  dictionaries.value.kitchenStages.forEach((st, i) => {
    st.sortOrder = i + 1;
  });
}

async function saveAll() {
  saving.value = true;
  try {
    const res = await adminApi.updateSettings({
      ui_copy: uiCopy.value,
      module_config: moduleConfig.value,
      dictionaries: dictionaries.value,
      webhook_config: webhookConfig.value,
    });
    uiCopy.value = { ...res.ui_copy };
    moduleConfig.value = JSON.parse(JSON.stringify(res.module_config));
    dictionaries.value = JSON.parse(JSON.stringify(res.dictionaries));
    webhookConfig.value = { ...res.webhook_config };
    savedSnapshot.value = buildCurrentSnapshot();
    message.success('全站配置已保存并即时生效');
  } finally {
    saving.value = false;
  }
}

function confirmResetCopy() {
  dialog.warning({
    title: '恢复出厂默认文案',
    content: '确定将全站所有文字内容重置为系统出厂默认文案吗？',
    positiveText: '确认恢复',
    negativeText: '取消',
    onPositiveClick: async () => {
      const res = await adminApi.resetUiCopy();
      uiCopy.value = { ...res.ui_copy };
      savedSnapshot.value = buildCurrentSnapshot();
      message.success('已恢复出厂默认文案');
    },
  });
}

async function testWebhook() {
  testingWebhook.value = true;
  try {
    await adminApi.testWebhook(webhookConfig.value);
    message.success('测试通知发送成功');
  } finally {
    testingWebhook.value = false;
  }
}

async function downloadBackup() {
  backingUp.value = true;
  try {
    const blob = await adminApi.downloadBackupBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `micasa-backup-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    message.success('热备份包已开始下载');
  } finally {
    backingUp.value = false;
  }
}

// 离开配置页时若存在未保存修改则弹窗确认，防止误丢改动
onBeforeRouteLeave(() => {
  if (!isDirty.value) return true;
  return new Promise((resolve) => {
    dialog.warning({
      title: '尚有未保存的配置修改',
      content: '离开当前页面将丢失尚未保存的配置改动，确定离开吗？',
      positiveText: '放弃修改并离开',
      negativeText: '留下保存',
      onPositiveClick: () => resolve(true),
      onNegativeClick: () => resolve(false),
      onClose: () => resolve(false),
    });
  });
});

onMounted(() => {
  loadSettings();
  loadOpsStats();
});
</script>

<style scoped>
.cfg-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--c-line);
}
.cfg-row:last-child {
  border-bottom: none;
}
.entry-edit-card {
  padding: 10px 12px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  margin-bottom: 10px;
}
</style>
