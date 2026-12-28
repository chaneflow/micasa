# 欢迎来到我家 · Mi Casa

面向家庭聚会、好友晚宴与私房待客场景的自托管原生微信小程序与全量可配置 Web 管理后台。

## 仓库结构

- `design/` 与 `scripts/gen-tokens.mjs`：全站 6 套胶片复古色系 × 日间相纸 / 夜宴深色双态视觉 Token 唯一数据源与自动生成/对比度/色相校验脚本。
- `server/`：Node.js 22 + Express + SQLite (`better-sqlite3`) + Zod + `sharp` 后端服务，静态托管 `/admin`、`/uploads` 与 `/fonts/instrument-serif.woff2`。
- `admin/`：Vue 3 + Vite + Naive UI 6 套胶片色系 × 日/夜宴双态管理后台，涵盖聚会工作台（手机单手买菜划勾、忌口碰撞与临时起意审批）、场次、菜品/分类、活动、来客、到家指南与全量动态配置/运维中枢。
- `miniprogram/`：原生微信小程序（3 项自定义悬浮毛玻璃 TabBar、7 页面、6 套胶片复古色系与日/夜宴主题、Canvas 5:4 微信邀请分享卡片、内置隐私保护弹窗）。

## 飞牛 NAS（fnOS）Docker 部署与更新

项目已提供支持 `linux/amd64`（x86_64）与 `linux/arm64` 双架构的预构建镜像，飞牛 NAS 可直接拉取运行，无需在 NAS 本地编译源码：

- **Docker Hub（默认）**：`chaneee/micasa:latest`
- **GitHub Container Registry（备用源）**：`ghcr.io/chaneflow/micasa:latest`

### 1. 准备目录与环境变量

在飞牛 NAS 宿主机新建项目目录（例如 `/vol1/1000/docker/micasa`），放入仓库根目录的 `docker-compose.yml` 与 `.env`（由 `.env.example` 复制并修改）：

- `JWT_SECRET`：32 位以上强随机字符串
- `ADMIN_PASSWORD`：自定义管理后台与主人绑定密码
- `WX_APPID` / `WX_APPSECRET`：真实微信小程序凭证
- `DEV_MOCK_WX=false`（生产环境强制禁用）
- 可选：`TZ=Asia/Shanghai`、`WX_DROPIN_TMPL_ID`（临时起意审批一次性订阅消息模板 ID）、`ALLOW_PRIVATE_WEBHOOK`（内网自建通知容器放行开关）

### 2. 首次启动

- **方式 A（飞牛 Docker Compose 图形界面）**：打开飞牛「Docker -> Compose -> 新增项目」，选择包含 `docker-compose.yml` 与 `.env` 的目录，点击创建并启动。
- **方式 B（SSH 命令行）**：

```bash
docker compose pull
docker compose up -d
```

- **方式 C（单条 `docker pull` + `docker run`）**：

```bash
docker pull chaneee/micasa:latest
docker run -d \
  --name micasa \
  --restart unless-stopped \
  -p 17002:7002 \
  --env-file ./.env \
  -e NODE_ENV=production \
  -e TZ=Asia/Shanghai \
  -e PORT=7002 \
  -e DATA_DIR=/app/data \
  -e TRUST_PROXY=1 \
  -v "$(pwd)/data:/app/data" \
  chaneee/micasa:latest
```

### 3. 日常拉取与更新镜像（不丢失数据）

所有 SQLite 数据库与上传图片均持久化在宿主机 `./data` 目录，配置文件在 `.env`，更新镜像不会影响已有数据。

- **SSH 命令行一键更新**：

```bash
docker compose pull && docker compose up -d
# 可选：清理旧版本悬空镜像
docker image prune -f
```

- **飞牛 Docker 图形界面更新**：
  1. 若通过 Compose 创建：进入「Docker -> Compose -> micasa」，先在「镜像」中点击重新拉取 `chaneee/micasa:latest`（或直接在项目操作菜单执行更新/重新构建），重建容器即可。
  2. 若通过独立容器创建：进入「Docker -> 镜像」，重新拉取 `chaneee/micasa:latest`，随后在容器页选择重建/更新并保持 `./data:/app/data` 挂载与环境变量不变。

### 4. 反向代理与微信域名配置

1. 在飞牛 NAS 反向代理（如 Lucky）中将外部 HTTPS 域名转发至宿主机 `17002` 端口（映射至容器 `7002` 端口）。
2. 在微信公众平台（`mp.weixin.qq.com`）将该 HTTPS 域名（含非 443 端口）同时加入 `request合法域名` 与 `downloadFile合法域名`。
3. 管理后台地址：`https://<你的域名>/admin/`；健康检查探针：`GET /api/health`。

### 5. 本地源码自构建（可选）

如需从本地源码自行构建镜像，请使用 `docker-compose.build.yml`：

```bash
docker compose -f docker-compose.build.yml up -d --build
```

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

1. 用微信开发者工具直接打开 `miniprogram/` 目录。仓库中 `miniprogram/project.config.json` 默认使用 `touristappid` 占位，请在微信开发者工具项目设置中填入你自己的小程序 `AppID`（注意切勿将真实 AppID 提交至公开仓库，可执行 `git update-index --skip-worktree miniprogram/project.config.json` 防止误提交）。
2. 检查 `miniprogram/utils/config.js` 中的 `API_BASE_URL`（本地联调为 `http://127.0.0.1:7002`，上线前改为飞牛 NAS HTTPS 域名）。
