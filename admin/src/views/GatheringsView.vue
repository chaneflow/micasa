<template>
  <div>
    <div class="mi-page-header">
      <div>
        <div class="mi-overline">GATHERINGS</div>
        <h1 class="mi-page-title">聚会场次管理</h1>
      </div>
      <n-button type="primary" @click="openDrawer(null)">+ 新建聚会场次</n-button>
    </div>

    <n-card>
      <n-data-table :loading="loading" :columns="columns" :data="list" :bordered="false" :scroll-x="960" />
    </n-card>

    <n-drawer v-model:show="drawerOpen" :width="560" placement="right">
      <n-drawer-content :title="editing ? '编辑聚会场次' : '新建聚会场次'" closable>
        <n-form label-placement="top">
          <n-grid cols="2" :x-gap="12">
            <n-grid-item>
              <n-form-item label="聚会期号（留空自动生成）">
                <n-input v-model:value="form.issueNo" placeholder="例如 Vol.12" />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="场次状态">
                <n-select
                  v-model:value="form.status"
                  :options="[
                    { label: '草稿', value: 'draft' },
                    { label: '开放点菜中', value: 'active' },
                    { label: '已锁菜备料', value: 'locked' },
                    { label: '已归档', value: 'archived' },
                  ]"
                />
              </n-form-item>
            </n-grid-item>
          </n-grid>

          <n-form-item label="场次标题" required>
            <n-input v-model:value="form.title" placeholder="例如：冬日围炉家宴" />
          </n-form-item>

          <n-grid cols="2" :x-gap="12">
            <n-grid-item>
              <n-form-item label="聚会日期">
                <n-date-picker
                  v-model:formatted-value="form.eventDate"
                  type="date"
                  value-format="yyyy-MM-dd"
                  clearable
                  :input-readonly="true"
                  placeholder="选择聚会日期"
                  style="width: 100%"
                />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="开席时间">
                <n-time-picker
                  v-model:formatted-value="form.eventTime"
                  value-format="HH:mm"
                  format="HH:mm"
                  clearable
                  :input-readonly="true"
                  placeholder="选择开席时间"
                  style="width: 100%"
                />
              </n-form-item>
            </n-grid-item>
          </n-grid>

          <n-form-item label="首页主卡 4:3 封面图（可选，留空回退纯色期号）">
            <div>
              <div class="cover-preview-box" style="margin-bottom: 10px">
                <img v-if="form.coverUrl" :src="form.coverUrl" alt="封面预览" />
                <span v-else class="mi-overline">{{ form.issueNo || 'Mi Casa' }}</span>
              </div>
              <n-space>
                <n-button size="small" secondary :loading="uploading" @click="triggerCoverInput">
                  上传 4:3 封面图
                </n-button>
                <n-button v-if="form.coverUrl" size="small" quaternary type="error" @click="form.coverUrl = ''">
                  清空封面（回退纯色期号）
                </n-button>
              </n-space>
              <input
                ref="coverInputRef"
                type="file"
                accept="image/*"
                style="display: none"
                @change="handleCoverUpload"
              />
            </div>
          </n-form-item>

          <n-form-item label="本场欢迎语 / 公告">
            <n-input v-model:value="form.announcement" type="textarea" :rows="3" />
          </n-form-item>

          <n-grid cols="2" :x-gap="12">
            <n-grid-item>
              <n-form-item label="邀请口令（修改将立即作废旧授权与旧卡片）">
                <div style="width: 100%">
                  <n-input v-model:value="form.inviteCode" placeholder="留空表示免口令" />
                  <div v-if="!form.inviteCode" style="font-size: 12px; color: var(--c-malt-text); margin-top: 6px">
                    建议设置口令：熟人点微信邀请卡片免输直达，同时拦截无卡片陌生人。
                  </div>
                </div>
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="到家指南可见策略">
                <n-select
                  v-model:value="form.guideVisibility"
                  :options="[
                    { label: '通过口令即可见', value: 'verified' },
                    { label: '仅确认赴约嘉宾可见', value: 'confirmed' },
                    { label: '隐藏到家指南', value: 'hidden' },
                  ]"
                />
              </n-form-item>
            </n-grid-item>
          </n-grid>

          <n-form-item label="设为默认首页场次">
            <n-switch v-model:value="form.isDefault" />
          </n-form-item>

          <n-form-item label="本场专属模块与控件覆盖（留空沿用全局配置）">
            <n-collapse style="width: 100%">
              <n-collapse-item title="展开配置本场专属主题与全部 15 项页面控件覆盖" name="overrides">
                <n-space vertical style="width: 100%" :size="10">
                  <n-space align="center" justify="space-between">
                    <span>本场默认主题覆盖</span>
                    <n-select
                      v-model:value="overrideTheme"
                      size="small"
                      style="width: 140px"
                      :options="[
                        { label: '沿用全局', value: '' },
                        { label: '日间燕麦米', value: 'light' },
                        { label: '夜宴深色', value: 'night' },
                        { label: '跟随系统', value: 'system' },
                      ]"
                    />
                  </n-space>
                  <n-space
                    v-for="ctrl in controlOverrideDefs"
                    :key="ctrl.key"
                    align="center"
                    justify="space-between"
                  >
                    <span style="font-size: 13px">{{ ctrl.label }}</span>
                    <n-select
                      v-model:value="overrideControls[ctrl.key]"
                      size="small"
                      style="width: 124px"
                      :options="triStateOptions"
                    />
                  </n-space>
                </n-space>
              </n-collapse-item>
            </n-collapse>
          </n-form-item>
        </n-form>

        <template #footer>
          <n-space justify="end">
            <n-button @click="drawerOpen = false">取消</n-button>
            <n-button type="primary" :loading="saving" @click="save">保存场次</n-button>
          </n-space>
        </template>
      </n-drawer-content>
    </n-drawer>
  </div>
</template>

<script setup>
/**
 * 聚会场次全量管理视图
 * 支持草稿/开放/锁单/归档流转、4:3 封面图上传与清空回退、复制开新局、
 * 删前固化菜品永久场次计数，以及单场专属 15 项页面控件覆盖。
 */
import { ref, h, onMounted } from 'vue';
import {
  NButton,
  NCard,
  NCollapse,
  NCollapseItem,
  NDataTable,
  NDatePicker,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NGrid,
  NGridItem,
  NInput,
  NSelect,
  NSpace,
  NSwitch,
  NTimePicker,
  NCheckbox,
  useMessage,
  useDialog,
} from 'naive-ui';
import { adminApi } from '../api/admin.js';
import {
  GATHERING_STATUS_LABELS,
  PAGE_CONTROL_DEFS,
  TRI_STATE_OPTIONS,
} from '../constants/labels.js';

const message = useMessage();
const dialog = useDialog();

const loading = ref(false);
const list = ref([]);
const drawerOpen = ref(false);
const editing = ref(null);
const saving = ref(false);
const uploading = ref(false);
const coverInputRef = ref(null);

const controlOverrideDefs = PAGE_CONTROL_DEFS;

function createDefaultControlOverrides() {
  return Object.fromEntries(controlOverrideDefs.map((c) => [c.key, 'inherit']));
}

const overrideControls = ref(createDefaultControlOverrides());
const overrideTheme = ref('');
const triStateOptions = TRI_STATE_OPTIONS;

/** 获取本地今日日期 YYYY-MM-DD，避免 UTC 时区偏移 */
function getTodayYmd() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 校验 YYYY-MM-DD 是否为真实公历日期 */
function isValidCalendarDate(val) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const form = ref({
  issueNo: '',
  title: '',
  coverUrl: '',
  eventDate: null,
  eventTime: '18:30',
  announcement: '',
  inviteCode: '',
  kitchenStatus: 'received',
  status: 'active',
  isDefault: false,
  guideVisibility: 'verified',
});

const statusLabelMap = GATHERING_STATUS_LABELS;

const columns = [
  {
    title: '期号 / 标题',
    key: 'title',
    render: (row) =>
      h('div', [
        h('span', { class: 'mi-overline', style: 'margin-right: 8px' }, row.issueNo),
        h('strong', row.title),
        row.isDefault
          ? h('span', { class: 'mi-pill mi-pill-primary', style: 'margin-left: 8px' }, '默认首页')
          : null,
      ]),
  },
  {
    title: '时间',
    key: 'eventDate',
    width: 150,
    render: (row) => `${row.eventDate || '-'} ${row.eventTime || ''}`,
  },
  {
    title: '状态',
    key: 'status',
    width: 100,
    render: (row) => {
      const cls =
        row.status === 'active'
          ? 'mi-pill mi-pill-sage'
          : row.status === 'locked'
            ? 'mi-pill mi-pill-malt'
            : 'mi-pill';
      return h('span', { class: cls }, statusLabelMap[row.status] || row.status);
    },
  },
  {
    title: '口令',
    key: 'inviteCode',
    width: 110,
    render: (row) => row.inviteCode || '免口令',
  },
  {
    title: '赴约人数',
    key: 'goingPeople',
    width: 110,
    render: (row) => `${row.goingPeople || 0} 人 (${row.goingOrders || 0}组)`,
  },
  {
    title: '操作',
    key: 'actions',
    width: 300,
    render: (row) =>
      h(NSpace, { size: 'small', wrap: true }, () => [
        h(NButton, { size: 'tiny', secondary: true, onClick: () => openDrawer(row) }, () => '编辑'),
        !row.isDefault && row.status !== 'archived'
          ? h(NButton, { size: 'tiny', secondary: true, onClick: () => setDefault(row) }, () => '设为默认')
          : null,
        h(NButton, { size: 'tiny', secondary: true, onClick: () => duplicate(row) }, () => '复制开新局'),
        row.status !== 'archived'
          ? h(NButton, { size: 'tiny', secondary: true, onClick: () => toggleArchive(row, 'archived') }, () => '归档')
          : h(NButton, { size: 'tiny', secondary: true, onClick: () => toggleArchive(row, 'active') }, () => '重开'),
        h(NButton, { size: 'tiny', quaternary: true, type: 'error', onClick: () => confirmDelete(row) }, () => '删除'),
      ]),
  },
];

async function loadList() {
  loading.value = true;
  try {
    list.value = await adminApi.listGatherings();
  } finally {
    loading.value = false;
  }
}

function openDrawer(row) {
  editing.value = row;
  if (row) {
    form.value = {
      issueNo: row.issueNo,
      title: row.title,
      coverUrl: row.coverUrl || '',
      eventDate: row.eventDate && isValidCalendarDate(row.eventDate) ? row.eventDate : null,
      eventTime: row.eventTime || null,
      announcement: row.announcement || '',
      inviteCode: row.inviteCode || '',
      kitchenStatus: row.kitchenStatus || 'received',
      status: row.status,
      isDefault: row.isDefault,
      guideVisibility: row.guideVisibility || 'verified',
    };
    const ov = row.moduleOverrides || {};
    const nextCtrls = createDefaultControlOverrides();
    for (const def of controlOverrideDefs) {
      const val = ov.controls?.[def.key];
      nextCtrls[def.key] = val === true ? 'on' : val === false ? 'off' : 'inherit';
    }
    overrideControls.value = nextCtrls;
    overrideTheme.value = ov.defaultTheme || '';
  } else {
    form.value = {
      issueNo: '',
      title: '',
      coverUrl: '',
      eventDate: getTodayYmd(),
      eventTime: '18:30',
      announcement: '',
      inviteCode: '',
      kitchenStatus: 'received',
      status: 'active',
      isDefault: list.value.length === 0,
      guideVisibility: 'verified',
    };
    overrideControls.value = createDefaultControlOverrides();
    overrideTheme.value = '';
  }
  drawerOpen.value = true;
}

function triggerCoverInput() {
  coverInputRef.value?.click();
}

async function handleCoverUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  uploading.value = true;
  try {
    const res = await adminApi.uploadImage(file, 'cover', { oldCoverUrl: form.value.coverUrl });
    form.value.coverUrl = res.coverUrl;
    message.success('封面图上传成功');
  } finally {
    uploading.value = false;
    e.target.value = '';
  }
}

async function save() {
  if (!form.value.title.trim()) {
    message.warning('请输入场次标题');
    return;
  }
  const eventDate = form.value.eventDate || '';
  const eventTime = form.value.eventTime || '';
  if (eventDate && !isValidCalendarDate(eventDate)) {
    message.warning('请选择有效的聚会日期（YYYY-MM-DD）');
    return;
  }
  const moduleOverrides = {};
  const controls = {};
  for (const def of controlOverrideDefs) {
    const v = overrideControls.value[def.key];
    if (v === 'on') controls[def.key] = true;
    else if (v === 'off') controls[def.key] = false;
  }
  if (Object.keys(controls).length > 0) moduleOverrides.controls = controls;
  if (overrideTheme.value) moduleOverrides.defaultTheme = overrideTheme.value;

  saving.value = true;
  try {
    const payload = { ...form.value, eventDate, eventTime, moduleOverrides };
    if (editing.value) {
      await adminApi.updateGathering(editing.value.id, payload);
      message.success('场次已更新');
    } else {
      await adminApi.createGathering(payload);
      message.success('新聚会已创建');
    }
    drawerOpen.value = false;
    await loadList();
  } finally {
    saving.value = false;
  }
}

async function setDefault(row) {
  await adminApi.updateGatheringStatus(row.id, { isDefault: true });
  message.success(`已将「${row.title}」设为默认首页场次`);
  await loadList();
}

async function duplicate(row) {
  await adminApi.duplicateGathering(row.id);
  message.success('已复制为草稿场次');
  await loadList();
}

async function toggleArchive(row, targetStatus) {
  await adminApi.updateGatheringStatus(row.id, { status: targetStatus });
  message.success(targetStatus === 'archived' ? '已归档该场次' : '已重新开放该场次');
  await loadList();
}

function confirmDelete(row) {
  const preserve = ref(true);
  dialog.warning({
    title: '物理删除场次',
    content: () =>
      h('div', [
        h('p', `确定删除「${row.issueNo} ${row.title}」及其全部回执吗？此操作不可恢复。`),
        h(
          NCheckbox,
          {
            checked: preserve.value,
            'onUpdate:checked': (v) => {
              preserve.value = v;
            },
          },
          { default: () => '删除前将本场点过菜品的 +1 固化并入菜品永久基数' }
        ),
      ]),
    positiveText: '确认删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.deleteGathering(row.id, preserve.value);
      message.success('场次已删除');
      await loadList();
    },
  });
}

onMounted(loadList);
</script>
