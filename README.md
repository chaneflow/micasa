# 欢迎来到我家 · Mi Casa

面向家庭聚会、好友晚宴与私房待客场景的自托管原生微信小程序与全量可配置 Web 管理后台。完整需求与视觉设计规范见 [micasa-PRD.md](micasa-PRD.md)。

## 仓库结构

- `design/` 与 `scripts/gen-tokens.mjs`：全站 6 套胶片复古色系 × 日间相纸 / 夜宴深色双态视觉 Token 唯一数据源与自动生成/对比度/色相校验脚本。
- `server/`：Node.js 22 + Express + SQLite (`better-sqlite3`) + Zod + `sharp` 后端服务，静态托管 `/admin`、`/uploads` 与 `/fonts/instrument-serif.woff2`。
- `admin/`：Vue 3 + Vite + Naive UI 6 套胶片色系 × 日/夜宴双态管理后台，涵盖聚会工作台（手机单手买菜划勾、忌口碰撞与临时起意审批）、场次、菜品/分类、活动、来客、到家指南与全量动态配置/运维中枢。
- `miniprogram/`：原生微信小程序（3 项自定义悬浮毛玻璃 TabBar、7 页面、6 套胶片复古色系与日/夜宴主题、Canvas 5:4 微信邀请分享卡片、内置隐私保护弹窗）。

## 本地开发与联调

### 1. 配置环境变量

```bash
cp .env.example .env
```

本地无微信 AppSecret 联调时，可在 `.env` 中设置 `DEV_MOCK_WX=true`（注意：`NODE_ENV=production` 下会自动熔断禁止开启）。

### 2. 启动后端服务

```bash
cd server
npm install
npm run dev
```

运行全链路集成测试（使用内存 SQLite）：

```bash
cd server
npm test
```

### 3. 启动或构建 Web 管理后台

开发模式（访问 `http://127.0.0.1:5173/admin/`）：

```bash
cd admin
npm install
npm run dev
```

生产构建（构建至 `admin/dist/` 后，直接访问 `http://127.0.0.1:7002/admin/`）：

```bash
cd admin
npm run build
```

若修改了 `design/tokens.json` 色值配置，需在仓库根目录重新生成双端色板产物并执行一致性与对比度校验：

```bash
node scripts/gen-tokens.mjs
node scripts/gen-tokens.mjs --check
```

### 4. 微信开发者工具联调

1. 用微信开发者工具直接打开 `miniprogram/` 目录，并在项目设置中填入你的小程序 `AppID`（或在本地开启「不校验合法域名」）。
2. 检查 `miniprogram/utils/config.js` 中的 `API_BASE_URL`（本地联调为 `http://127.0.0.1:7002`，上线前改为飞牛 NAS HTTPS 域名）。

## 飞牛 NAS Docker 部署

1. 在宿主机目录准备 `.env` 文件，务必配置强随机 `JWT_SECRET`（>= 32 位）、自定义 `ADMIN_PASSWORD`、真实的 `WX_APPID` 与 `WX_APPSECRET`，并确保 `DEV_MOCK_WX=false`（可选按需配置 `TZ=Asia/Shanghai`、`WX_DROPIN_TMPL_ID` 或内网自建通知放行开关 `ALLOW_PRIVATE_WEBHOOK`）。
2. 构建并启动容器：

```bash
docker compose up -d --build
```

3. 在飞牛 NAS 反向代理（如 Lucky）中将外部 HTTPS 域名转发至宿主机 `17002` 端口（映射至容器 `7002` 端口）。
4. 在微信公众平台（`mp.weixin.qq.com`）将该 HTTPS 域名（含非 443 端口）同时加入 `request合法域名` 与 `downloadFile合法域名`。
5. 管理后台地址：`https://<你的域名>/admin/`；健康检查探针：`GET /api/health`。
