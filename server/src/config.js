/**
 * 服务端环境变量加载与安全断言模块
 * 负责读取仓库根目录 .env 配置，并在 production 环境下强制熔断禁用 DEV_MOCK_WX 及弱密钥。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(repoRoot, '.env') });

/** 环境变量 Zod 校验规则 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(7002),
  DATA_DIR: z.string().trim().min(1).default(path.join(repoRoot, 'data')),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(1),
  JWT_SECRET: z.string().trim().min(8).default('dev-micasa-jwt-secret-change-in-production'),
  ADMIN_PASSWORD: z.string().trim().min(4).default('micasa-admin-1234'),
  WX_APPID: z.string().trim().default(''),
  WX_APPSECRET: z.string().trim().default(''),
  WX_DROPIN_TMPL_ID: z.string().trim().default(''),
  ALLOW_PRIVATE_WEBHOOK: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  DEV_MOCK_WX: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});

/**
 * 解析并校验运行时配置，支持测试场景通过 overrides 覆盖环境变量
 */
export function loadConfig(overrides = {}) {
  const merged = {
    NODE_ENV: process.env.NODE_ENV,
    PORT: process.env.PORT,
    DATA_DIR: process.env.DATA_DIR,
    TRUST_PROXY: process.env.TRUST_PROXY,
    JWT_SECRET: process.env.JWT_SECRET,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    WX_APPID: process.env.WX_APPID,
    WX_APPSECRET: process.env.WX_APPSECRET,
    WX_DROPIN_TMPL_ID: process.env.WX_DROPIN_TMPL_ID,
    ALLOW_PRIVATE_WEBHOOK: process.env.ALLOW_PRIVATE_WEBHOOK,
    DEV_MOCK_WX: process.env.DEV_MOCK_WX,
    ...overrides,
  };

  const parsed = envSchema.parse(merged);

  // 生产环境强制安全熔断，防止本地联调配置泄漏到公网
  if (parsed.NODE_ENV === 'production') {
    if (parsed.DEV_MOCK_WX) {
      throw new Error('Fatal: DEV_MOCK_WX must be false when NODE_ENV=production');
    }
    if (parsed.JWT_SECRET.length < 32 || parsed.JWT_SECRET.includes('replace-with')) {
      throw new Error('Fatal: JWT_SECRET must be a strong secret (>= 32 chars) in production');
    }
    if (parsed.ADMIN_PASSWORD.includes('replace-with') || parsed.ADMIN_PASSWORD === 'micasa-admin-1234') {
      throw new Error('Fatal: ADMIN_PASSWORD must be customized in production');
    }
    if (!parsed.WX_APPID || !parsed.WX_APPSECRET) {
      throw new Error('Fatal: WX_APPID and WX_APPSECRET are required in production');
    }
  }

  const dataDir = path.isAbsolute(parsed.DATA_DIR)
    ? parsed.DATA_DIR
    : path.resolve(repoRoot, parsed.DATA_DIR);

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    dataDir,
    backupsDir: path.join(dataDir, 'backups'),
    dbPath: path.join(dataDir, 'micasa.db'),
    uploadsDir: path.join(dataDir, 'uploads'),
    fontsDir: path.resolve(__dirname, '../assets/fonts'),
    adminDistDir: path.resolve(repoRoot, 'admin/dist'),
    trustProxy: parsed.TRUST_PROXY,
    jwtSecret: parsed.JWT_SECRET,
    adminPassword: parsed.ADMIN_PASSWORD,
    wxAppId: parsed.WX_APPID,
    wxAppSecret: parsed.WX_APPSECRET,
    wxDropInTmplId: parsed.WX_DROPIN_TMPL_ID,
    allowPrivateWebhook: parsed.ALLOW_PRIVATE_WEBHOOK,
    devMockWx: parsed.DEV_MOCK_WX,
  };
}
