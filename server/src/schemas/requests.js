/**
 * 小程序端与管理后台写接口入参 Zod 校验规则集合
 * 所有写接口入参必须经此模块解析后再进入数据库写入逻辑。
 */
import { z } from 'zod';
import {
  uiCopySchema,
  moduleConfigSchema,
  dictionariesSchema,
  locationGuideSchema,
  webhookConfigSchema,
  moduleOverridesSchema,
} from './settings.js';

/** 校验 YYYY-MM-DD 是否为真实存在的公历日期（拦阻如 2026-12-98、2026-02-30 等非法日期） */
function isValidCalendarDate(val) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 校验 HH:mm 是否为合法 24 小时制时间（00:00 - 23:59） */
function isValidClockTime(val) {
  if (!/^\d{2}:\d{2}$/.test(val)) return false;
  const [h, m] = val.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

const optionalDateSchema = z
  .string()
  .trim()
  .max(30)
  .default('')
  .refine((v) => v === '' || isValidCalendarDate(v), {
    message: '聚会日期格式须为有效的 YYYY-MM-DD（例如 2026-12-20）',
  });

const optionalTimeSchema = z
  .string()
  .trim()
  .max(20)
  .default('')
  .refine((v) => v === '' || isValidClockTime(v), {
    message: '时间格式须为有效的 HH:mm（例如 18:30）',
  });

export const wxLoginSchema = z.object({
  code: z.string().trim().min(1, 'code 不能为空').max(200),
  mockOpenid: z.string().trim().max(100).optional(),
});

export const updateProfileSchema = z.object({
  realName: z.string().trim().min(2, '称呼至少 2 个字').max(20, '称呼最多 20 个字'),
  dietaryTags: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
  dietaryNote: z.string().trim().max(200).default(''),
  gatheringId: z.coerce.number().int().positive().optional(),
  inviteToken: z.string().trim().max(64).optional(),
  inviteCode: z.string().trim().max(64).optional(),
});

export const hostBindSchema = z.object({
  adminPassword: z.string().min(1, '请输入管理员密码').max(200),
});

export const verifyInviteCodeSchema = z.object({
  inviteCode: z.string().trim().min(1, '请输入口令').max(64),
});

const orderItemInputSchema = z.object({
  dishId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().min(1).max(10).default(1),
});

export const upsertOrderSchema = z.object({
  rsvpStatus: z.enum(['going', 'maybe', 'declined']).default('going'),
  partySize: z.coerce.number().int().min(0).max(10).default(1),
  eta: z.string().trim().max(60).default(''),
  activityIds: z.array(z.coerce.number().int().positive()).max(30).default([]),
  customActivity: z.string().trim().max(300).default(''),
  dietaryTags: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
  dietaryNote: z.string().trim().max(200).default(''),
  remark: z.string().trim().max(300).default(''),
  items: z.array(orderItemInputSchema).max(60).default([]),
});

export const adminLoginSchema = z.object({
  password: z.string().min(1, '请输入密码').max(200),
});

export const gatheringWriteSchema = z.object({
  issueNo: z.string().trim().max(30).default(''),
  title: z.string().trim().min(1, '请输入场次标题').max(80),
  coverUrl: z.string().trim().max(300).default(''),
  eventDate: optionalDateSchema,
  eventTime: optionalTimeSchema,
  announcement: z.string().trim().max(500).default(''),
  inviteCode: z.string().trim().max(64).default(''),
  kitchenStatus: z.string().trim().min(1).max(32).default('received'),
  status: z.enum(['draft', 'active', 'locked', 'archived']).default('active'),
  isDefault: z.boolean().default(false),
  guideVisibility: z.enum(['hidden', 'verified', 'confirmed']).default('verified'),
  moduleOverrides: moduleOverridesSchema.optional(),
});

export const hostGatheringWriteSchema = z.object({
  issueNo: z.string().trim().max(30).optional(),
  title: z.string().trim().min(1, '请输入场次标题').max(80),
  eventDate: optionalDateSchema,
  eventTime: optionalTimeSchema,
  announcement: z.string().trim().max(500).default(''),
  inviteCode: z.string().trim().max(64).default(''),
  kitchenStatus: z.string().trim().min(1).max(32).optional(),
  status: z.enum(['draft', 'active', 'locked', 'archived']).optional(),
  isDefault: z.boolean().optional(),
  guideVisibility: z.enum(['hidden', 'verified', 'confirmed']).optional(),
});

export const gatheringStatusSchema = z.object({
  status: z.enum(['draft', 'active', 'locked', 'archived']).optional(),
  isDefault: z.boolean().optional(),
  kitchenStatus: z.string().trim().min(1).max(32).optional(),
});

export const checkedStateSchema = z.union([
  z.object({
    key: z.string().trim().min(1).max(120),
    checked: z.boolean(),
  }),
  z.object({
    checkedState: z.record(z.string(), z.boolean()),
  }),
]);

const optionalSortOrderSchema = z.preprocess(
  (v) => (v === '' ? null : v),
  z.union([z.null(), z.coerce.number().int().min(1, '显示顺序需从 1 开始').max(9999)]).optional()
);

export const categoryWriteSchema = z.object({
  name: z.string().trim().min(1, '请输入分类名称').max(30),
  sortOrder: optionalSortOrderSchema,
});

export const dishWriteSchema = z.object({
  categoryId: z.coerce.number().int().positive('请选择分类'),
  name: z.string().trim().min(1, '请输入菜品名称').max(50),
  description: z.string().trim().max(200).default(''),
  ingredientsHint: z.string().trim().max(200).default(''),
  thumbUrl: z.string().trim().max(300).default(''),
  imageUrl: z.string().trim().max(300).default(''),
  countMode: z.enum(['vote', 'portion']).default('vote'),
  tags: z.array(z.string().trim().min(1).max(20)).max(10).default([]),
  spicyLevel: z.string().trim().max(20).default('不辣'),
  baseGatheringCount: z.coerce.number().int().min(0).max(99999).default(0),
  isAvailable: z.boolean().default(true),
  sortOrder: optionalSortOrderSchema,
});

export const batchAvailabilitySchema = z.object({
  dishIds: z.array(z.coerce.number().int().positive()).min(1),
  isAvailable: z.boolean(),
});

export const activityWriteSchema = z.object({
  title: z.string().trim().min(1, '请输入活动名称').max(50),
  description: z.string().trim().max(200).default(''),
  isEnabled: z.boolean().default(true),
  sortOrder: optionalSortOrderSchema,
});

export const guideItemWriteSchema = z.object({
  title: z.string().trim().min(1, '请输入指引标题').max(50),
  content: z.string().trim().min(1, '请输入指引内容').max(500),
  copyable: z.boolean().default(false),
  isEnabled: z.boolean().default(true),
  sortOrder: optionalSortOrderSchema,
});

export const adminUserWriteSchema = z.object({
  realName: z.string().trim().min(2, '称呼至少 2 个字').max(20, '称呼最多 20 个字'),
  isHost: z.boolean().default(false),
  isBlocked: z.boolean().default(false),
  dietaryTags: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
  dietaryNote: z.string().trim().max(200).default(''),
});

export const adminUserBlockSchema = z.object({
  isBlocked: z.boolean({
    required_error: '请指定封禁状态',
    invalid_type_error: '封禁状态须为布尔值',
  }),
});

export const adminOrderWriteSchema = upsertOrderSchema.extend({
  gatheringId: z.coerce.number().int().positive(),
  userId: z.coerce.number().int().positive(),
  status: z.enum(['active', 'cancelled']).default('active'),
});

export const adminSettingsUpdateSchema = z.object({
  ui_copy: uiCopySchema.optional(),
  module_config: moduleConfigSchema.optional(),
  dictionaries: dictionariesSchema.optional(),
  location_guide: locationGuideSchema.optional(),
  webhook_config: webhookConfigSchema.optional(),
});

// 客人提交临时起意做客申请
export const dropInCreateSchema = z.object({
  desiredDate: z
    .string()
    .trim()
    .refine(isValidCalendarDate, { message: '请选择真实有效的期望日期（YYYY-MM-DD）' }),
  desiredTime: optionalTimeSchema,
  partySize: z.coerce.number().int().min(1, '人数至少为 1').max(10, '人数最多为 10').default(1),
  message: z.string().trim().max(300).default(''),
});

// 主人审批临时起意做客申请（同意建新局 / 同意邀入已有场次 / 婉拒）
export const dropInReviewSchema = z.object({
  action: z.enum(['accept_new', 'accept_existing', 'decline']),
  gatheringId: z.coerce.number().int().positive().optional(),
  title: z.string().trim().max(80).default(''),
  inviteCode: z.string().trim().max(64).default(''),
  hostReply: z.string().trim().max(300).default(''),
});
