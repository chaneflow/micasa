<template>
  <div>
    <div class="mi-page-header">
      <div>
        <div class="mi-overline">HOW TO GET HERE</div>
        <h1 class="mi-page-title">到家指南管理</h1>
      </div>
      <n-button type="primary" @click="openDrawer(null)">+ 新增指引条目</n-button>
    </div>

    <n-card title="自定义指引条目" style="margin-bottom: 16px">
      <n-data-table :loading="loading" :columns="columns" :data="list" :bordered="false" />
    </n-card>

    <n-card title="可选地图导航配置（小程序打开地图按钮）">
      <n-form label-placement="top" style="max-width: 640px">
        <n-form-item label="启用地图导航按钮">
          <n-switch v-model:value="locationForm.enabled" />
        </n-form-item>
        <n-grid cols="2" :x-gap="12">
          <n-grid-item>
            <n-form-item label="地点名称">
              <n-input v-model:value="locationForm.name" placeholder="例如：阳光花园南门" />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="详细地址">
              <n-input v-model:value="locationForm.address" placeholder="街道门牌信息" />
            </n-form-item>
          </n-grid-item>
        </n-grid>
        <n-grid cols="2" :x-gap="12">
          <n-grid-item>
            <n-form-item label="纬度（GCJ-02）">
              <n-input-number v-model:value="locationForm.latitude" :step="0.0001" style="width: 100%" />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="经度（GCJ-02）">
              <n-input-number v-model:value="locationForm.longitude" :step="0.0001" style="width: 100%" />
            </n-form-item>
          </n-grid-item>
        </n-grid>
        <n-button type="primary" :loading="savingLoc" @click="saveLocation">保存导航配置</n-button>
      </n-form>
    </n-card>

    <n-drawer v-model:show="drawerOpen" :width="440" placement="right">
      <n-drawer-content :title="editing ? '编辑指引条目' : '新增指引条目'" closable>
        <n-form label-placement="top">
          <n-form-item label="条目标题" required>
            <n-input v-model:value="form.title" placeholder="例如：停车指引 / 门禁与楼层 / 宠物提醒" />
          </n-form-item>
          <n-form-item label="指引内容" required>
            <n-input v-model:value="form.content" type="textarea" :rows="4" />
          </n-form-item>
          <n-grid cols="3" :x-gap="12">
            <n-grid-item>
              <n-form-item label="显示顺序">
                <n-input-number
                  v-model:value="form.sortOrder"
                  :min="1"
                  clearable
                  placeholder="留空默认排最后"
                  style="width: 100%"
                />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="支持一键复制">
                <n-switch v-model:value="form.copyable" />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="启用显示">
                <n-switch v-model:value="form.isEnabled" />
              </n-form-item>
            </n-grid-item>
          </n-grid>
          <div style="font-size: 12px; color: var(--c-ink-2)">
            序号从 1 开始连续排列；留空自动排在最后，删除某条后下方序号自动递补。
          </div>
        </n-form>

        <template #footer>
          <n-space justify="end">
            <n-button @click="drawerOpen = false">取消</n-button>
            <n-button type="primary" :loading="saving" @click="saveItem">保存</n-button>
          </n-space>
        </template>
      </n-drawer-content>
    </n-drawer>
  </div>
</template>

<script setup>
/**
 * 到家指南与地图导航管理视图（明确不含 Wi-Fi 分享）
 * 支持自定义指引条目增删改排及小程序地图导航坐标配置。
 */
import { ref, h, onMounted } from 'vue';
import {
  NButton,
  NCard,
  NDataTable,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NGrid,
  NGridItem,
  NInput,
  NInputNumber,
  NSpace,
  NSwitch,
  useMessage,
  useDialog,
} from 'naive-ui';
import { adminApi } from '../api/admin.js';

const message = useMessage();
const dialog = useDialog();

const loading = ref(false);
const list = ref([]);
const drawerOpen = ref(false);
const editing = ref(null);
const saving = ref(false);
const savingLoc = ref(false);

const form = ref({
  title: '',
  content: '',
  copyable: false,
  isEnabled: true,
  sortOrder: null,
});

const locationForm = ref({
  enabled: false,
  name: '',
  address: '',
  latitude: 0,
  longitude: 0,
});

const columns = [
  { title: '顺序', key: 'sortOrder', width: 70 },
  { title: '标题', key: 'title', width: 150, render: (row) => h('strong', row.title) },
  { title: '指引内容', key: 'content' },
  {
    title: '属性',
    key: 'copyable',
    width: 140,
    render: (row) =>
      h(NSpace, { size: 'small' }, () => [
        h('span', { class: row.isEnabled ? 'mi-pill mi-pill-sage' : 'mi-pill' }, row.isEnabled ? '启用' : '隐藏'),
        row.copyable ? h('span', { class: 'mi-pill mi-pill-mist' }, '可复制') : null,
      ]),
  },
  {
    title: '操作',
    key: 'actions',
    width: 140,
    render: (row) =>
      h(NSpace, { size: 'small' }, () => [
        h(NButton, { size: 'tiny', secondary: true, onClick: () => openDrawer(row) }, () => '编辑'),
        h(NButton, { size: 'tiny', quaternary: true, type: 'error', onClick: () => confirmDelete(row) }, () => '删除'),
      ]),
  },
];

async function loadData() {
  loading.value = true;
  try {
    const [items, settings] = await Promise.all([
      adminApi.listGuideItems(),
      adminApi.getSettings(),
    ]);
    list.value = items;
    if (settings.location_guide) {
      locationForm.value = { ...settings.location_guide };
    }
  } finally {
    loading.value = false;
  }
}

function openDrawer(row) {
  editing.value = row;
  form.value = row
    ? {
        title: row.title,
        content: row.content,
        copyable: row.copyable,
        isEnabled: row.isEnabled,
        sortOrder: row.sortOrder,
      }
    : { title: '', content: '', copyable: false, isEnabled: true, sortOrder: null };
  drawerOpen.value = true;
}

async function saveItem() {
  if (!form.value.title.trim() || !form.value.content.trim()) {
    message.warning('请填写标题与指引内容');
    return;
  }
  saving.value = true;
  try {
    if (editing.value) {
      await adminApi.updateGuideItem(editing.value.id, form.value);
      message.success('指引已更新');
    } else {
      await adminApi.createGuideItem(form.value);
      message.success('指引已新增');
    }
    drawerOpen.value = false;
    await loadData();
  } finally {
    saving.value = false;
  }
}

function confirmDelete(row) {
  dialog.warning({
    title: '删除指引条目',
    content: `确定删除「${row.title}」吗？`,
    positiveText: '确认删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.deleteGuideItem(row.id);
      message.success('已删除');
      await loadData();
    },
  });
}

async function saveLocation() {
  savingLoc.value = true;
  try {
    await adminApi.updateSettings({ location_guide: locationForm.value });
    message.success('地图导航配置已保存');
  } finally {
    savingLoc.value = false;
  }
}

onMounted(loadData);
</script>
