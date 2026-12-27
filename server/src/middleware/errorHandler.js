/**
 * 统一业务异常类与全局错误处理中间件
 * 统一响应格式 { code, message }，屏蔽底层 SQLite 原始异常文本。
 */
import { ZodError } from 'zod';

/** 携带 HTTP 状态码与业务错误码的受控异常 */
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** 校验并解析路由中的正整数 ID 参数 */
export function parsePositiveId(raw, label = '编号') {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new HttpError(400, 4001, `无效的${label}`);
  }
  return n;
}

/** Express 4 异步路由异常捕获包装器 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/** 全局错误处理中间件：统一翻译 Zod、Multer 与 SQLite 约束异常 */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    const first = err.errors[0];
    const field = first?.path?.length ? `${first.path.join('.')}: ` : '';
    return res.status(400).json({
      code: 4000,
      message: `${field}${first?.message || '参数校验失败'}`,
    });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({
      code: err.code,
      message: err.message,
    });
  }

  if (err?.name === 'MulterError') {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? '上传图片体积超过限制（最大 15MB）'
        : '文件上传失败，请检查格式';
    return res.status(400).json({ code: 4003, message: msg });
  }

  if (typeof err?.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ code: 4090, message: '数据已存在，请勿重复添加' });
    }
    if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      return res.status(409).json({ code: 4091, message: '存在关联数据，无法执行该操作' });
    }
    return res.status(400).json({ code: 4004, message: '数据约束校验未通过' });
  }

  if (err?.status && err?.code) {
    return res.status(err.status).json({ code: err.code, message: err.message });
  }

  console.error('[server error]', err);
  return res.status(500).json({
    code: 5000,
    message: '服务暂时开小差，请稍后重试',
  });
}
