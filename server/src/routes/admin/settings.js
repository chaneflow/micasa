/**
 * 管理后台动态配置与系统运维路由
 * 包含：五类 settings 全量读写、一键恢复默认文案、Webhook 连通性测试与 SQLite 在线热备份导出。
 */
import { nowIso, getSetting, getAllSettings, setSetting, resetUiCopy } from '../../db/index.js';
import { adminSettingsUpdateSchema } from '../../schemas/requests.js';
import { webhookConfigSchema } from '../../schemas/settings.js';
import { HttpError, asyncHandler } from '../../middleware/errorHandler.js';
import { sendWebhookMessage } from '../../services/webhook.js';
import { streamBackupZip } from '../../services/backup.js';
import { getOpsStats, cleanupOrphanUploads } from '../../services/ops.js';

export function registerAdminSettingsRoutes(router, { db, config }) {
  // 读取全站五类动态配置
  router.get('/settings', (_req, res) => {
    res.json({ code: 0, data: getAllSettings(db) });
  });

  // 事务内批量更新动态配置（经 Zod 强校验）
  router.put('/settings', (req, res) => {
    const body = adminSettingsUpdateSchema.parse(req.body);
    db.transaction(() => {
      for (const [key, value] of Object.entries(body)) {
        if (value !== undefined) {
          setSetting(db, key, value);
        }
      }
    })();
    res.json({ code: 0, data: getAllSettings(db) });
  });

  // 一键恢复全站出厂默认文案
  router.post('/settings/reset-copy', (_req, res) => {
    const uiCopy = resetUiCopy(db);
    res.json({ code: 0, data: { ui_copy: uiCopy } });
  });

  // 发送 Webhook 测试推送（内置 5s 超时保护）
  router.post(
    '/settings/test-webhook',
    asyncHandler(async (req, res) => {
      const saved = getSetting(db, 'webhook_config');
      const rawTarget = req.body?.url ? { ...saved, ...req.body } : saved;
      const targetCfg = webhookConfigSchema.parse(rawTarget);
      if (!targetCfg.url) {
        throw new HttpError(400, 4007, '请先填写 Webhook 目标地址');
      }
      const result = await sendWebhookMessage(
        targetCfg,
        'Mi Casa · Webhook 连通性测试',
        '这是一条来自「欢迎来到我家」管理后台的测试消息，收到即说明通知通道正常。',
        { eventType: 'test', timestamp: nowIso() },
        { allowPrivate: Boolean(config?.allowPrivateWebhook) }
      );
      res.json({ code: 0, data: { sent: true, status: result.status } });
    })
  );

  // SQLite db.backup() 在线一致性热备 + uploads 打包下载
  router.get(
    '/backup/export',
    asyncHandler(async (_req, res) => {
      await streamBackupZip(db, config.uploadsDir, res);
    })
  );

  // 存储空间、记录数与孤儿图片运维概览
  router.get('/ops/stats', (req, res) => {
    const minAgeMs = req.query.immediate === 'true' ? 0 : 60_000;
    res.json({
      code: 0,
      data: getOpsStats(db, config, { orphanMinAgeMs: minAgeMs }),
    });
  });

  // 一键清理未被任何菜品或聚会场次引用的孤儿图片
  router.post('/ops/cleanup-uploads', (req, res) => {
    const minAgeMs = req.query.immediate === 'true' ? 0 : 60_000;
    const result = cleanupOrphanUploads(db, config.uploadsDir, { minAgeMs });
    res.json({
      code: 0,
      data: result,
    });
  });
}
