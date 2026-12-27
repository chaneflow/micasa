/**
 * 核心业务边界条件、安全防护与跨端默认配置一致性集成测试套件
 * 补齐生产配置熔断、16 位小程序码 scene 验签、未保存上传保护、Webhook SSRF、
 * 锁单与停供细粒度矩阵、状态机双向联动、分类删前迁移及双端默认配置契约断言。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import sharp from 'sharp';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/index.js';
import { createApp } from '../src/app.js';
import {
  DEFAULT_UI_COPY,
  DEFAULT_MODULE_CONFIG,
  DEFAULT_DICTIONARIES,
} from '../src/schemas/settings.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const requireCjs = createRequire(import.meta.url);

function setupTestApp(configOverrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'micasa-boundary-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    JWT_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
    ADMIN_PASSWORD: 'secret-admin-pass',
    DEV_MOCK_WX: 'true',
    ...configOverrides,
  });
  const db = createDatabase(':memory:');
  const app = createApp({ config, db });
  return {
    app,
    db,
    config,
    cleanup() {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function loginAdmin(app, password = 'secret-admin-pass') {
  const res = await request(app).post('/api/admin/login').send({ password }).expect(200);
  return res.body.data.token;
}

async function registerGuest(app, openid, realName, extra = {}) {
  const loginRes = await request(app)
    .post('/api/mini/auth/wx-login')
    .send({ code: `code_${openid}`, mockOpenid: openid })
    .expect(200);
  const regRes = await request(app)
    .put('/api/mini/profile')
    .set('Authorization', `Bearer ${loginRes.body.data.token}`)
    .send({ realName, ...extra })
    .expect(200);
  return { token: regRes.body.data.token, user: regRes.body.data };
}

test('production config enforces strong JWT_SECRET, custom ADMIN_PASSWORD, and WX credentials', () => {
  const validProd = {
    NODE_ENV: 'production',
    DEV_MOCK_WX: 'false',
    JWT_SECRET: '0123456789abcdef0123456789abcdef',
    ADMIN_PASSWORD: 'custom-strong-host-pass',
    WX_APPID: 'wx1234567890',
    WX_APPSECRET: 'secret123456',
  };

  assert.throws(
    () => loadConfig({ ...validProd, JWT_SECRET: 'short-secret-16c' }),
    /JWT_SECRET/
  );
  assert.throws(
    () => loadConfig({ ...validProd, JWT_SECRET: 'replace-with-32-char-random-secret-key' }),
    /JWT_SECRET/
  );
  assert.throws(
    () => loadConfig({ ...validProd, ADMIN_PASSWORD: 'micasa-admin-1234' }),
    /ADMIN_PASSWORD/
  );
  assert.throws(
    () => loadConfig({ ...validProd, ADMIN_PASSWORD: 'replace-with-strong-admin-password' }),
    /ADMIN_PASSWORD/
  );
  assert.throws(() => loadConfig({ ...validProd, WX_APPID: '' }), /WX_APPID/);
  assert.throws(() => loadConfig({ ...validProd, WX_APPSECRET: '' }), /WX_APPSECRET/);
});

test('16-char wxacode scene truncated inviteToken unlocks home and passes invite-only registration gate', async () => {
  const ctx = setupTestApp();
  try {
    const adminToken = await loginAdmin(ctx.app);
    const gRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '扫码测试家宴',
        eventDate: '2027-02-14',
        eventTime: '18:30',
        inviteCode: 'scan2027',
        status: 'active',
        isDefault: true,
      })
      .expect(201);
    const gathering = gRes.body.data;
    const scenePrefix = gathering.inviteToken.slice(0, 16);
    const tamperedPrefix = `${scenePrefix.slice(0, 15)}${scenePrefix.endsWith('a') ? 'b' : 'a'}`;

    const guest1 = await registerGuest(ctx.app, 'openid_scene_1', '林舟');

    // 篡改的 16 位前缀无法解锁
    const badHome = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}&inviteToken=${tamperedPrefix}`)
      .set('Authorization', `Bearer ${guest1.token}`)
      .expect(200);
    assert.equal(badHome.body.data.requiresInviteCode, true);

    // 合法的 16 位小程序码 scene 前缀成功解锁并持久化 gathering_access
    const okHome = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}&inviteToken=${scenePrefix}`)
      .set('Authorization', `Bearer ${guest1.token}`)
      .expect(200);
    assert.equal(okHome.body.data.requiresInviteCode, false);
    assert.equal(okHome.body.data.gathering.title, '扫码测试家宴');

    // 开启强邀请制新客门禁后，16 位 scene 前缀同样可通过新客登记
    const curSettings = (
      await request(ctx.app).get('/api/admin/settings').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data;
    await request(ctx.app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        module_config: {
          ...curSettings.module_config,
          controls: { ...curSettings.module_config.controls, requireInviteForNewUser: true },
        },
      })
      .expect(200);

    const pendingLogin = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'scene_new', mockOpenid: 'openid_scene_new' })
      .expect(200);

    await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${pendingLogin.body.data.token}`)
      .send({
        realName: '扫码新客',
        gatheringId: gathering.id,
        inviteToken: tamperedPrefix,
      })
      .expect(403);

    const okReg = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${pendingLogin.body.data.token}`)
      .send({
        realName: '扫码新客',
        gatheringId: gathering.id,
        inviteToken: scenePrefix,
      })
      .expect(200);
    assert.ok(okReg.body.data.token);
  } finally {
    ctx.cleanup();
  }
});

test('upload preserves DB-referenced images on unsaved drawer cancel and across duplicated gatherings', async () => {
  const ctx = setupTestApp();
  try {
    const adminToken = await loginAdmin(ctx.app);
    const pngBuf = await sharp({
      create: { width: 600, height: 450, channels: 3, background: { r: 70, g: 122, b: 110 } },
    })
      .png()
      .toBuffer();

    const up1 = (
      await request(ctx.app)
        .post('/api/admin/upload?type=cover')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', pngBuf, 'c1.png')
        .expect(200)
    ).body.data;
    const file1Path = path.join(ctx.config.uploadsDir, up1.coverUrl.replace(/^\/uploads\//, ''));
    assert.equal(fs.existsSync(file1Path), true);

    // 绑定至场次 G1
    const g1 = (
      await request(ctx.app)
        .post('/api/admin/gatherings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: '封面保护测试局', coverUrl: up1.coverUrl, status: 'active' })
        .expect(201)
    ).body.data;

    // 抽屉内上传新图 up2 并传入 oldCoverUrl=up1，但随后取消未保存：up1 仍被 G1 引用，绝不可被提前删除
    const up2 = (
      await request(ctx.app)
        .post('/api/admin/upload?type=cover')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('oldCoverUrl', up1.coverUrl)
        .attach('file', pngBuf, 'c2.png')
        .expect(200)
    ).body.data;
    const file2Path = path.join(ctx.config.uploadsDir, up2.coverUrl.replace(/^\/uploads\//, ''));
    assert.equal(fs.existsSync(file1Path), true);
    assert.equal(fs.existsSync(file2Path), true);

    // 同一抽屉内再次上传 up3 并传入未入库的临时文件 oldCoverUrl=up2：up2 未被 DB 引用，应立即回收
    const up3 = (
      await request(ctx.app)
        .post('/api/admin/upload?type=cover')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('oldCoverUrl', up2.coverUrl)
        .attach('file', pngBuf, 'c3.png')
        .expect(200)
    ).body.data;
    const file3Path = path.join(ctx.config.uploadsDir, up3.coverUrl.replace(/^\/uploads\//, ''));
    assert.equal(fs.existsSync(file2Path), false);
    assert.equal(fs.existsSync(file1Path), true);
    assert.equal(fs.existsSync(file3Path), true);

    // 复制 G1 生成 G2（共享 up1.coverUrl）；将 G1 封面替换为 up3 后，因 G2 仍引用 up1，file1 仍保留
    const g2 = (
      await request(ctx.app)
        .post(`/api/admin/gatherings/${g1.id}/duplicate`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(201)
    ).body.data;
    assert.equal(g2.coverUrl, up1.coverUrl);

    await request(ctx.app)
      .put(`/api/admin/gatherings/${g1.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: g1.title, coverUrl: up3.coverUrl, status: 'active' })
      .expect(200);
    assert.equal(fs.existsSync(file1Path), true);

    // 删除最后引用 up1 的 G2 后，file1 被自动回收
    await request(ctx.app)
      .delete(`/api/admin/gatherings/${g2.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(fs.existsSync(file1Path), false);
  } finally {
    ctx.cleanup();
  }
});

test('webhook blocks loopback/private SSRF by default and honors ALLOW_PRIVATE_WEBHOOK without following redirects', async () => {
  const ctxBlocked = setupTestApp();
  const ctxAllowed = setupTestApp({ ALLOW_PRIVATE_WEBHOOK: 'true' });
  let receivedCount = 0;
  let shouldRedirect = false;

  const mockServer = http.createServer((req, res) => {
    receivedCount += 1;
    if (shouldRedirect) {
      res.writeHead(302, { Location: 'http://127.0.0.1:9/internal' });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const { port } = mockServer.address();

  try {
    const blockedAdmin = await loginAdmin(ctxBlocked.app);
    for (const unsafeUrl of [
      `http://127.0.0.1:${port}/hook`,
      `http://localhost:${port}/hook`,
      'http://192.168.1.10:8080/hook',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]:8080/hook',
    ]) {
      const res = await request(ctxBlocked.app)
        .post('/api/admin/settings/test-webhook')
        .set('Authorization', `Bearer ${blockedAdmin}`)
        .send({ channel: 'custom', url: unsafeUrl })
        .expect(400);
      assert.equal(res.body.code, 4007);
    }
    assert.equal(receivedCount, 0);

    // 显式开启 ALLOW_PRIVATE_WEBHOOK=true 后允许内网推送，但依然禁止跟随 302 重定向
    const allowedAdmin = await loginAdmin(ctxAllowed.app);
    await request(ctxAllowed.app)
      .post('/api/admin/settings/test-webhook')
      .set('Authorization', `Bearer ${allowedAdmin}`)
      .send({ channel: 'custom', url: `http://127.0.0.1:${port}/hook` })
      .expect(200);
    assert.equal(receivedCount, 1);

    shouldRedirect = true;
    await request(ctxAllowed.app)
      .post('/api/admin/settings/test-webhook')
      .set('Authorization', `Bearer ${allowedAdmin}`)
      .send({ channel: 'custom', url: `http://127.0.0.1:${port}/hook` })
      .expect(500);
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
    ctxBlocked.cleanup();
    ctxAllowed.cleanup();
  }
});

test('menu lock & unavailable matrix: pre-ordered guest can decline after lock, maybe excluded from counts, admin bypasses lock', async () => {
  const ctx = setupTestApp();
  try {
    const adminToken = await loginAdmin(ctx.app);
    const g = (
      await request(ctx.app)
        .post('/api/admin/gatherings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: '锁单边界测试局', eventDate: '2027-03-01', eventTime: '18:30', status: 'active', isDefault: true })
        .expect(201)
    ).body.data;

    const guestGoing = await registerGuest(ctx.app, 'openid_lock_1', '苏晴');
    const guestMaybe = await registerGuest(ctx.app, 'openid_lock_2', '周牧');
    const guestLate = await registerGuest(ctx.app, 'openid_lock_3', '迟到客');

    const menu = (
      await request(ctx.app)
        .get(`/api/mini/gatherings/${g.id}/menu`)
        .set('Authorization', `Bearer ${guestGoing.token}`)
        .expect(200)
    ).body.data;
    const voteDishes = menu.categories.flatMap((c) => c.dishes).filter((d) => d.countMode === 'vote');
    const dishA = voteDishes[0];
    const dishB = voteDishes[1];
    const initialTotalA = dishA.totalGatheringCount;
    const initialTotalB = dishB.totalGatheringCount;

    // 1. maybe 待定回执携带菜品 dishB 时，不计入永久场次与本场热度
    await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${guestMaybe.token}`)
      .send({ rsvpStatus: 'maybe', partySize: 1, items: [{ dishId: dishB.id, quantity: 1 }] })
      .expect(200);

    const menuAfterMaybe = (
      await request(ctx.app)
        .get(`/api/mini/gatherings/${g.id}/menu`)
        .set('Authorization', `Bearer ${guestGoing.token}`)
        .expect(200)
    ).body.data;
    const dishBAfterMaybe = menuAfterMaybe.categories.flatMap((c) => c.dishes).find((d) => d.id === dishB.id);
    assert.equal(dishBAfterMaybe.totalGatheringCount, initialTotalB);
    assert.equal(dishBAfterMaybe.currentCount, 0);

    // 2. guestGoing 点选 dishA，随后后台将 dishA 设为停供
    await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${guestGoing.token}`)
      .send({ rsvpStatus: 'going', partySize: 1, items: [{ dishId: dishA.id, quantity: 1 }] })
      .expect(200);

    await request(ctx.app)
      .patch('/api/admin/dishes/batch-availability')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dishIds: [dishA.id], isAvailable: false })
      .expect(200);

    // 未点过停供菜 dishA 的新客尝试点选 -> 4094
    const errUnavail = await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${guestLate.token}`)
      .send({ rsvpStatus: 'going', partySize: 1, items: [{ dishId: dishA.id, quantity: 1 }] })
      .expect(409);
    assert.equal(errUnavail.body.code, 4094);

    // 已点过停供 vote 菜的 guestGoing 保留原菜 (1 -> 1) 修改备注 -> 200
    await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${guestGoing.token}`)
      .send({ rsvpStatus: 'going', partySize: 2, remark: '带家属', items: [{ dishId: dishA.id, quantity: 1 }] })
      .expect(200);

    // 3. 锁定菜单后：已点菜的 guestGoing 临时有事可切换为 declined 留下祝福（方案 A）
    await request(ctx.app)
      .post(`/api/admin/gatherings/${g.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'locked' })
      .expect(200);

    const declinedRes = await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${guestGoing.token}`)
      .send({ rsvpStatus: 'declined', remark: '临时出差来不了，祝大家吃好', items: [] })
      .expect(200);
    assert.equal(declinedRes.body.data.rsvpStatus, 'declined');
    assert.equal(declinedRes.body.data.items.length, 0);

    // 切换为 declined 后，dishA 永久场次数同步回退
    const dishesAfterDecline = (
      await request(ctx.app).get('/api/admin/dishes').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data;
    assert.equal(dishesAfterDecline.find((d) => d.id === dishA.id).totalGatheringCount, initialTotalA);

    // 锁单期间 guestGoing 不能借 declined 再改回 going 偷加新菜 -> 4093
    const sneakAdd = await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${guestGoing.token}`)
      .send({ rsvpStatus: 'going', partySize: 1, items: [{ dishId: dishB.id, quantity: 1 }] })
      .expect(409);
    assert.equal(sneakAdd.body.code, 4093);

    // 锁单期间新客 guestLate 可提交空菜品行程登记（going, items: []）
    await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${guestLate.token}`)
      .send({ rsvpStatus: 'going', partySize: 1, eta: '晚到半小时', items: [] })
      .expect(200);

    // 管理员后台代客改单不受锁单与菜品停供限制
    const adminOrder = await request(ctx.app)
      .post('/api/admin/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        gatheringId: g.id,
        userId: guestLate.user.id,
        rsvpStatus: 'going',
        partySize: 2,
        items: [{ dishId: dishA.id, quantity: 1 }],
      })
      .expect(201);
    assert.equal(adminOrder.body.data.items.length, 1);
  } finally {
    ctx.cleanup();
  }
});

test('gathering status <-> kitchenStatus lifecycle stays consistent across admin PUT and mini host PUT', async () => {
  const ctx = setupTestApp();
  try {
    const adminToken = await loginAdmin(ctx.app);
    const hostUser = await registerGuest(ctx.app, 'openid_host_lc', '主人阿泽');
    await request(ctx.app)
      .post('/api/mini/host/bind')
      .set('Authorization', `Bearer ${hostUser.token}`)
      .send({ adminPassword: 'secret-admin-pass' })
      .expect(200);

    const guest = await registerGuest(ctx.app, 'openid_guest_lc', '好友小北');

    // 小程序主人建局（带口令）
    const g = (
      await request(ctx.app)
        .post('/api/mini/host/gatherings')
        .set('Authorization', `Bearer ${hostUser.token}`)
        .send({ title: '主人端状态联动局', eventDate: '2027-04-10', eventTime: '18:30', inviteCode: 'host111' })
        .expect(201)
    ).body.data;

    // 客人通过口令解锁
    await request(ctx.app)
      .post(`/api/mini/gatherings/${g.id}/verify-code`)
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ inviteCode: 'host111' })
      .expect(200);

    // 小程序主人端修改口令 -> 清空 gathering_access，客人旧授权失效
    const hostUpdated = (
      await request(ctx.app)
        .put(`/api/mini/host/gatherings/${g.id}`)
        .set('Authorization', `Bearer ${hostUser.token}`)
        .send({ inviteCode: 'host222', status: 'locked' })
        .expect(200)
    ).body.data;
    assert.equal(hostUpdated.status, 'locked');
    assert.equal(hostUpdated.kitchenStatus, 'shopping');

    const guestLockedOut = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${g.id}`)
      .set('Authorization', `Bearer ${guest.token}`)
      .expect(200);
    assert.equal(guestLockedOut.body.data.requiresInviteCode, true);

    // 后台编辑抽屉将 status 从 locked 改回 active（即使原表单回传 kitchenStatus='shopping'）-> 自动回退 kitchenStatus='received'
    const adminReopen = (
      await request(ctx.app)
        .put(`/api/admin/gatherings/${g.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: g.title,
          eventDate: g.eventDate,
          eventTime: g.eventTime,
          inviteCode: '',
          kitchenStatus: 'shopping',
          status: 'active',
          isDefault: true,
        })
        .expect(200)
    ).body.data;
    assert.equal(adminReopen.status, 'active');
    assert.equal(adminReopen.kitchenStatus, 'received');

    // 若后台将当前进度阶段 received 临时配置为 autoLockMenu=true，即使 gathering.status 仍为 active，upsertOrderTx 也会兜底拦截改菜
    const settings = (
      await request(ctx.app).get('/api/admin/settings').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data;
    const customStages = settings.dictionaries.kitchenStages.map((s) =>
      s.key === 'received' ? { ...s, autoLockMenu: true } : s
    );
    await request(ctx.app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dictionaries: { ...settings.dictionaries, kitchenStages: customStages } })
      .expect(200);

    const dishes = (
      await request(ctx.app).get('/api/admin/dishes').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data;
    const autoLockDenied = await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ rsvpStatus: 'going', partySize: 1, items: [{ dishId: dishes[0].id, quantity: 1 }] })
      .expect(409);
    assert.equal(autoLockDenied.body.code, 4093);
  } finally {
    ctx.cleanup();
  }
});

test('category non-empty delete requires migrateToCategoryId and block endpoint validates boolean', async () => {
  const ctx = setupTestApp();
  try {
    const adminToken = await loginAdmin(ctx.app);
    const cats = (
      await request(ctx.app).get('/api/admin/categories').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data;
    const hotCat = cats[0];
    const coldCat = cats[1];
    assert.ok(hotCat.dishCount > 0);

    // 未提供迁移目标时拒绝删除非空分类 (4095)
    const errDel = await request(ctx.app)
      .delete(`/api/admin/categories/${hotCat.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
    assert.equal(errDel.body.code, 4095);

    // 提供 migrateToCategoryId 后平滑迁移并重排分类与目标类内序号
    await request(ctx.app)
      .delete(`/api/admin/categories/${hotCat.id}?migrateToCategoryId=${coldCat.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const catsAfter = (
      await request(ctx.app).get('/api/admin/categories').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data;
    assert.deepEqual(
      catsAfter.map((c) => c.sortOrder),
      [1, 2, 3, 4]
    );

    const migratedDishes = (
      await request(ctx.app)
        .get(`/api/admin/dishes?categoryId=${coldCat.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
    ).body.data;
    assert.equal(migratedDishes.length, hotCat.dishCount + coldCat.dishCount);
    assert.deepEqual(
      migratedDishes.map((d) => d.sortOrder),
      migratedDishes.map((_, idx) => idx + 1)
    );

    // PATCH /api/admin/users/:id/block 强制要求布尔类型，拒绝字符串 "false"
    const guest = await registerGuest(ctx.app, 'openid_block_type', '类型校验客');
    const badBlock = await request(ctx.app)
      .patch(`/api/admin/users/${guest.user.id}/block`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isBlocked: 'false' })
      .expect(400);
    assert.equal(badBlock.body.code, 4000);
  } finally {
    ctx.cleanup();
  }
});

test('per-gathering moduleOverrides, guideVisibility=hidden, history batch query, and cross-end DEFAULT_* parity', async () => {
  // 1. 断言前后端三类出厂默认配置（ui_copy / module_config / dictionaries）完全一致，防止双端漂移
  const miniDefaults = requireCjs(path.join(repoRoot, 'miniprogram/utils/defaults.js'));
  assert.deepEqual(miniDefaults.DEFAULT_UI_COPY, DEFAULT_UI_COPY);
  assert.deepEqual(miniDefaults.DEFAULT_MODULE_CONFIG, DEFAULT_MODULE_CONFIG);
  assert.deepEqual(miniDefaults.DEFAULT_DICTIONARIES, DEFAULT_DICTIONARIES);

  const ctx = setupTestApp();
  try {
    const adminToken = await loginAdmin(ctx.app);
    const guest = await registerGuest(ctx.app, 'openid_override_1', '陆远');

    // 创建单场覆盖配置 + guideVisibility='hidden' 的场次
    const gOverride = (
      await request(ctx.app)
        .post('/api/admin/gatherings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: '专属覆盖测试场',
          eventDate: '2027-05-01',
          eventTime: '19:00',
          status: 'active',
          isDefault: false,
          guideVisibility: 'hidden',
          moduleOverrides: {
            defaultTheme: 'night',
            controls: { menuShowHotCategory: false, wallShowDishBars: false },
          },
        })
        .expect(201)
    ).body.data;

    const dishes = (
      await request(ctx.app).get('/api/admin/dishes').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data;

    await request(ctx.app)
      .put(`/api/mini/gatherings/${gOverride.id}/order`)
      .set('Authorization', `Bearer ${guest.token}`)
      .send({ rsvpStatus: 'going', partySize: 1, items: [{ dishId: dishes[0].id, quantity: 1 }] })
      .expect(200);

    const homeOverride = (
      await request(ctx.app)
        .get(`/api/mini/home?gatheringId=${gOverride.id}`)
        .set('Authorization', `Bearer ${guest.token}`)
        .expect(200)
    ).body.data;
    assert.equal(homeOverride.moduleConfig.defaultTheme, 'night');
    assert.equal(homeOverride.moduleConfig.controls.menuShowHotCategory, false);
    assert.equal(homeOverride.moduleConfig.controls.wallShowDishBars, false);
    // guideVisibility='hidden' 即使已确认赴约也不下发到家指南
    assert.equal(homeOverride.guideItems.length, 0);

    // 归档后可在 /api/mini/orders/history 查到含完整菜品明细的往期做客记录
    await request(ctx.app)
      .post(`/api/admin/gatherings/${gOverride.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'archived' })
      .expect(200);

    const historyRes = await request(ctx.app)
      .get('/api/mini/orders/history')
      .set('Authorization', `Bearer ${guest.token}`)
      .expect(200);
    assert.equal(historyRes.body.data.length, 1);
    assert.equal(historyRes.body.data[0].gathering.id, gOverride.id);
    assert.equal(historyRes.body.data[0].items.length, 1);
    assert.equal(historyRes.body.data[0].items[0].dishId, dishes[0].id);
  } finally {
    ctx.cleanup();
  }
});
