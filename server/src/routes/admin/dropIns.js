/**
 * 管理后台临时起意做客申请路由
 * 支持主人查看所有来访申请、审批（同意建新局 / 邀入已有场次 / 婉拒）及清理记录。
 */
import { dropInReviewSchema } from '../../schemas/requests.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { listAllDropIns, reviewDropInTx } from '../../services/dropIns.js';
import { parsePositiveId } from './helpers.js';

export function registerAdminDropInRoutes(router, { db }) {
  // 临时起意申请列表（待审置顶，按时间倒序）
  router.get('/drop-ins', (_req, res) => {
    res.json({ code: 0, data: listAllDropIns(db) });
  });

  // 审批临时起意申请
  router.post('/drop-ins/:id/review', (req, res) => {
    const id = parsePositiveId(req.params.id, '申请编号');
    const payload = dropInReviewSchema.parse(req.body);
    const result = reviewDropInTx(db, { id, payload });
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
