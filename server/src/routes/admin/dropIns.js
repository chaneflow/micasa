/**
 * 管理后台临时起意做客申请路由
 * 支持主人查看所有来访申请、审批（同意建新局 / 邀入已有场次 / 婉拒）及清理记录。
 */
import { dropInReviewSchema } from '../../schemas/requests.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { listAllDropIns, reviewDropInTx } from '../../services/dropIns.js';
import { sendDropInSubscribeMessage } from '../../services/wxAuth.js';
import { parsePositiveId } from './helpers.js';

export function registerAdminDropInRoutes(router, { db, config }) {
  // 待审批临时起意申请计数（供后台侧边栏红点角标轻量拉取）
  router.get('/drop-ins/pending-count', (_req, res) => {
    const row = db
      .prepare("SELECT COUNT(*) AS cnt FROM drop_in_requests WHERE status = 'pending'")
      .get();
    res.json({ code: 0, data: { count: Number(row?.cnt || 0) } });
  });

  // 临时起意申请列表（待审置顶，按时间倒序）
  router.get('/drop-ins', (_req, res) => {
    res.json({ code: 0, data: listAllDropIns(db) });
  });

  // 审批临时起意申请
  router.post('/drop-ins/:id/review', (req, res) => {
    const id = parsePositiveId(req.params.id, '申请编号');
    const payload = dropInReviewSchema.parse(req.body);
    const result = reviewDropInTx(db, { id, payload });
    if (config?.wxDropInTmplId && result?.request) {
      const userRow = db
        .prepare('SELECT openid FROM users WHERE id = ?')
        .get(result.request.userId);
      sendDropInSubscribeMessage(config, {
        openid: userRow?.openid,
        status: result.request.status,
        gatheringTitle: result.request.gatheringTitle,
        desiredDate: result.request.desiredDate,
        desiredTime: result.request.desiredTime,
        hostReply: result.request.hostReply,
      }).catch((err) => console.warn('[wx subscribe] admin review notify failed:', err.message));
    }
    res.json({ code: 0, data: result });
  });

  // 删除单条申请记录
  router.delete('/drop-ins/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '申请编号');
    const info = db.prepare('DELETE FROM drop_in_requests WHERE id = ?').run(id);
    if (info.changes === 0) {
      throw new HttpError(404, 4040, '临时做客申请不存在');
    }
    res.json({ code: 0, data: { deleted: true, id } });
  });
}
