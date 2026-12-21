<template>
  <div>
    <div class="mi-page-header">
      <div>
        <div class="mi-overline">ACTIVITIES</div>
        <h1 class="mi-page-title">预设活动管理</h1>
      </div>
      <n-button type="primary" @click="openDrawer(null)">+ 新增预设活动</n-button>
    </div>

    <n-card>
      <n-data-table :loading="loading" :columns="columns" :data="list" :bordered="false" />
    </n-card>

    <n-drawer v-model:show="drawerOpen" :width="440" placement="right">
      <n-drawer-content :title="editing ? '编辑预设活动' : '新增预设活动'" closable>
        <n-form label-placement="top">
          <n-form-item label="活动名称" required>
            <n-input v-model:value="form.title" placeholder="例如：客厅投影看电影" />
          </n-form-item>
          <n-form-item label="活动说明">
            <n-input v-model:value="form.description" type="textarea" :rows="3" />
          </n-form-item>
          <n-grid cols="2" :x-gap="12">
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
              <n-form-item label="启用状态">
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
            <n-button type="primary" :loading="saving" @click="save">保存</n-button>
          </n-space>
        </template>
      </n-drawer-content>
    </n-drawer>
  </div>
</template>

<script setup>
/**
 * 饭后预设活动全量 CRUD 视图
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

const form = ref({
  title: '',
  description: '',
  isEnabled: true,
  sortOrder: null,
});

const columns = [
  { title: '顺序', key: 'sortOrder', width: 75 },
  { title: '活动名称', key: 'title', width: 200, render: (row) => h('strong', row.title) },
  { title: '说明', key: 'description', render: (row) => row.description || '-' },
  {
    title: '状态',
    key: 'isEnabled',
    width: 90,
    render: (row) =>
      h(
        'span',
        { class: row.isEnabled ? 'mi-pill mi-pill-sage' : 'mi-pill' },
        row.isEnabled ? '启用' : '停用'
      ),
  },
  {
    title: '操作',
    key: 'actions',
    width: 150,
    render: (row) =>
      h(NSpace, { size: 'small' }, () => [
        h(NButton, { size: 'tiny', secondary: true, onClick: () => openDrawer(row) }, () => '编辑'),
        h(NButton, { size: 'tiny', quaternary: true, type: 'error', onClick: () => confirmDelete(row) }, () => '删除'),
      ]),
  },
];

async function loadList() {
  loading.value = true;
  try {
    list.value = await adminApi.listActivities();
  } finally {
    loading.value = false;
  }
}

function openDrawer(row) {
  editing.value = row;
  form.value = row
    ? {
        title: row.title,
        description: row.description,
        isEnabled: row.isEnabled,
        sortOrder: row.sortOrder,
      }
    : { title: '', description: '', isEnabled: true, sortOrder: null };
  drawerOpen.value = true;
}

async function save() {
  if (!form.value.title.trim()) {
    message.warning('请输入活动名称');
    return;
  }
  saving.value = true;
  try {
    if (editing.value) {
      await adminApi.updateActivity(editing.value.id, form.value);
      message.success('活动已更新');
    } else {
      await adminApi.createActivity(form.value);
      message.success('活动已新增');
    }
    drawerOpen.value = false;
    await loadList();
  } finally {
    saving.value = false;
  }
}

function confirmDelete(row) {
  dialog.warning({
    title: '删除预设活动',
    content: `确定删除「${row.title}」吗？历史回执中的活动快照不会丢失。`,
    positiveText: '确认删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.deleteActivity(row.id);
      message.success('已删除');
      await loadList();
    },
  });
}

onMounted(loadList);
</script>
