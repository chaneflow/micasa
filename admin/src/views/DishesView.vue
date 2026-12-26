<template>
  <div>
    <div class="mi-page-header">
      <div>
        <div class="mi-overline">MENU &amp; CATEGORIES</div>
        <h1 class="mi-page-title">菜品与分类管理</h1>
      </div>
      <n-space wrap>
        <n-button secondary @click="catModalOpen = true">分类管理（{{ categories.length }}）</n-button>
        <n-button type="primary" @click="openDishDrawer(null)">+ 新增菜品</n-button>
      </n-space>
    </div>

    <n-card style="margin-bottom: 16px" size="small">
      <n-space wrap align="center" justify="space-between">
        <n-space wrap align="center">
          <n-input
            v-model:value="searchKeyword"
            clearable
            placeholder="搜索菜名 / 备料速记 / 标签"
            style="width: 220px"
          />
          <n-select
            v-model:value="filterCategoryId"
            :options="categoryFilterOptions"
            clearable
            placeholder="按分类筛选"
            style="width: 150px"
            @update:value="loadDishes"
          />
          <n-select
            v-model:value="filterAvailability"
            :options="[
              { label: '全部供应状态', value: 'all' },
              { label: '仅看供应中', value: 'available' },
              { label: '仅看已停供', value: 'unavailable' },
            ]"
            style="width: 140px"
          />
          <n-select
            v-model:value="sortBy"
            :options="[
              { label: '按分类与显示顺序', value: 'default' },
              { label: '按累计登场场次降序', value: 'totalGatheringCount' },
            ]"
            style="width: 180px"
            @update:value="loadDishes"
          />
        </n-space>

        <n-space v-if="checkedIds.length > 0">
          <span style="font-size: 13px; color: var(--c-ink-2)">已选 {{ checkedIds.length }} 道</span>
          <n-button size="small" secondary @click="batchAvailability(true)">批量开放供应</n-button>
          <n-button size="small" secondary @click="batchAvailability(false)">批量暂停供应</n-button>
        </n-space>
      </n-space>
    </n-card>

    <n-card>
      <n-data-table
        v-model:checked-row-keys="checkedIds"
        :row-key="(row) => row.id"
        :loading="loading"
        :columns="dishColumns"
        :data="filteredDishes"
        :bordered="false"
        :scroll-x="1020"
      />
    </n-card>

    <!-- 菜品新建/编辑抽屉 -->
    <n-drawer v-model:show="dishDrawerOpen" :width="540" placement="right">
      <n-drawer-content :title="editingDish ? '编辑菜品' : '新增菜品'" closable>
        <n-form label-placement="top">
          <n-grid cols="2" :x-gap="12">
            <n-grid-item>
              <n-form-item label="菜品名称" required>
                <n-input v-model:value="dishForm.name" placeholder="如：番茄慢炖牛腩" />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="所属分类" required>
                <n-select v-model:value="dishForm.categoryId" :options="categoryOptions" />
              </n-form-item>
            </n-grid-item>
          </n-grid>

          <n-form-item label="菜品照片（自动 EXIF 摆正，生成 1:1 缩略图与 4:3 大图）">
            <n-space align="center">
              <img v-if="dishForm.thumbUrl" :src="dishForm.thumbUrl" class="dish-thumb-img" alt="缩略图" />
              <div v-else class="dish-thumb-img">{{ dishForm.name ? dishForm.name[0] : '菜' }}</div>
              <n-button size="small" secondary :loading="uploading" @click="dishInputRef?.click()">
                上传照片
              </n-button>
              <n-button
                v-if="dishForm.thumbUrl"
                size="small"
                quaternary
                type="error"
                @click="clearDishImg"
              >
                清除照片
              </n-button>
              <input
                ref="dishInputRef"
                type="file"
                accept="image/*"
                style="display: none"
                @change="handleDishUpload"
              />
            </n-space>
          </n-form-item>

          <n-grid cols="2" :x-gap="12">
            <n-grid-item>
              <n-form-item label="点菜计数模式">
                <n-select
                  v-model:value="dishForm.countMode"
                  :options="[
                    { label: '合餐想吃投票 (vote)', value: 'vote' },
                    { label: '按位份数累加 (portion)', value: 'portion' },
                  ]"
                />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="口味 / 冷热属性">
                <n-select
                  v-model:value="dishForm.spicyLevel"
                  filterable
                  tag
                  :options="spicyOptions"
                />
              </n-form-item>
            </n-grid-item>
          </n-grid>

          <n-form-item label="单行备料速记（显示于买菜划勾表与清单）">
            <n-input v-model:value="dishForm.ingredientsHint" placeholder="如：牛腩 2 斤、番茄 5 个、洋葱 1 个" />
          </n-form-item>

          <n-form-item label="菜品简介">
            <n-input v-model:value="dishForm.description" type="textarea" :rows="2" />
          </n-form-item>

          <n-form-item label="自定义标签">
            <n-select
              v-model:value="dishForm.tags"
              multiple
              filterable
              tag
              :options="tagOptions"
            />
          </n-form-item>

          <n-grid cols="2" :x-gap="12">
            <n-grid-item>
              <n-form-item label="显示顺序（类内）">
                <n-input-number
                  v-model:value="dishForm.sortOrder"
                  :min="1"
                  clearable
                  placeholder="留空默认排在该分类最后"
                  style="width: 100%"
                />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="开放供应">
                <n-switch v-model:value="dishForm.isAvailable" />
              </n-form-item>
            </n-grid-item>
          </n-grid>

          <div style="font-size: 12px; color: var(--c-ink-2); margin-bottom: 14px">
            当前所属分类内从 1 开始连续排列；留空自动排最后，删除后下方序号自动递补。
          </div>

          <div class="dish-stats-box">
            <div style="font-size: 13px; font-weight: 600; margin-bottom: 4px">
              上桌次数统计（独立记录，与显示顺序无关）
            </div>
            <div v-if="editingDish" style="font-size: 12px; color: var(--c-ink-2); margin-bottom: 8px">
              系统自动统计：<strong>{{ editingDish.dbGatheringCount }} 场</strong>（每次聚会有客人赴约并点选即记 1 场），对外累计展示
              <strong>{{ (dishForm.baseGatheringCount || 0) + editingDish.dbGatheringCount }} 场</strong>。
            </div>
            <div v-else style="font-size: 12px; color: var(--c-ink-2); margin-bottom: 8px">
              新建后，每当聚会中有客人赴约并点选此菜，系统都会自动累计 1 场。
            </div>
            <n-checkbox v-model:checked="showLegacyCountEdit" size="small">
              补录使用本系统前做过的历史次数（可选）
            </n-checkbox>
            <div v-if="showLegacyCountEdit" style="margin-top: 8px">
              <n-input-number
                v-model:value="dishForm.baseGatheringCount"
                :min="0"
                size="small"
                style="width: 180px"
              />
              <div style="font-size: 11px; color: var(--c-ink-2); margin-top: 4px">
                仅用于补录启用系统前做过的次数，或删除旧聚会时保留的计数；默认 0，不影响排序。
              </div>
            </div>
          </div>
        </n-form>

        <template #footer>
          <n-space justify="end">
            <n-button @click="dishDrawerOpen = false">取消</n-button>
            <n-button type="primary" :loading="savingDish" @click="saveDish">保存菜品</n-button>
          </n-space>
        </template>
      </n-drawer-content>
    </n-drawer>

    <!-- 分类管理弹窗 -->
    <n-modal v-model:show="catModalOpen" preset="card" title="菜品分类管理" style="max-width: 580px">
      <n-space style="margin-bottom: 14px">
        <n-input v-model:value="newCatName" placeholder="新分类名称" style="width: 200px" />
        <n-input-number
          v-model:value="newCatSort"
          :min="1"
          clearable
          placeholder="顺序（留空排最后）"
          style="width: 165px"
        />
        <n-button type="primary" @click="addCategory">添加分类</n-button>
      </n-space>

      <div v-for="c in categories" :key="c.id" class="cat-row">
        <n-input v-model:value="c.name" size="small" style="width: 180px" />
        <n-input-number v-model:value="c.sortOrder" size="small" :min="1" placeholder="顺序" style="width: 84px" />
        <span style="font-size: 12px; color: var(--c-ink-2); flex: 1">{{ c.dishCount }} 道菜</span>
        <n-button size="tiny" secondary @click="updateCategory(c)">保存</n-button>
        <n-button size="tiny" quaternary type="error" @click="confirmDeleteCategory(c)">删除</n-button>
      </div>
    </n-modal>
  </div>
</template>

<script setup>
/**
 * 菜品与分类全量管理视图
 * 支持分类删前迁移、菜品批量上下架、双尺寸 WebP 上传、vote/portion 双模式及永久场次基数校准。
 */
import { ref, computed, watch, h, onMounted } from 'vue';
import {
  NSpace,
  NButton,
  NCard,
  NCheckbox,
  NSelect,
  NDataTable,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NGrid,
  NGridItem,
  NInput,
  NInputNumber,
  NSwitch,
  NModal,
  useMessage,
  useDialog,
} from 'naive-ui';
import { adminApi } from '../api/admin.js';

const message = useMessage();
const dialog = useDialog();

const loading = ref(false);
const categories = ref([]);
const dishes = ref([]);
const searchKeyword = ref('');
const filterCategoryId = ref(null);
const filterAvailability = ref('all');
const sortBy = ref('default');
const checkedIds = ref([]);

/** 本地实时按关键词与供应状态过滤菜品列表 */
const filteredDishes = computed(() => {
  const kw = searchKeyword.value.trim().toLowerCase();
  return dishes.value.filter((d) => {
    if (filterAvailability.value === 'available' && !d.isAvailable) return false;
    if (filterAvailability.value === 'unavailable' && d.isAvailable) return false;
    if (!kw) return true;
    const haystack = [
      d.name,
      d.description,
      d.ingredientsHint,
      d.spicyLevel,
      d.categoryName,
      ...(d.tags || []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(kw);
  });
});

const spicyDict = ref([]);
const tagDict = ref([]);

const dishDrawerOpen = ref(false);
const editingDish = ref(null);
const savingDish = ref(false);
const uploading = ref(false);
const dishInputRef = ref(null);
const showLegacyCountEdit = ref(false);

const dishForm = ref({
  categoryId: null,
  name: '',
  description: '',
  ingredientsHint: '',
  thumbUrl: '',
  imageUrl: '',
  countMode: 'vote',
  tags: [],
  spicyLevel: '不辣',
  baseGatheringCount: 0,
  isAvailable: true,
  sortOrder: null,
});

const catModalOpen = ref(false);
const newCatName = ref('');
const newCatSort = ref(null);

const categoryOptions = computed(() =>
  categories.value.map((c) => ({ label: c.name, value: c.id }))
);
const categoryFilterOptions = computed(() => categoryOptions.value);
const spicyOptions = computed(() => spicyDict.value.map((s) => ({ label: s, value: s })));
const tagOptions = computed(() => tagDict.value.map((t) => ({ label: t, value: t })));

const CATEGORY_TONE_COUNT = 10;

function getCategoryToneClass(categoryId) {
  const idx = categories.value.findIndex((c) => c.id === categoryId);
  const toneIndex = idx >= 0 ? idx % CATEGORY_TONE_COUNT : Number(categoryId || 0) % CATEGORY_TONE_COUNT;
  return `mi-cat-${toneIndex}`;
}

const dishColumns = [
  { type: 'selection' },
  {
    title: '类内顺序',
    key: 'sortOrder',
    width: 145,
    render: (row) =>
      h('div', { style: 'display:flex;align-items:center;gap:8px;white-space:nowrap' }, [
        h(
          'span',
          { style: 'font-weight:600;font-variant-numeric:tabular-nums;min-width:18px' },
          row.sortOrder
        ),
        h('span', { class: ['mi-pill', getCategoryToneClass(row.categoryId)] }, row.categoryName),
      ]),
  },
  {
    title: '菜品',
    key: 'name',
    width: 240,
    render: (row) =>
      h('div', { style: 'display:flex;align-items:center;gap:12px' }, [
        row.thumbUrl
          ? h('img', { src: row.thumbUrl, class: 'dish-thumb-img', alt: row.name })
          : h('div', { class: 'dish-thumb-img' }, row.name[0] || '菜'),
        h('div', [
          h('div', { style: 'font-weight:600' }, row.name),
          h('div', { style: 'font-size:12px;color:var(--c-ink-2)' }, `${row.categoryName} · ${row.spicyLevel}`),
        ]),
      ]),
  },
  {
    title: '模式',
    key: 'countMode',
    width: 108,
    render: (row) =>
      h(
        'span',
        { class: row.countMode === 'portion' ? 'mi-pill mi-pill-mist' : 'mi-pill mi-pill-primary' },
        row.countMode === 'portion' ? '按位份数' : '合餐投票'
      ),
  },
  {
    title: '备料速记',
    key: 'ingredientsHint',
    render: (row) => row.ingredientsHint || '-',
  },
  {
    title: '累计上桌次数',
    key: 'totalGatheringCount',
    width: 185,
    render: (row) =>
      h('div', [
        h('span', { class: 'mi-pill mi-pill-malt' }, `累计 ${row.totalGatheringCount} 场`),
        h(
          'div',
          { style: 'font-size:11px;color:var(--c-ink-2);margin-top:2px' },
          row.baseGatheringCount > 0
            ? `系统统计 ${row.dbGatheringCount} 场 + 补录 ${row.baseGatheringCount} 场`
            : `系统自动统计 ${row.dbGatheringCount} 场`
        ),
      ]),
  },
  {
    title: '供应',
    key: 'isAvailable',
    width: 80,
    render: (row) =>
      h(
        'span',
        { class: row.isAvailable ? 'mi-pill mi-pill-sage' : 'mi-pill mi-pill-rose' },
        row.isAvailable ? '供应中' : '已停供'
      ),
  },
  {
    title: '操作',
    key: 'actions',
    width: 140,
    render: (row) =>
      h(NSpace, { size: 'small' }, () => [
        h(NButton, { size: 'tiny', secondary: true, onClick: () => openDishDrawer(row) }, () => '编辑'),
        h(NButton, { size: 'tiny', quaternary: true, type: 'error', onClick: () => confirmDeleteDish(row) }, () => '删除'),
      ]),
  },
];

async function loadCategories() {
  categories.value = await adminApi.listCategories();
}

async function loadDishes() {
  loading.value = true;
  try {
    dishes.value = await adminApi.listDishes({
      categoryId: filterCategoryId.value || undefined,
      sortBy: sortBy.value === 'totalGatheringCount' ? 'totalGatheringCount' : undefined,
    });
  } finally {
    loading.value = false;
  }
}

async function loadDicts() {
  const s = await adminApi.getSettings();
  spicyDict.value = s.dictionaries?.spicyLevels || [];
  tagDict.value = s.dictionaries?.dishTags || [];
}

function openDishDrawer(row) {
  editingDish.value = row;
  showLegacyCountEdit.value = Boolean(row && row.baseGatheringCount > 0);
  if (row) {
    dishForm.value = {
      categoryId: row.categoryId,
      name: row.name,
      description: row.description || '',
      ingredientsHint: row.ingredientsHint || '',
      thumbUrl: row.thumbUrl || '',
      imageUrl: row.imageUrl || '',
      countMode: row.countMode,
      tags: [...(row.tags || [])],
      spicyLevel: row.spicyLevel || '不辣',
      baseGatheringCount: row.baseGatheringCount || 0,
      isAvailable: row.isAvailable,
      sortOrder: row.sortOrder || null,
    };
  } else {
    dishForm.value = {
      categoryId: categories.value[0]?.id || null,
      name: '',
      description: '',
      ingredientsHint: '',
      thumbUrl: '',
      imageUrl: '',
      countMode: 'vote',
      tags: [],
      spicyLevel: '不辣',
      baseGatheringCount: 0,
      isAvailable: true,
      sortOrder: null,
    };
  }
  dishDrawerOpen.value = true;
}

watch(
  () => dishForm.value.categoryId,
  (nextCatId) => {
    if (!dishDrawerOpen.value || !editingDish.value) return;
    if (nextCatId !== editingDish.value.categoryId) {
      dishForm.value.sortOrder = null;
    } else {
      dishForm.value.sortOrder = editingDish.value.sortOrder || null;
    }
  }
);

function clearDishImg() {
  dishForm.value.thumbUrl = '';
  dishForm.value.imageUrl = '';
}

async function handleDishUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  uploading.value = true;
  try {
    const res = await adminApi.uploadImage(file, 'dish', {
      oldThumbUrl: dishForm.value.thumbUrl,
      oldImageUrl: dishForm.value.imageUrl,
    });
    dishForm.value.thumbUrl = res.thumbUrl;
    dishForm.value.imageUrl = res.imageUrl;
    message.success('菜品照片处理完成');
  } finally {
    uploading.value = false;
    e.target.value = '';
  }
}

async function saveDish() {
  if (!dishForm.value.name.trim() || !dishForm.value.categoryId) {
    message.warning('请填写菜品名称并选择分类');
    return;
  }
  savingDish.value = true;
  try {
    const payload = {
      ...dishForm.value,
      baseGatheringCount: dishForm.value.baseGatheringCount ?? 0,
      sortOrder: dishForm.value.sortOrder ?? null,
    };
    if (editingDish.value) {
      await adminApi.updateDish(editingDish.value.id, payload);
      message.success('菜品已更新');
    } else {
      await adminApi.createDish(payload);
      message.success('菜品已新增');
    }
    dishDrawerOpen.value = false;
    await Promise.all([loadDishes(), loadCategories()]);
  } finally {
    savingDish.value = false;
  }
}

function confirmDeleteDish(row) {
  dialog.warning({
    title: '删除菜品',
    content: `确定删除「${row.name}」吗？历史回执中将保留菜名快照。`,
    positiveText: '确认删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.deleteDish(row.id);
      message.success('菜品已删除');
      await Promise.all([loadDishes(), loadCategories()]);
    },
  });
}

async function batchAvailability(isAvailable) {
  await adminApi.batchDishAvailability(checkedIds.value, isAvailable);
  message.success(isAvailable ? '已批量开放供应' : '已批量暂停供应');
  checkedIds.value = [];
  await loadDishes();
}

async function addCategory() {
  if (!newCatName.value.trim()) return;
  await adminApi.createCategory({ name: newCatName.value.trim(), sortOrder: newCatSort.value ?? null });
  newCatName.value = '';
  newCatSort.value = null;
  message.success('分类已添加');
  await loadCategories();
}

async function updateCategory(c) {
  await adminApi.updateCategory(c.id, { name: c.name, sortOrder: c.sortOrder ?? null });
  message.success('分类已保存');
  await Promise.all([loadCategories(), loadDishes()]);
}

function confirmDeleteCategory(c) {
  const otherCats = categories.value.filter((item) => item.id !== c.id);
  const migrateTo = ref(otherCats[0]?.id || null);

  dialog.warning({
    title: '删除分类',
    content: () =>
      c.dishCount > 0
        ? h('div', [
            h('p', `分类「${c.name}」下有 ${c.dishCount} 道菜品，请选择迁移目标分类：`),
            h(NSelect, {
              value: migrateTo.value,
              options: otherCats.map((o) => ({ label: o.name, value: o.id })),
              'onUpdate:value': (v) => {
                migrateTo.value = v;
              },
            }),
          ])
        : `确定删除空分类「${c.name}」吗？`,
    positiveText: '确认删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.deleteCategory(c.id, c.dishCount > 0 ? migrateTo.value : undefined);
      message.success('分类已删除');
      await Promise.all([loadCategories(), loadDishes()]);
    },
  });
}

onMounted(async () => {
  await Promise.all([loadCategories(), loadDishes(), loadDicts()]);
});
</script>

<style scoped>
.cat-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid var(--c-line);
}
.cat-row:last-child {
  border-bottom: none;
}
.dish-stats-box {
  border-top: 1px solid var(--c-line);
  padding-top: 12px;
  margin-top: 4px;
}
</style>
