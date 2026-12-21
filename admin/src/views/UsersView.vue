<template>
  <div>
    <div class="mi-page-header">
      <div>
        <div class="mi-overline">GUESTS &amp; HOSTS</div>
        <h1 class="mi-page-title">来客用户档案</h1>
      </div>
      <n-button type="primary" @click="openDrawer(null)">+ 手动新增来客</n-button>
    </div>

    <n-card>
      <n-data-table :loading="loading" :columns="columns" :data="list" :bordered="false" :scroll-x="820" />
    </n-card>

    <n-drawer v-model:show="drawerOpen" :width="440" placement="right">
      <n-drawer-content :title="editing ? '编辑来客档案' : '手动新增来客（用于后台代客录单）'" closable>
        <n-form label-placement="top">
          <n-form-item label="真实姓名" required>
            <n-input v-model:value="form.realName" placeholder="2-20 字符" />
          </n-form-item>
          <n-form-item label="主人身份（开启后在小程序可见顶部主人快捷工具条）">
            <n-switch v-model:value="form.isHost" />
          </n-form-item>
          <n-form-item label="拉黑封禁（开启后该微信号将永久禁止访问小程序，且无法删号复活）">
            <n-switch v-model:value="form.isBlocked" />
          </n-form-item>
          <n-form-item label="常用忌口标签">
            <n-select
              v-model:value="form.dietaryTags"
              multiple
              filterable
              tag
              :options="dietaryOptions"
            />
          </n-form-item>
          <n-form-item label="常用忌口补充说明">
            <n-input v-model:value="form.dietaryNote" type="textarea" :rows="2" />
          </n-form-item>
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
 * 来客用户档案管理视图
 * 支持查看微信注册用户与后台代建用户，维护常用忌口及一键授予/取消主人身份。
 */
import { ref, computed, h, onMounted } from 'vue';
import {
  NButton,
  NCard,
  NDataTable,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NInput,
  NSelect,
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
const dietaryDict = ref([]);
const drawerOpen = ref(false);
const editing = ref(null);
const saving = ref(false);

const form = ref({
  realName: '',
  isHost: false,
  isBlocked: false,
  dietaryTags: [],
  dietaryNote: '',
});

const dietaryOptions = computed(() =>
  dietaryDict.value.map((t) => ({ label: t, value: t }))
);

const columns = [
  {
    title: '姓名',
    key: 'realName',
    width: 240,
    render: (row) =>
      h('div', { style: 'display:flex;align-items:center;flex-wrap:wrap;gap:6px' }, [
        h('strong', row.realName || '未登记'),
        row.isDuplicateName
          ? h('span', { class: 'mi-pill mi-pill-malt' }, '重名')
          : null,
        row.isHost
          ? h('span', { class: 'mi-pill mi-pill-primary' }, '主人')
          : null,
        row.isBlocked
          ? h('span', { class: 'mi-pill mi-pill-rose' }, '已拉黑')
          : null,
      ]),
  },
  {
    title: '微信唯一标识',
    key: 'openid',
    width: 170,
    render: (row) =>
      row.isManual || row.openid.startsWith('manual_')
        ? h('span', { class: 'mi-pill' }, '后台代建')
        : h('span', { class: 'mi-pill mi-pill-sage' }, `微信 #${row.wxTag || row.openid.slice(-4)}`),
  },
  {
    title: '来访次数',
    key: 'visitCount',
    width: 100,
    render: (row) => `${row.visitCount || 0} 场`,
  },
  {
    title: '常用忌口',
    key: 'dietaryTags',
    render: (row) => {
      const listTags = [...(row.dietaryTags || []), row.dietaryNote].filter(Boolean);
      if (listTags.length === 0) return '-';
      return h(
        'div',
        { style: 'display:flex;flex-wrap:wrap;gap:4px' },
        listTags.map((t) => h('span', { class: 'mi-pill mi-pill-rose' }, t))
      );
    },
  },
  {
    title: '操作',
    key: 'actions',
    width: 220,
    render: (row) =>
      h(NSpace, { size: 'small' }, () => [
        h(NButton, { size: 'tiny', secondary: true, onClick: () => openDrawer(row) }, () => '编辑'),
        h(
          NButton,
          {
            size: 'tiny',
            secondary: true,
            type: row.isBlocked ? 'success' : 'warning',
            onClick: () => confirmToggleBlock(row),
          },
          () => (row.isBlocked ? '解封' : '拉黑')
        ),
        h(NButton, { size: 'tiny', quaternary: true, type: 'error', onClick: () => confirmDelete(row) }, () => '删除'),
      ]),
  },
];

async function loadData() {
  loading.value = true;
  try {
    const [u, s] = await Promise.all([adminApi.listUsers(), adminApi.getSettings()]);
    list.value = u;
    dietaryDict.value = s.dictionaries?.dietaryTags || [];
  } finally {
    loading.value = false;
  }
}

function openDrawer(row) {
  editing.value = row;
  form.value = row
    ? {
        realName: row.realName,
        isHost: row.isHost,
        isBlocked: Boolean(row.isBlocked),
        dietaryTags: [...(row.dietaryTags || [])],
        dietaryNote: row.dietaryNote || '',
      }
    : { realName: '', isHost: false, isBlocked: false, dietaryTags: [], dietaryNote: '' };
  drawerOpen.value = true;
}

function confirmToggleBlock(row) {
  const next = !row.isBlocked;
  dialog.warning({
    title: next ? '拉黑该微信号' : '解除封禁',
    content: next
      ? `确定拉黑「${row.realName || row.openid}」吗？拉黑后该微信号将无法再登录或访问任何聚会接口。`
      : `确定解除「${row.realName || row.openid}」的访问限制吗？`,
    positiveText: next ? '确认拉黑' : '确认解封',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.toggleUserBlock(row.id, next);
      message.success(next ? '已拉黑该微信号' : '已解除封禁');
      await loadData();
    },
  });
}

async function save() {
  if (!form.value.realName.trim()) {
    message.warning('请输入真实姓名');
    return;
  }
  saving.value = true;
  try {
    if (editing.value) {
      await adminApi.updateUser(editing.value.id, form.value);
      message.success('档案已更新');
    } else {
      await adminApi.createUser(form.value);
      message.success('来客已新增');
    }
    drawerOpen.value = false;
    await loadData();
  } finally {
    saving.value = false;
  }
}

function confirmDelete(row) {
  dialog.warning({
    title: '删除来客档案',
    content: `确定删除「${row.realName || row.openid}」吗？其历史赴约回执也将一并清除。`,
    positiveText: '确认删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.deleteUser(row.id);
      message.success('已删除');
      await loadData();
    },
  });
}

onMounted(loadData);
</script>
