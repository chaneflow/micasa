/**
 * 管理后台路由公共辅助函数
 */
import { HttpError } from '../../middleware/errorHandler.js';

/** 校验并解析路由中的正整数 ID 参数 */
export function parsePositiveId(raw, label = '编号') {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new HttpError(400, 4001, `无效的${label}`);
  }
  return n;
}
