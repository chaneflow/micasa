<template>
  <div>
    <div class="mi-page-header">
      <div>
        <div class="mi-overline">WORKBENCH</div>
        <h1 class="mi-page-title">聚会工作台</h1>
      </div>

      <n-space wrap align="center">
        <n-select
          v-model:value="selectedGatheringId"
          :options="gatheringOptions"
          placeholder="选择聚会场次"
          style="width: 240px"
          @update:value="loadDashboard"
        />
        <n-button secondary @click="loadDashboard(false)">刷新</n-button>
        <n-space align="center" :size="6">
          <n-switch v-model:value="autoRefresh" size="small" />
          <span style="font-size: 12px; color: var(--c-ink-2)">20s 自动刷新</span>
        </n-space>
        <n-button v-if="dash" secondary @click="copyShoppingList">复制买菜清单</n-button>
        <n-button v-if="dash" secondary :loading="posterLoading" @click="downloadPoster">
          下载小程序码海报
        </n-button>
        <n-button
          v-if="dash"
          :type="dash.gathering.status === 'locked' ? 'warning' : 'primary'"
          @click="toggleLock"
        >
          {{ dash.gathering.status === 'locked' ? '解锁菜单' : '一键锁菜' }}
        </n-button>
      </n-space>
    </div>

    <n-spin :show="loading">
      <!-- 临时起意做客申请审批区（待审优先展示，无需依赖已有场次） -->
      <n-card
        v-if="pendingDropIns.length > 0 || showAllDropIns"
        size="small"
        style="margin-bottom: 16px"
      >
        <template #header>
          <n-space align="center" :size="8">
            <span>临时起意做客申请</span>
            <span v-if="pendingDropIns.length > 0" class="mi-pill mi-pill-primary">
              {{ pendingDropIns.length }} 条待确认
            </span>
          </n-space>
        </template>
        <template #header-extra>
          <n-space align="center" :size="8">
            <n-switch v-model:value="showAllDropIns" size="small" />
            <span style="font-size: 12px; color: var(--c-ink-2)">显示已处理记录</span>
          </n-space>
        </template>

        <div v-if="visibleDropIns.length === 0" style="color: var(--c-ink-2); font-size: 13px">
          暂无待处理的临时做客申请
        </div>

        <div v-else class="drop-in-list">
          <div v-for="req in visibleDropIns" :key="req.id" class="drop-in-row">
            <div style="flex: 1; min-width: 220px">
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
                <strong>{{ req.guestName }}</strong>
                <span class="mi-pill mi-pill-malt">
                  {{ req.desiredDate }} {{ req.desiredTime || '时间待商议' }}
                </span>
                <span class="mi-pill">{{ req.partySize }} 人</span>
                <span
                  class="mi-pill"
                  :class="
                    req.status === 'pending'
                      ? 'mi-pill-primary'
                      : req.status === 'accepted'
                        ? 'mi-pill-sage'
                        : 'mi-pill-rose'
                  "
                >
                  {{
                    req.status === 'pending'
                      ? '待确认'
                      : req.status === 'accepted'
                        ? '已通过'
                        : '已婉拒'
                  }}
                </span>
              </div>
              <div v-if="req.message" style="font-size: 13px; color: var(--c-ink-2); margin-top: 6px">
                来客留言：{{ req.message }}
              </div>
              <div
                v-if="req.status !== 'pending' && (req.gatheringTitle || req.hostReply)"
                style="font-size: 12px; color: var(--c-ink-2); margin-top: 4px"
              >
                <span v-if="req.gatheringTitle">已安排场次：{{ req.gatheringTitle }}</span>
                <span v-if="req.gatheringTitle && req.hostReply"> · </span>
                <span v-if="req.hostReply">回复：{{ req.hostReply }}</span>
              </div>
            </div>

            <n-space size="small">
              <n-button
                v-if="req.status === 'pending'"
                size="small"
                type="primary"
                @click="openDropInReview(req)"
              >
                审批处理
              </n-button>
              <n-button
                v-else
                size="small"
                quaternary
                type="error"
                @click="confirmDeleteDropIn(req)"
              >
                删除
              </n-button>
            </n-space>
          </div>
        </div>
      </n-card>

      <div
        v-else-if="dropIns.length > 0"
        style="margin-bottom: 12px; display: flex; justify-content: flex-end"
      >
        <n-button size="tiny" quaternary @click="showAllDropIns = true">
          查看历史临时做客申请（{{ dropIns.length }}）
        </n-button>
      </div>

      <n-empty v-if="!loading && !dash" description="暂无聚会场次，请先前往「聚会场次」新建一场" />

      <template v-if="dash">
        <!-- 顶部场次信息与厨房进度 -->
        <n-card style="margin-bottom: 16px">
          <div class="status-strip">
            <div>
              <div class="mi-overline">{{ dash.gathering.issueNo }}</div>
              <div style="font-size: 18px; font-weight: 600; margin-top: 2px">
                {{ dash.gathering.title }}
                <span class="mi-pill mi-pill-malt" style="margin-left: 8px">
                  {{ statusLabelMap[dash.gathering.status] || dash.gathering.status }}
                </span>
              </div>
              <div style="font-size: 13px; color: var(--c-ink-2); margin-top: 4px">
                时间：{{ dash.gathering.eventDate || '未设日期' }} {{ dash.gathering.eventTime || '' }}
                <span style="margin: 0 8px">·</span>
                口令：{{ dash.gathering.inviteCode || '免口令开放' }}
              </div>
            </div>

            <div class="kitchen-stage-bar">
              <div style="font-size: 12px; color: var(--c-ink-2); margin-bottom: 6px">
                厨房进度一键播报（带锁标识的阶段将自动锁菜）
              </div>
              <n-space wrap size="small">
                <n-button
                  v-for="st in dash.kitchenStages"
                  :key="st.key"
                  size="small"
                  :type="dash.gathering.kitchenStatus === st.key ? 'primary' : 'default'"
                  :secondary="dash.gathering.kitchenStatus !== st.key"
                  @click="setKitchenStage(st)"
                >
                  {{ st.label }}{{ st.autoLockMenu ? ' [锁]' : '' }}
                </n-button>
              </n-space>
            </div>
          </div>
        </n-card>

        <!-- 核心指标卡 -->
        <n-grid cols="2 s:4" :x-gap="12" :y-gap="12" responsive="screen" style="margin-bottom: 16px">
          <n-grid-item>
            <n-card size="small">
              <div class="mi-overline">GOING</div>
              <div class="mi-display-num">{{ dash.metrics.goingPeopleTotal }}</div>
              <div style="font-size: 12px; color: var(--c-ink-2); margin-top: 4px">
                赴约人数（{{ dash.metrics.goingGroupCount }} 组）
              </div>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card size="small">
              <div class="mi-overline">MAYBE / NO</div>
              <div class="mi-display-num">
                {{ dash.metrics.maybeGroupCount }} / {{ dash.metrics.declinedGroupCount }}
              </div>
              <div style="font-size: 12px; color: var(--c-ink-2); margin-top: 4px">待定 / 缺席</div>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card size="small">
              <div class="mi-overline">DISHES</div>
              <div class="mi-display-num">{{ dash.metrics.dishTotalCount }}</div>
              <div style="font-size: 12px; color: var(--c-ink-2); margin-top: 4px">本场待准备菜品</div>
            </n-card>
          </n-grid-item>
          <n-grid-item>
            <n-card size="small">
              <div class="mi-overline">CHECKED</div>
              <div class="mi-display-num">
                {{ dash.metrics.dishCheckedCount }} / {{ dash.metrics.dishTotalCount }}
              </div>
              <div style="font-size: 12px; color: var(--c-ink-2); margin-top: 4px">买菜划勾进度</div>
            </n-card>
          </n-grid-item>
        </n-grid>

        <!-- 买菜划勾 + 忌口与活动侧栏 -->
        <n-grid cols="1 l:3" :x-gap="16" :y-gap="16" responsive="screen" style="margin-bottom: 16px">
          <n-grid-item span="1 l:2">
            <n-card title="单手买菜划勾与忌口提醒" content-style="padding: 0">
              <template #header-extra>
                <n-space align="center" :size="12" wrap>
                  <n-space align="center" :size="4">
                    <n-switch v-model:value="pinUncheckedTop" size="small" />
                    <span style="font-size: 12px; color: var(--c-ink-2)">未购置顶</span>
                  </n-space>
                  <n-space align="center" :size="4">
                    <n-switch v-model:value="hideChecked" size="small" />
                    <span style="font-size: 12px; color: var(--c-ink-2)">仅看未购</span>
                  </n-space>
                </n-space>
              </template>

              <div v-if="dash.dishSummary.length === 0" style="padding: 32px">
                <n-empty description="还没有朋友点菜" />
              </div>

              <div v-else-if="displayDishSummary.length === 0" style="padding: 32px">
                <n-empty description="本场所有菜品均已划勾买齐" />
              </div>

              <div v-else>
                <div
                  v-for="item in displayDishSummary"
                  :key="item.checkKey"
                  class="shopping-row"
                  :class="{ 'is-checked': item.checked }"
                  @click="toggleDishCheck(item)"
                >
                  <div class="shopping-check-circle">
                    <span v-if="item.checked">✓</span>
                  </div>
                  <div style="flex: 1; min-width: 0">
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap">
                      <div style="display: flex; align-items: center; gap: 8px">
                        <span class="shopping-dish-name">{{ item.dishName }}</span>
                        <span class="mi-pill" style="background: var(--c-bg); color: var(--c-ink-2)">{{ item.categoryName }}</span>
                      </div>
                      <span :class="item.countMode === 'portion' ? 'mi-pill mi-pill-mist' : 'mi-pill mi-pill-primary'">
                        {{ item.countMode === 'portion' ? `共 ${item.totalQuantity} 份` : `${item.peopleCount} 人想吃` }}
                      </span>
                    </div>

                    <div v-if="item.ingredientsHint" class="shopping-hint shopping-meta">
                      备料：{{ item.ingredientsHint }}
                    </div>

                    <div class="shopping-guests shopping-meta">
                      <span
                        v-for="g in item.guests"
                        :key="g.userId"
                        class="shopping-guest-chip"
                      >
                        <span>{{ g.userName }}{{ item.countMode === 'portion' ? ` x${g.quantity}` : '' }}</span>
                        <span
                          v-for="tag in g.dietaryTags"
                          :key="tag"
                          class="mi-pill mi-pill-rose"
                        >
                          {{ tag }}
                        </span>
                        <span v-if="g.dietaryNote" class="mi-pill mi-pill-rose">
                          {{ g.dietaryNote }}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </n-card>
          </n-grid-item>

          <n-grid-item>
            <n-space vertical :size="16">
              <n-card title="全员忌口避雷总表" size="small">
                <div v-if="dash.dietaryOverview.length === 0" style="color: var(--c-ink-2); font-size: 13px">
                  本场暂无忌口提醒
                </div>
                <n-space v-else vertical :size="10">
                  <div v-for="d in dash.dietaryOverview" :key="d.userId">
                    <div style="font-weight: 600; margin-bottom: 4px">{{ d.userName }}</div>
                    <n-space size="small" wrap>
                      <span v-for="t in d.dietaryTags" :key="t" class="mi-pill mi-pill-rose">{{ t }}</span>
                      <span v-if="d.dietaryNote" class="mi-pill mi-pill-rose">{{ d.dietaryNote }}</span>
                    </n-space>
                  </div>
                </n-space>
              </n-card>

              <n-card title="饭后活动与自由愿望" size="small">
                <div v-if="dash.activitySummary.length === 0 && dash.customWishes.length === 0" style="color: var(--c-ink-2); font-size: 13px">
                  暂无活动勾选或自定义愿望
                </div>
                <n-space v-if="dash.activitySummary.length > 0" wrap size="small" style="margin-bottom: 12px">
                  <span v-for="a in dash.activitySummary" :key="a.title" class="mi-pill mi-pill-mist">
                    {{ a.title }} · {{ a.count }}人
                  </span>
                </n-space>
                <div v-for="w in dash.customWishes" :key="w.userId" style="font-size: 13px; padding: 6px 0; border-top: 1px solid var(--c-line)">
                  <strong>{{ w.userName }}：</strong>{{ w.text }}
                </div>
              </n-card>
            </n-space>
          </n-grid-item>
        </n-grid>

        <!-- 赴约回执全量 CRUD（含代客录单与改单） -->
        <n-card title="本场赴约回执明细（支持代客录单与不受锁单限制修改）">
          <template #header-extra>
            <n-button type="primary" size="small" @click="openOrderModal(null)">
              + 代客新建回执
            </n-button>
          </template>

          <n-data-table
            :columns="orderColumns"
            :data="dash.orders"
            :bordered="false"
            :scroll-x="880"
          />
        </n-card>
      </template>
    </n-spin>

    <!-- 临时起意做客审批弹窗 -->
    <n-modal
      v-model:show="reviewModalOpen"
      preset="card"
      title="审批临时起意做客申请"
      style="width: 520px; max-width: 94vw"
    >
      <div v-if="reviewTarget" style="margin-bottom: 14px; font-size: 13px; color: var(--c-ink-2); line-height: 1.7">
        <div>
          来客：<strong>{{ reviewTarget.guestName }}</strong> · 期望时间：
          <strong>{{ reviewTarget.desiredDate }} {{ reviewTarget.desiredTime || '时间待商议' }}</strong>
          · {{ reviewTarget.partySize }} 人
        </div>
        <div v-if="reviewTarget.message">留言：{{ reviewTarget.message }}</div>
      </div>

      <n-form label-placement="top">
        <n-form-item label="处理方式">
          <n-radio-group v-model:value="reviewForm.action">
            <n-space vertical :size="8">
              <n-radio value="accept_new">同意并按此时间新建聚会（申请人自动免口令直达）</n-radio>
              <n-radio value="accept_existing" :disabled="activeGatheringOptions.length === 0">
                同意并邀入已有聚会场次（申请人自动免口令直达）
              </n-radio>
              <n-radio value="decline">婉拒本次申请</n-radio>
            </n-space>
          </n-radio-group>
        </n-form-item>

        <template v-if="reviewForm.action === 'accept_new'">
          <n-form-item label="新聚会标题">
            <n-input v-model:value="reviewForm.title" placeholder="例如：周六临时小聚" />
          </n-form-item>
          <n-form-item label="邀请码（选填，留空则开放；申请人已自动放行）">
            <n-input v-model:value="reviewForm.inviteCode" placeholder="选填，例如：8899" />
          </n-form-item>
        </template>

        <n-form-item v-if="reviewForm.action === 'accept_existing'" label="选择已有场次">
          <n-select
            v-model:value="reviewForm.gatheringId"
            :options="activeGatheringOptions"
            placeholder="请选择开放或锁单中的聚会场次"
          />
        </n-form-item>

        <n-form-item :label="reviewForm.action === 'decline' ? '婉拒说明（选填，将展示给来客）' : '给来客的回复（选填）'">
          <n-input
            v-model:value="reviewForm.hostReply"
            type="textarea"
            :rows="2"
            placeholder="例如：欢迎随时来，已经为你开好这桌了 / 这周不在家，下周约"
          />
        </n-form-item>
      </n-form>

      <template #footer>
        <n-space justify="end">
          <n-button @click="reviewModalOpen = false">取消</n-button>
          <n-button
            :type="reviewForm.action === 'decline' ? 'warning' : 'primary'"
            :loading="reviewSubmitting"
            @click="submitDropInReview"
          >
            确认提交
          </n-button>
        </n-space>
      </template>
    </n-modal>

    <!-- 代客录单 / 编辑回执抽屉 -->
    <n-drawer v-model:show="orderDrawerOpen" :width="520" placement="right">
      <n-drawer-content :title="editingOrder ? '编辑来客回执' : '代客新建回执'" closable>
        <n-form label-placement="top">
          <n-form-item label="选择来客">
            <n-select
              v-model:value="orderForm.userId"
              :options="userOptions"
              filterable
              :disabled="Boolean(editingOrder)"
              placeholder="选择已登记或代建来客"
            />
          </n-form-item>

          <n-grid cols="2" :x-gap="12">
            <n-grid-item>
              <n-form-item label="赴约状态">
                <n-select
                  v-model:value="orderForm.rsvpStatus"
                  :options="[
                    { label: '欣然赴约', value: 'going' },
                    { label: '还在确认', value: 'maybe' },
                    { label: '这次来不了', value: 'declined' },
                  ]"
                />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="回执有效性">
                <n-select
                  v-model:value="orderForm.status"
                  :options="[
                    { label: '有效', value: 'active' },
                    { label: '已取消', value: 'cancelled' },
                  ]"
                />
              </n-form-item>
            </n-grid-item>
          </n-grid>

          <template v-if="orderForm.rsvpStatus !== 'declined'">
            <n-grid cols="2" :x-gap="12">
              <n-grid-item>
                <n-form-item label="同行人数">
                  <n-input-number v-model:value="orderForm.partySize" :min="1" :max="10" style="width: 100%" />
                </n-form-item>
              </n-grid-item>
              <n-grid-item>
                <n-form-item label="预计到达时间（ETA）">
                  <n-input v-model:value="orderForm.eta" placeholder="例如：准点到达 / 19:00" />
                </n-form-item>
              </n-grid-item>
            </n-grid>

            <n-form-item label="本场点选菜品">
              <div style="width: 100%">
                <n-space vertical :size="8">
                  <div
                    v-for="(it, idx) in orderForm.items"
                    :key="idx"
                    style="display: flex; gap: 8px; align-items: center"
                  >
                    <n-select
                      v-model:value="it.dishId"
                      :options="dishOptions"
                      filterable
                      placeholder="选择菜品"
                      style="flex: 1"
                    />
                    <n-input-number v-model:value="it.quantity" :min="1" :max="10" style="width: 96px" />
                    <n-button size="small" quaternary type="error" @click="orderForm.items.splice(idx, 1)">
                      移除
                    </n-button>
                  </div>
                  <n-button size="small" dashed block @click="orderForm.items.push({ dishId: null, quantity: 1 })">
                    + 添加一道菜
                  </n-button>
                </n-space>
              </div>
            </n-form-item>

            <n-form-item label="饭后预设活动">
              <n-select
                v-model:value="orderForm.activityIds"
                multiple
                :options="activityOptions"
                placeholder="可多选预设活动"
              />
            </n-form-item>

            <n-form-item label="自由定制愿望">
              <n-input v-model:value="orderForm.customActivity" type="textarea" :rows="2" />
            </n-form-item>
          </template>

          <n-form-item label="本场忌口标签">
            <n-select
              v-model:value="orderForm.dietaryTags"
              multiple
              filterable
              tag
              :options="dietaryTagOptions"
              placeholder="选择或输入本场忌口"
            />
          </n-form-item>

          <n-form-item label="忌口补充说明">
            <n-input v-model:value="orderForm.dietaryNote" />
          </n-form-item>

          <n-form-item label="备注 / 祝福留言">
            <n-input v-model:value="orderForm.remark" type="textarea" :rows="2" />
          </n-form-item>
        </n-form>

        <template #footer>
          <n-space justify="end">
            <n-button @click="orderDrawerOpen = false">取消</n-button>
            <n-button type="primary" :loading="savingOrder" @click="saveOrder">保存回执</n-button>
          </n-space>
        </template>
      </n-drawer-content>
    </n-drawer>
  </div>
</template>

<script setup>
/**
 * 聚会工作台视图
 * 覆盖场次切换、厨房进度播报、20s 自动刷新、手机端单手买菜划勾与忌口碰撞提醒、
 * 750x1334 杂志风小程序码海报合成下载，以及不受锁单限制的代客录单/改单。
 */
import { ref, computed, h, onMounted, onUnmounted, watch } from 'vue';
import {
  NSpace,
  NSelect,
  NButton,
  NSwitch,
  NSpin,
  NEmpty,
  NCard,
  NGrid,
  NGridItem,
  NDataTable,
  NDrawer,
  NDrawerContent,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NModal,
  NRadio,
  NRadioGroup,
  useMessage,
  useDialog,
} from 'naive-ui';
import { adminApi, setPendingDropInCount } from '../api/admin.js';
import { GATHERING_STATUS_LABELS, RSVP_STATUS_LABELS } from '../constants/labels.js';

const message = useMessage();
const dialog = useDialog();

const loading = ref(false);
const autoRefresh = ref(false);
const pinUncheckedTop = ref(true);
const hideChecked = ref(false);
const posterLoading = ref(false);
const gatherings = ref([]);
const selectedGatheringId = ref(null);
const dash = ref(null);
const dropIns = ref([]);
const showAllDropIns = ref(false);
const reviewModalOpen = ref(false);
const reviewTarget = ref(null);
const reviewSubmitting = ref(false);
const reviewForm = ref({
  action: 'accept_new',
  gatheringId: null,
  title: '',
  inviteCode: '',
  hostReply: '',
});
let autoRefreshTimer = null;
let auxLoadedAt = 0;

const users = ref([]);
const dishes = ref([]);
const activities = ref([]);
const dietaryDict = ref([]);

const orderDrawerOpen = ref(false);
const editingOrder = ref(null);
const savingOrder = ref(false);
const orderForm = ref({
  userId: null,
  rsvpStatus: 'going',
  status: 'active',
  partySize: 1,
  eta: '',
  activityIds: [],
  customActivity: '',
  dietaryTags: [],
  dietaryNote: '',
  remark: '',
  items: [],
});

const statusLabelMap = GATHERING_STATUS_LABELS;
const rsvpLabelMap = RSVP_STATUS_LABELS;

const gatheringOptions = computed(() =>
  gatherings.value.map((g) => ({
    label: `${g.issueNo} · ${g.title}（${statusLabelMap[g.status] || g.status}）`,
    value: g.id,
  }))
);

const activeGatheringOptions = computed(() =>
  gatherings.value
    .filter((g) => g.status === 'active' || g.status === 'locked')
    .map((g) => ({
      label: `${g.eventDate || '待定'} ${g.eventTime || ''} · ${g.title}`.trim(),
      value: g.id,
    }))
);

const pendingDropIns = computed(() => dropIns.value.filter((d) => d.status === 'pending'));
const visibleDropIns = computed(() => (showAllDropIns.value ? dropIns.value : pendingDropIns.value));

/** 根据「仅看未购」与「未购置顶」动态过滤排序买菜清单 */
const displayDishSummary = computed(() => {
  const list = dash.value?.dishSummary || [];
  const filtered = hideChecked.value ? list.filter((d) => !d.checked) : list.slice();
  if (pinUncheckedTop.value) {
    filtered.sort((a, b) => Number(a.checked) - Number(b.checked));
  }
  return filtered;
});

const userOptions = computed(() =>
  users.value.map((u) => {
    const tagPart = u.wxTag ? ` [#${u.wxTag}]` : '';
    const hostPart = u.isHost ? ' (主人)' : '';
    return {
      label: `${u.realName || '未登记'}${tagPart}${hostPart}`,
      value: u.id,
    };
  })
);

const dishOptions = computed(() =>
  dishes.value.map((d) => ({
    label: `${d.name}（${d.countMode === 'portion' ? '按份' : '合餐'}${d.isAvailable ? '' : '·停供'}）`,
    value: d.id,
  }))
);

const activityOptions = computed(() =>
  activities.value.map((a) => ({ label: a.title, value: a.id }))
);

const dietaryTagOptions = computed(() =>
  dietaryDict.value.map((t) => ({ label: t, value: t }))
);

const orderColumns = [
  {
    title: '来客',
    key: 'userName',
    width: 110,
    render: (row) => h('strong', row.userName),
  },
  {
    title: '状态',
    key: 'rsvpStatus',
    width: 110,
    render: (row) => {
      if (row.status === 'cancelled') {
        return h('span', { class: 'mi-pill mi-pill-rose' }, '已取消');
      }
      const cls =
        row.rsvpStatus === 'going'
          ? 'mi-pill mi-pill-sage'
          : row.rsvpStatus === 'maybe'
            ? 'mi-pill mi-pill-malt'
            : 'mi-pill';
      return h('span', { class: cls }, rsvpLabelMap[row.rsvpStatus] || row.rsvpStatus);
    },
  },
  {
    title: '人数 / ETA',
    key: 'eta',
    width: 140,
    render: (row) => (row.rsvpStatus === 'declined' ? '-' : `${row.partySize} 人 · ${row.eta || '未填'}`),
  },
  {
    title: '所选菜品',
    key: 'items',
    render: (row) =>
      row.items.length === 0
        ? '-'
        : row.items
            .map((i) => (i.countMode === 'portion' ? `${i.dishName} x${i.quantity}` : i.dishName))
            .join('、'),
  },
  {
    title: '忌口',
    key: 'dietaryTags',
    width: 180,
    render: (row) => {
      const list = [...(row.dietaryTags || []), row.dietaryNote].filter(Boolean);
      if (list.length === 0) return '-';
      return h(
        'div',
        { style: 'display:flex;flex-wrap:wrap;gap:4px' },
        list.map((t) => h('span', { class: 'mi-pill mi-pill-rose' }, t))
      );
    },
  },
  {
    title: '备注 / 留言',
    key: 'remark',
    width: 160,
    render: (row) => row.remark || row.customActivity || '-',
  },
  {
    title: '操作',
    key: 'actions',
    width: 130,
    render: (row) =>
      h(NSpace, { size: 'small' }, () => [
        h(
          NButton,
          { size: 'tiny', secondary: true, onClick: () => openOrderModal(row) },
          { default: () => '编辑' }
        ),
        h(
          NButton,
          { size: 'tiny', quaternary: true, type: 'error', onClick: () => confirmDeleteOrder(row) },
          { default: () => '删除' }
        ),
      ]),
  },
];

async function loadDashboard(silent = false) {
  if (!silent) loading.value = true;
  try {
    const [res, dropInList] = await Promise.all([
      adminApi.getDashboard(selectedGatheringId.value),
      adminApi.listDropIns().catch(() => []),
    ]);
    gatherings.value = res.gatherings || [];
    dash.value = res.dashboard;
    dropIns.value = dropInList || [];
    setPendingDropInCount(dropIns.value.filter((r) => r.status === 'pending').length);
    if (res.dashboard && !selectedGatheringId.value) {
      selectedGatheringId.value = res.dashboard.gathering.id;
    }
  } finally {
    if (!silent) loading.value = false;
  }
}

/** 打开临时起意做客申请审批弹窗 */
function openDropInReview(req) {
  reviewTarget.value = req;
  reviewForm.value = {
    action: 'accept_new',
    gatheringId: activeGatheringOptions.value[0]?.value || null,
    title: `${req.guestName}的临时小聚`,
    inviteCode: '',
    hostReply: '',
  };
  reviewModalOpen.value = true;
}

/** 提交临时起意审批结果并刷新工作台 */
async function submitDropInReview() {
  if (!reviewTarget.value) return;
  if (reviewForm.value.action === 'accept_existing' && !reviewForm.value.gatheringId) {
    message.warning('请选择要邀入的聚会场次');
    return;
  }
  reviewSubmitting.value = true;
  try {
    const payload = {
      action: reviewForm.value.action,
      hostReply: reviewForm.value.hostReply,
    };
    if (reviewForm.value.action === 'accept_new') {
      payload.title = reviewForm.value.title;
      payload.inviteCode = reviewForm.value.inviteCode;
    } else if (reviewForm.value.action === 'accept_existing') {
      payload.gatheringId = reviewForm.value.gatheringId;
    }
    const res = await adminApi.reviewDropIn(reviewTarget.value.id, payload);
    reviewModalOpen.value = false;
    if (res.createdGatheringId) {
      selectedGatheringId.value = res.createdGatheringId;
      message.success('已同意并新建聚会场次，申请人已自动放行');
    } else if (reviewForm.value.action === 'accept_existing') {
      message.success('已同意并邀入所选场次');
    } else {
      message.success('已婉拒该临时做客申请');
    }
    await loadDashboard(false);
  } finally {
    reviewSubmitting.value = false;
  }
}

/** 删除已处理的临时起意申请记录 */
function confirmDeleteDropIn(req) {
  dialog.warning({
    title: '删除申请记录',
    content: `确定删除「${req.guestName}」的这条临时做客记录吗？`,
    positiveText: '确认删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.deleteDropIn(req.id);
      message.success('记录已删除');
      await loadDashboard(true);
    },
  });
}

async function loadAuxData(force = false) {
  if (!force && auxLoadedAt && Date.now() - auxLoadedAt < 30000 && users.value.length > 0) {
    return;
  }
  const [u, d, a, s] = await Promise.all([
    adminApi.listUsers(),
    adminApi.listDishes(),
    adminApi.listActivities(),
    adminApi.getSettings(),
  ]);
  users.value = u;
  dishes.value = d;
  activities.value = a;
  dietaryDict.value = s.dictionaries?.dietaryTags || [];
  auxLoadedAt = Date.now();
}

/** 整行点击切换单道菜买菜划勾状态（单键原子 Patch 防双人买菜并发覆盖，失败回滚） */
async function toggleDishCheck(item) {
  const nextChecked = !item.checked;
  item.checked = nextChecked;
  dash.value.gathering.checkedState = {
    ...(dash.value.gathering.checkedState || {}),
    [item.checkKey]: nextChecked,
  };
  dash.value.metrics.dishCheckedCount = dash.value.dishSummary.filter((d) => d.checked).length;
  try {
    const res = await adminApi.saveCheckedState(dash.value.gathering.id, {
      key: item.checkKey,
      checked: nextChecked,
    });
    if (res?.checkedState) {
      dash.value.gathering.checkedState = res.checkedState;
      for (const d of dash.value.dishSummary) {
        d.checked = Boolean(res.checkedState[d.checkKey]);
      }
      dash.value.metrics.dishCheckedCount = dash.value.dishSummary.filter((d) => d.checked).length;
    }
  } catch {
    item.checked = !nextChecked;
    dash.value.gathering.checkedState = {
      ...(dash.value.gathering.checkedState || {}),
      [item.checkKey]: !nextChecked,
    };
    dash.value.metrics.dishCheckedCount = dash.value.dishSummary.filter((d) => d.checked).length;
  }
}

async function setKitchenStage(stage) {
  await adminApi.updateGatheringStatus(dash.value.gathering.id, {
    kitchenStatus: stage.key,
  });
  message.success(`已切换厨房进度：${stage.label}`);
  await loadDashboard();
}

async function toggleLock() {
  const isLocked = dash.value.gathering.status === 'locked';
  await adminApi.updateGatheringStatus(dash.value.gathering.id, {
    status: isLocked ? 'active' : 'locked',
  });
  message.success(isLocked ? '已解锁菜单，客人可继续调整菜品' : '已锁定菜单，进入备菜阶段');
  await loadDashboard();
}

async function copyShoppingList() {
  try {
    await navigator.clipboard.writeText(dash.value.shoppingListText);
    message.success('买菜清单已复制到剪贴板');
  } catch {
    message.error('复制失败，请手动授权剪贴板权限');
  }
}

/** 拉取本场带参小程序码并在前端 Canvas 合成 750x1334 杂志风邀请海报下载 */
async function downloadPoster() {
  posterLoading.value = true;
  try {
    const blob = await adminApi.getWxaCodeBlob(dash.value.gathering.id);
    const qrImg = await createImageBitmap(blob);

    const canvas = document.createElement('canvas');
    canvas.width = 750;
    canvas.height = 1334;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#F5F0E8';
    ctx.fillRect(0, 0, 750, 1334);

    // 杂志内卡（兼容旧版手机浏览器，不依赖 ctx.roundRect）
    ctx.fillStyle = '#FDFBF7';
    ctx.beginPath();
    const rx = 56;
    const ry = 80;
    const rw = 638;
    const rh = 1174;
    const rr = 32;
    ctx.moveTo(rx + rr, ry);
    ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, rr);
    ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, rr);
    ctx.arcTo(rx, ry + rh, rx, ry, rr);
    ctx.arcTo(rx, ry, rx + rw, ry, rr);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#E8E0D5';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 顶部期号与标题
    ctx.fillStyle = '#75695F';
    ctx.font = '26px MiSerif, Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Mi Casa · ${dash.value.gathering.issueNo}`, 375, 190);

    ctx.fillStyle = '#3B3431';
    ctx.font = '600 54px "PingFang SC", sans-serif';
    ctx.fillText('欢迎来到我家', 375, 285);

    ctx.strokeStyle = '#E8E0D5';
    ctx.beginPath();
    ctx.moveTo(260, 340);
    ctx.lineTo(490, 340);
    ctx.stroke();

    ctx.fillStyle = '#3B3431';
    ctx.font = '600 44px "PingFang SC", sans-serif';
    ctx.fillText(dash.value.gathering.title, 375, 440);

    ctx.fillStyle = '#8F5440';
    ctx.font = '300 52px "PingFang SC", sans-serif';
    const dateLine = `${dash.value.gathering.eventDate || ''} ${dash.value.gathering.eventTime || ''}`.trim();
    ctx.fillText(dateLine || '期待相聚', 375, 530);

    if (dash.value.gathering.announcement) {
      ctx.fillStyle = '#75695F';
      ctx.font = '26px "PingFang SC", sans-serif';
      const txt = dash.value.gathering.announcement.slice(0, 26);
      ctx.fillText(txt, 375, 620);
    }

    // 居中 280px 小程序码
    ctx.drawImage(qrImg, (750 - 280) / 2, 740, 280, 280);

    ctx.fillStyle = '#75695F';
    ctx.font = '24px "PingFang SC", sans-serif';
    ctx.fillText('长按识别小程序码，选几道想吃的菜', 375, 1086);

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `micasa-${dash.value.gathering.issueNo}-poster.png`;
    a.click();
    message.success('海报已生成并开始下载');
  } finally {
    posterLoading.value = false;
  }
}

async function openOrderModal(row) {
  await loadAuxData();
  editingOrder.value = row;
  if (row) {
    orderForm.value = {
      userId: row.userId,
      rsvpStatus: row.rsvpStatus,
      status: row.status,
      partySize: row.partySize || 1,
      eta: row.eta || '',
      activityIds: [...(row.activityIds || [])],
      customActivity: row.customActivity || '',
      dietaryTags: [...(row.dietaryTags || [])],
      dietaryNote: row.dietaryNote || '',
      remark: row.remark || '',
      items: (row.items || [])
        .filter((i) => i.dishId)
        .map((i) => ({ dishId: i.dishId, quantity: i.quantity })),
    };
  } else {
    orderForm.value = {
      userId: null,
      rsvpStatus: 'going',
      status: 'active',
      partySize: 1,
      eta: '准点到达',
      activityIds: [],
      customActivity: '',
      dietaryTags: [],
      dietaryNote: '',
      remark: '',
      items: [],
    };
  }
  orderDrawerOpen.value = true;
}

async function saveOrder() {
  if (!orderForm.value.userId) {
    message.warning('请选择来客');
    return;
  }
  savingOrder.value = true;
  try {
    const cleanItems = orderForm.value.items.filter((i) => i.dishId);
    const payload = {
      gatheringId: dash.value.gathering.id,
      userId: orderForm.value.userId,
      rsvpStatus: orderForm.value.rsvpStatus,
      status: orderForm.value.status,
      partySize: orderForm.value.rsvpStatus === 'declined' ? 0 : orderForm.value.partySize,
      eta: orderForm.value.eta,
      activityIds: orderForm.value.activityIds,
      customActivity: orderForm.value.customActivity,
      dietaryTags: orderForm.value.dietaryTags,
      dietaryNote: orderForm.value.dietaryNote,
      remark: orderForm.value.remark,
      items: cleanItems,
    };

    if (editingOrder.value) {
      await adminApi.updateOrder(editingOrder.value.id, payload);
      message.success('回执已更新');
    } else {
      await adminApi.createOrder(payload);
      message.success('代客回执已创建');
    }
    orderDrawerOpen.value = false;
    await loadDashboard();
  } finally {
    savingOrder.value = false;
  }
}

function confirmDeleteOrder(row) {
  dialog.warning({
    title: '删除回执记录',
    content: `确定删除「${row.userName}」的本场回执吗？删除后不可恢复。`,
    positiveText: '确认删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      await adminApi.deleteOrder(row.id);
      message.success('已删除');
      await loadDashboard();
    },
  });
}

function stopAutoRefresh() {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
}

watch(autoRefresh, (enabled) => {
  stopAutoRefresh();
  if (enabled) {
    autoRefreshTimer = setInterval(() => {
      if (!orderDrawerOpen.value && !reviewModalOpen.value) {
        loadDashboard(true);
      }
    }, 20000);
  }
});

onMounted(() => loadDashboard(false));
onUnmounted(stopAutoRefresh);
</script>

<style scoped>
.status-strip {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
}
.kitchen-stage-bar {
  max-width: 560px;
}
.drop-in-list {
  display: flex;
  flex-direction: column;
}
.drop-in-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid var(--c-line);
}
.drop-in-row:first-child {
  border-top: none;
  padding-top: 0;
}
</style>
