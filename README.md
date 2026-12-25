# 欢迎来到我家 · Mi Casa

面向家庭聚会、好友晚宴与私房待客场景的自托管原生微信小程序与全量可配置 Web 管理后台。完整需求与视觉设计规范见 [micasa-PRD.md](micasa-PRD.md)。

## 仓库结构

- `server/`：Node.js 22 + Express + SQLite (`better-sqlite3`) + Zod + `sharp` 后端服务，静态托管 `/admin`、`/uploads` 与 `/fonts/instrument-serif.woff2`。
- `admin/`：Vue 3 + Vite + Naive UI 日/夜宴双主题管理后台，涵盖聚会工作台（手机单手买菜划勾与忌口碰撞）、场次、菜品/分类、活动、来客、到家指南与全量动态配置中枢。
- `miniprogram/`：原生微信小程序（3 项自定义 TabBar、6 页面、日间燕麦米与夜宴深色双主题、Canvas 5:4 微信邀请分享卡片、隐私保护弹窗）。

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

### 4. 微信开发者工具联调

1. 用微信开发者工具直接打开 `miniprogram/` 目录，并在项目设置中填入你的小程序 `AppID`（或在本地开启「不校验合法域名」）。
2. 检查 `miniprogram/utils/config.js` 中的 `API_BASE_URL`（本地联调为 `http://127.0.0.1:7002`，上线前改为飞牛 NAS HTTPS 域名）。

## 飞牛 NAS Docker 部署

1. 在宿主机目录准备 `.env` 文件，务必配置强随机 `JWT_SECRET`（>= 32 位）、自定义 `ADMIN_PASSWORD`、真实的 `WX_APPID` 与 `WX_APPSECRET`，并确保 `DEV_MOCK_WX=false`。
2. 构建并启动容器：

```bash
docker compose up -d --build
```

3. 在飞牛 NAS 反向代理（如 Lucky）中将外部 HTTPS 域名转发至宿主机 `17002` 端口（映射至容器 `7002` 端口）。
4. 在微信公众平台（`mp.weixin.qq.com`）将该 HTTPS 域名（含非 443 端口）同时加入 `request合法域名` 与 `downloadFile合法域名`。
5. 管理后台地址：`https://<你的域名>/admin/`；健康检查探针：`GET /api/health`。
