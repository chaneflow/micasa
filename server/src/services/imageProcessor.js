/**
 * 图片上传处理与孤儿文件清理服务
 * 所有图片均前置 .rotate() 摆正 EXIF 方向，按需产出菜品双尺寸 WebP 或 4:3 封面 WebP。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { HttpError } from '../middleware/errorHandler.js';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

/** 将 sharp 解码异常统一包装为 400 客户端参数错误 */
function wrapSharpError(err) {
  if (err instanceof HttpError) return err;
  return new HttpError(400, 4003, '图片文件已损坏或格式不受支持，请更换图片重试');
}

/** 处理菜品图：产出 1:1 320px 缩略图与 4:3 1080px 高清大图，支持全局降饱和色调 */
export async function processDishImage(buffer, uploadsDir, options = {}) {
  const dishesDir = path.join(uploadsDir, 'dishes');
  ensureDir(dishesDir);

  const id = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const thumbName = `${id}-thumb.webp`;
  const largeName = `${id}-large.webp`;
  const thumbPath = path.join(dishesDir, thumbName);
  const largePath = path.join(dishesDir, largeName);

  const applyTone = (pipeline) =>
    options.desaturate ? pipeline.modulate({ saturation: 0.85 }) : pipeline;

  try {
    await applyTone(sharp(buffer).rotate())
      .resize(320, 320, { fit: 'cover', position: 'centre' })
      .webp({ quality: 80 })
      .toFile(thumbPath);

    await applyTone(sharp(buffer).rotate())
      .resize(1080, 810, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(largePath);
  } catch (err) {
    safeDeleteUpload(uploadsDir, `/uploads/dishes/${thumbName}`);
    safeDeleteUpload(uploadsDir, `/uploads/dishes/${largeName}`);
    throw wrapSharpError(err);
  }

  return {
    thumbUrl: `/uploads/dishes/${thumbName}`,
    imageUrl: `/uploads/dishes/${largeName}`,
  };
}

/** 处理首页场次主卡封面图：产出 4:3 1200x900 WebP */
export async function processCoverImage(buffer, uploadsDir) {
  const coversDir = path.join(uploadsDir, 'covers');
  ensureDir(coversDir);

  const id = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const fileName = `${id}.webp`;
  const filePath = path.join(coversDir, fileName);

  try {
    await sharp(buffer)
      .rotate()
      .resize(1200, 900, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toFile(filePath);
  } catch (err) {
    safeDeleteUpload(uploadsDir, `/uploads/covers/${fileName}`);
    throw wrapSharpError(err);
  }

  return {
    coverUrl: `/uploads/covers/${fileName}`,
  };
}

/** 安全清理 uploads 目录下的孤儿旧图，内置路径穿越防护 */
export function safeDeleteUpload(uploadsDir, urlPath) {
  if (!urlPath || typeof urlPath !== 'string' || !urlPath.startsWith('/uploads/')) {
    return;
  }
  const relative = urlPath.replace(/^\/uploads\//, '');
  const resolvedRoot = path.resolve(uploadsDir);
  const target = path.resolve(resolvedRoot, relative);
  if (!target.startsWith(resolvedRoot + path.sep)) {
    return;
  }
  try {
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  } catch {
    // 忽略孤儿清理异常
  }
}
