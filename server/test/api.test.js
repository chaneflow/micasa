import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/index.js';
import { createApp } from '../src/app.js';
import { createRateLimiter } from '../src/middleware/rateLimit.js';

function setupTestApp() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'micasa-test-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    JWT_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
    ADMIN_PASSWORD: 'secret-admin-pass',
    DEV_MOCK_WX: 'true',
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

test('production config rejects DEV_MOCK_WX=true', () => {
  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: 'production',
        DEV_MOCK_WX: 'true',
        JWT_SECRET: '0123456789abcdef0123456789abcdef',
        ADMIN_PASSWORD: 'very-strong-password',
        WX_APPID: 'wx123',
        WX_APPSECRET: 'sec123',
      }),
    /DEV_MOCK_WX/
  );
});

test('health probe and static font serving', async () => {
  const ctx = setupTestApp();
  try {
    const healthRes = await request(ctx.app).get('/api/health').expect(200);
    assert.equal(healthRes.body.code, 0);
    assert.equal(healthRes.body.data.status, 'ok');

    // Security headers & no-store on API
    assert.equal(healthRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(healthRes.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(healthRes.headers['cache-control'], 'no-store');

    const fontRes = await request(ctx.app).get('/fonts/instrument-serif.woff2').expect(200);
    assert.ok(fontRes.body.length > 1000);
  } finally {
    ctx.cleanup();
  }
});

test('full lifecycle: inviteToken, password invalidation, permanent dish count, lock & unavailable rules', async () => {
  const ctx = setupTestApp();
  try {
    // 1. Admin login
    await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'wrong-password' })
      .expect(401);

    const loginRes = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = loginRes.body.data.token;
    assert.ok(adminToken);

    // 2. Admin creates a gathering with inviteCode
    const createGRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        issueNo: 'Vol.12',
        title: '冬日围炉家宴',
        eventDate: '2027-01-20',
        eventTime: '18:30',
        announcement: '来家里喝热红酒',
        inviteCode: 'winter2026',
        status: 'active',
        isDefault: true,
        guideVisibility: 'confirmed',
      })
      .expect(201);

    const gathering = createGRes.body.data;
    assert.match(gathering.issueNo, /^Vol\.\d{2,}$/);
    assert.ok(gathering.inviteToken);

    // 3. Two guests login and register (deferred signup exchanges pending token for formal token)
    const g1Login = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'code-guest-1', mockOpenid: 'openid_linxia' })
      .expect(200);
    const g1PendingToken = g1Login.body.data.token;
    assert.equal(g1Login.body.data.user.isRegistered, false);

    const g1Reg = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${g1PendingToken}`)
      .send({ realName: '林夏', dietaryTags: ['不吃香菜'], dietaryNote: '少油' })
      .expect(200);
    const guest1Token = g1Reg.body.data.token;
    assert.ok(guest1Token);

    const g2Login = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'code-guest-2', mockOpenid: 'openid_linchuan' })
      .expect(200);
    const g2PendingToken = g2Login.body.data.token;
    const g2Reg = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${g2PendingToken}`)
      .send({ realName: '林川', dietaryTags: [], dietaryNote: '' })
      .expect(200);
    const guest2Token = g2Reg.body.data.token;
    assert.ok(guest2Token);

    // 4. Guest1 without inviteToken is gated by invite code
    const homeLocked = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .expect(200);
    assert.equal(homeLocked.body.data.requiresInviteCode, true);
    assert.equal(homeLocked.body.data.guideItems, undefined);

    // 5. Guest1 enters with valid inviteToken -> auto writes gathering_access
    const homeUnlocked = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}&inviteToken=${gathering.inviteToken}`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .expect(200);
    assert.equal(homeUnlocked.body.data.requiresInviteCode, false);
    // guideVisibility='confirmed', guest1 hasn't submitted going order yet
    assert.equal(homeUnlocked.body.data.guideItems.length, 0);

    // Guest2 verifies by manual inviteCode
    await request(ctx.app)
      .post(`/api/mini/gatherings/${gathering.id}/verify-code`)
      .set('Authorization', `Bearer ${guest2Token}`)
      .send({ inviteCode: 'winter2026' })
      .expect(200);

    // 6. Inspect menu dishes (pick 1 vote dish and 1 portion dish)
    const menuRes = await request(ctx.app)
      .get(`/api/mini/gatherings/${gathering.id}/menu`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .expect(200);
    const allDishes = menuRes.body.data.categories.flatMap((c) => c.dishes);
    const voteDish = allDishes.find((d) => d.countMode === 'vote');
    const portionDish = allDishes.find((d) => d.countMode === 'portion');
    assert.ok(voteDish && portionDish);
    const initialVoteTotal = voteDish.totalGatheringCount;

    // 7. Both Guest1 & Guest2 order the same voteDish & portionDish
    const order1Res = await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .send({
        rsvpStatus: 'going',
        partySize: 2,
        eta: '准点到达',
        dietaryTags: ['不吃香菜'],
        dietaryNote: '少油',
        items: [
          { dishId: voteDish.id, quantity: 5 }, // vote mode must clamp to 1
          { dishId: portionDish.id, quantity: 3 },
        ],
      })
      .expect(200);

    const savedVoteItem = order1Res.body.data.items.find((i) => i.dishId === voteDish.id);
    assert.equal(savedVoteItem.quantity, 1);

    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${guest2Token}`)
      .send({
        rsvpStatus: 'going',
        partySize: 1,
        eta: '晚到半小时',
        items: [
          { dishId: voteDish.id, quantity: 1 },
          { dishId: portionDish.id, quantity: 2 },
        ],
      })
      .expect(200);

    // 8. Check permanent dish count: 2 guests in same gathering -> ONLY +1
    const menuAfter = await request(ctx.app)
      .get(`/api/mini/gatherings/${gathering.id}/menu`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .expect(200);
    const updatedVoteDish = menuAfter.body.data.categories
      .flatMap((c) => c.dishes)
      .find((d) => d.id === voteDish.id);
    const updatedPortionDish = menuAfter.body.data.categories
      .flatMap((c) => c.dishes)
      .find((d) => d.id === portionDish.id);
    assert.equal(updatedVoteDish.totalGatheringCount, initialVoteTotal + 1);
    assert.equal(updatedVoteDish.currentCount, 2); // 2 people
    assert.equal(updatedPortionDish.currentCount, 5); // 3 + 2 portions

    // Guest1 now confirmed -> sees guideItems
    const homeConfirmed = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .expect(200);
    assert.ok(homeConfirmed.body.data.guideItems.length > 0);

    // 9. Unavailable dish compatibility rule (new_qty <= old_qty allowed; increase blocked)
    await request(ctx.app)
      .patch('/api/admin/dishes/batch-availability')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ dishIds: [portionDish.id], isAvailable: false })
      .expect(200);

    // Guest1 tries to increase unavailable portionDish 3 -> 4 => 409
    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .send({
        rsvpStatus: 'going',
        partySize: 2,
        eta: '准点到达',
        items: [
          { dishId: voteDish.id, quantity: 1 },
          { dishId: portionDish.id, quantity: 4 },
        ],
      })
      .expect(409);

    // Guest1 reduces unavailable portionDish 3 -> 2 => 200
    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .send({
        rsvpStatus: 'going',
        partySize: 2,
        eta: '准点到达',
        dietaryTags: ['不吃香菜'],
        dietaryNote: '少油',
        items: [
          { dishId: voteDish.id, quantity: 1 },
          { dishId: portionDish.id, quantity: 2 },
        ],
      })
      .expect(200);

    // 10. Kitchen status -> shopping auto locks menu
    const statusRes = await request(ctx.app)
      .post(`/api/admin/gatherings/${gathering.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ kitchenStatus: 'shopping' })
      .expect(200);
    assert.equal(statusRes.body.data.status, 'locked');

    // Guest1 cannot modify dishes when locked
    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .send({
        rsvpStatus: 'going',
        partySize: 2,
        eta: '晚到半小时',
        dietaryTags: ['不吃香菜'],
        items: [{ dishId: voteDish.id, quantity: 1 }],
      })
      .expect(409);

    // Guest1 CAN update ETA / partySize keeping same dishes when locked
    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .send({
        rsvpStatus: 'going',
        partySize: 3,
        eta: '晚到半小时',
        dietaryTags: ['不吃香菜'],
        dietaryNote: '少油',
        remark: '路上有点堵',
        items: [
          { dishId: voteDish.id, quantity: 1 },
          { dishId: portionDish.id, quantity: 2 },
        ],
      })
      .expect(200);

    // 11. Dashboard has dietary highlight & checkedState persistence
    const dashRes = await request(ctx.app)
      .get(`/api/admin/dashboard?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const voteSummary = dashRes.body.data.dashboard.dishSummary.find((d) => d.dishId === voteDish.id);
    assert.ok(voteSummary);
    const linxiaEntry = voteSummary.guests.find((g) => g.userName === '林夏');
    assert.deepEqual(linxiaEntry.dietaryTags, ['不吃香菜']);

    await request(ctx.app)
      .patch(`/api/admin/gatherings/${gathering.id}/checked-state`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ checkedState: { [voteSummary.checkKey]: true } })
      .expect(200);

    // 12. Changing inviteCode clears gathering_access & invalidates old token
    await request(ctx.app)
      .put(`/api/admin/gatherings/${gathering.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        issueNo: 'Vol.12',
        title: '冬日围炉家宴',
        coverUrl: '',
        eventDate: '2027-01-20',
        eventTime: '18:30',
        announcement: '换了新口令',
        inviteCode: 'newcode999',
        kitchenStatus: 'shopping',
        status: 'locked',
        isDefault: true,
        guideVisibility: 'confirmed',
      })
      .expect(200);

    const afterCodeChange = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}&inviteToken=${gathering.inviteToken}`)
      .set('Authorization', `Bearer ${guest1Token}`)
      .expect(200);
    assert.equal(afterCodeChange.body.data.requiresInviteCode, true);

    // 13. Deleting gathering with preserveCounts=true keeps totalGatheringCount intact
    await request(ctx.app)
      .delete(`/api/admin/gatherings/${gathering.id}?preserveCounts=true`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const dishesAfterDel = await request(ctx.app)
      .get('/api/admin/dishes')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const preservedVoteDish = dishesAfterDel.body.data.find((d) => d.id === voteDish.id);
    assert.equal(preservedVoteDish.totalGatheringCount, initialVoteTotal + 1);
  } finally {
    ctx.cleanup();
  }
});

test('image upload (dish & cover), settings CRUD, reset-copy, and hot backup zip export', async () => {
  const ctx = setupTestApp();
  try {
    const loginRes = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = loginRes.body.data.token;

    // Upload synthetic PNG as dish image
    const pngBuf = await sharp({
      create: { width: 800, height: 1200, channels: 3, background: { r: 168, g: 100, b: 75 } },
    })
      .png()
      .toBuffer();

    const dishUp = await request(ctx.app)
      .post('/api/admin/upload?type=dish')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', pngBuf, 'vertical.png')
      .expect(200);
    assert.match(dishUp.body.data.thumbUrl, /^\/uploads\/dishes\/.+-thumb\.webp$/);
    assert.match(dishUp.body.data.imageUrl, /^\/uploads\/dishes\/.+-large\.webp$/);

    const coverUp = await request(ctx.app)
      .post('/api/admin/upload?type=cover')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', pngBuf, 'cover.png')
      .expect(200);
    assert.match(coverUp.body.data.coverUrl, /^\/uploads\/covers\/.+\.webp$/);

    // Settings update & reset-copy
    const settingsRes = await request(ctx.app)
      .get('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const nextCopy = { ...settingsRes.body.data.ui_copy, brandTitle: '周六晚饭局' };

    const putRes = await request(ctx.app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ui_copy: nextCopy })
      .expect(200);
    assert.equal(putRes.body.data.ui_copy.brandTitle, '周六晚饭局');

    const resetRes = await request(ctx.app)
      .post('/api/admin/settings/reset-copy')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(resetRes.body.data.ui_copy.brandTitle, '欢迎来到我家');

    // Corrupted image returns 400 instead of 500
    await request(ctx.app)
      .post('/api/admin/upload?type=dish')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('not-a-valid-image'), 'broken.png')
      .expect(400);

    // Dev mock wxacode returns previewable PNG
    const gList = await request(ctx.app)
      .get('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const wxaRes = await request(ctx.app)
      .get(`/api/admin/gatherings/${gList.body.data[0].id}/wxacode`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.match(wxaRes.headers['content-type'], /image\/png/);
    assert.ok(wxaRes.body.length > 500);

    // Ops stats & orphan uploads cleanup (dishUp & coverUp above were never linked to DB records)
    const statsRes = await request(ctx.app)
      .get('/api/admin/ops/stats?immediate=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(statsRes.body.data.orphanCount, 3);

    const cleanRes = await request(ctx.app)
      .post('/api/admin/ops/cleanup-uploads?immediate=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(cleanRes.body.data.deletedCount, 3);

    const statsAfter = await request(ctx.app)
      .get('/api/admin/ops/stats?immediate=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(statsAfter.body.data.orphanCount, 0);

    // Hot backup zip export (requires file-backed DB; verify endpoint works even on memory DB)
    const backupRes = await request(ctx.app)
      .get('/api/admin/backup/export')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.match(backupRes.headers['content-type'], /application\/zip/);
  } finally {
    ctx.cleanup();
  }
});

test('host bind, host quick gathering creation, and cancelled order excluded from dish count', async () => {
  const ctx = setupTestApp();
  try {
    const login = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'host-code', mockOpenid: 'openid_host' })
      .expect(200);
    const pendingToken = login.body.data.token;

    const regRes = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${pendingToken}`)
      .send({ realName: '陈主人', dietaryTags: [], dietaryNote: '' })
      .expect(200);
    const token = regRes.body.data.token;

    // Non-host cannot create gathering
    await request(ctx.app)
      .post('/api/mini/host/gatherings')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: '越权局' })
      .expect(403);

    // Wrong password fails
    await request(ctx.app)
      .post('/api/mini/host/bind')
      .set('Authorization', `Bearer ${token}`)
      .send({ adminPassword: 'bad' })
      .expect(403);

    // Bind host
    const bindRes = await request(ctx.app)
      .post('/api/mini/host/bind')
      .set('Authorization', `Bearer ${token}`)
      .send({ adminPassword: 'secret-admin-pass' })
      .expect(200);
    assert.equal(bindRes.body.data.isHost, true);

    // Create gathering as host
    const gRes = await request(ctx.app)
      .post('/api/mini/host/gatherings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: '周日午后茶话会',
        eventDate: '2026-12-27',
        eventTime: '15:00',
        inviteCode: 'tea27',
      })
      .expect(201);
    const g = gRes.body.data;
    assert.ok(g.inviteToken);

    // Order then cancel -> dish totalGatheringCount returns to initial
    const menu1 = await request(ctx.app)
      .get(`/api/mini/gatherings/${g.id}/menu`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const dish = menu1.body.data.categories[0].dishes[0];
    const baseTotal = dish.totalGatheringCount;

    await request(ctx.app)
      .put(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        rsvpStatus: 'going',
        partySize: 1,
        items: [{ dishId: dish.id, quantity: 1 }],
      })
      .expect(200);

    const menu2 = await request(ctx.app)
      .get(`/api/mini/gatherings/${g.id}/menu`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    assert.equal(
      menu2.body.data.categories[0].dishes.find((d) => d.id === dish.id).totalGatheringCount,
      baseTotal + 1
    );

    await request(ctx.app)
      .delete(`/api/mini/gatherings/${g.id}/order`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const menu3 = await request(ctx.app)
      .get(`/api/mini/gatherings/${g.id}/menu`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    assert.equal(
      menu3.body.data.categories[0].dishes.find((d) => d.id === dish.id).totalGatheringCount,
      baseTotal
    );
  } finally {
    ctx.cleanup();
  }
});

test('security hardening: deferred signup, unregistered 403, invite-only gate, name lock, and user blocklist', async () => {
  const ctx = setupTestApp();
  try {
    const adminLogin = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = adminLogin.body.data.token;

    // Create a gathering with inviteCode
    const gRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '私密家宴',
        inviteCode: 'secret888',
        status: 'active',
        isDefault: true,
      })
      .expect(201);
    const gathering = gRes.body.data;

    // 1. Stranger hits wx-login -> deferred signup writes 0 rows to users
    const strangerLogin = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'stranger-1', mockOpenid: 'openid_stranger' })
      .expect(200);
    const strangerPendingToken = strangerLogin.body.data.token;
    assert.equal(strangerLogin.body.data.user.isRegistered, false);
    assert.equal(strangerLogin.body.data.user.id, null);

    const userCountBefore = ctx.db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    assert.equal(userCountBefore, 0);

    // 2. Unregistered pending token cannot bypass register page to access business APIs
    const bypassHome = await request(ctx.app)
      .get('/api/mini/home')
      .set('Authorization', `Bearer ${strangerPendingToken}`)
      .expect(403);
    assert.equal(bypassHome.body.code, 4034);

    await request(ctx.app)
      .get(`/api/mini/gatherings/${gathering.id}/wall`)
      .set('Authorization', `Bearer ${strangerPendingToken}`)
      .expect(403);

    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${strangerPendingToken}`)
      .send({ rsvpStatus: 'going', partySize: 1, items: [] })
      .expect(403);

    // 3. Enable requireInviteForNewUser & disable profileAllowEditName
    const curSettings = await request(ctx.app)
      .get('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const nextModuleCfg = {
      ...curSettings.body.data.module_config,
      controls: {
        ...curSettings.body.data.module_config.controls,
        requireInviteForNewUser: true,
        profileAllowEditName: false,
      },
    };
    await request(ctx.app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ module_config: nextModuleCfg })
      .expect(200);

    // Stranger without inviteToken or inviteCode cannot register (4036) & DB stays 0
    const blockedReg = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${strangerPendingToken}`)
      .send({ realName: '陌生人' })
      .expect(403);
    assert.equal(blockedReg.body.code, 4036);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM users').get().c, 0);

    // Friend registering with valid inviteToken succeeds, writes DB, auto-grants access & issues formal token
    const okReg = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${strangerPendingToken}`)
      .send({
        realName: '受邀好友',
        dietaryTags: ['不吃香菜'],
        gatheringId: gathering.id,
        inviteToken: gathering.inviteToken,
      })
      .expect(200);
    const friendToken = okReg.body.data.token;
    const friendId = okReg.body.data.id;
    assert.ok(friendToken && friendId);

    // Auto-granted gathering_access -> home opens without invite code prompt
    const friendHome = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${friendToken}`)
      .expect(200);
    assert.equal(friendHome.body.data.requiresInviteCode, false);

    // 4. Name lock prevents guest from renaming, but allows updating dietary tags with same name
    const renameDenied = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${friendToken}`)
      .send({ realName: '冒充他人', dietaryTags: ['不吃香菜'] })
      .expect(403);
    assert.equal(renameDenied.body.code, 4037);

    await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${friendToken}`)
      .send({ realName: '受邀好友', dietaryTags: ['不吃海鲜'], dietaryNote: '少盐' })
      .expect(200);

    // 5. Admin blocks user -> wx-login and business API permanently denied (4035)
    await request(ctx.app)
      .patch(`/api/admin/users/${friendId}/block`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isBlocked: true })
      .expect(200);

    const blockedHome = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${friendToken}`)
      .expect(403);
    assert.equal(blockedHome.body.code, 4035);

    const blockedLogin = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'stranger-1', mockOpenid: 'openid_stranger' })
      .expect(403);
    assert.equal(blockedLogin.body.code, 4035);

    // Unblock restores access
    await request(ctx.app)
      .patch(`/api/admin/users/${friendId}/block`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isBlocked: false })
      .expect(200);

    await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${friendToken}`)
      .expect(200);
  } finally {
    ctx.cleanup();
  }
});

test('rate limiter countOnlyFailed never blocks normal logins and resets on success', async () => {
  const { default: express } = await import('express');
  const app = express();
  app.use(express.json());
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 2,
    keyFn: (req) => req.body.userKey || req.ip,
    countOnlyFailed: true,
    resetOnSuccess: true,
  });
  app.post('/check', limiter, (req, res) => {
    if (req.body.ok) return res.status(200).json({ code: 0 });
    return res.status(403).json({ code: 4033 });
  });
  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).json({ code: err.code || 5000, message: err.message });
  });

  // 10 consecutive successful requests from same key never hit 429
  for (let i = 0; i < 10; i++) {
    await request(app).post('/check').send({ userKey: 'shared-wifi', ok: true }).expect(200);
  }

  // 1 fail then 1 success resets failure count
  await request(app).post('/check').send({ userKey: 'guest-a', ok: false }).expect(403);
  await request(app).post('/check').send({ userKey: 'guest-a', ok: true }).expect(200);
  await request(app).post('/check').send({ userKey: 'guest-a', ok: false }).expect(403);
  await request(app).post('/check').send({ userKey: 'guest-a', ok: false }).expect(403);

  // 3rd attempt after 2 failures hits 429 for guest-a only
  await request(app).post('/check').send({ userKey: 'guest-a', ok: true }).expect(429);
  // guest-b on same network is completely unaffected
  await request(app).post('/check').send({ userKey: 'guest-b', ok: true }).expect(200);
});

test('schedule privacy masking and spontaneous drop-in host approval workflow', async () => {
  const ctx = setupTestApp();
  try {
    const adminLogin = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = adminLogin.body.data.token;

    // Create 1 open gathering and 1 private gathering with inviteCode + coverUrl
    const openGRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '公开周末茶话会',
        eventDate: '2027-01-24',
        eventTime: '15:00',
        inviteCode: '',
        status: 'active',
        isDefault: false,
      })
      .expect(201);
    const openG = openGRes.body.data;

    const privateGRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '绝密生日惊喜派对',
        coverUrl: '/uploads/covers/secret.webp',
        eventDate: '2027-01-25',
        eventTime: '19:30',
        inviteCode: 'vip2026',
        status: 'active',
        isDefault: true,
      })
      .expect(201);
    const privateG = privateGRes.body.data;

    // Register guest1, guest2, and bind host
    const g1Login = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'd1', mockOpenid: 'openid_dropin_1' })
      .expect(200);
    const g1Reg = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${g1Login.body.data.token}`)
      .send({ realName: '阿哲' })
      .expect(200);
    const g1Token = g1Reg.body.data.token;

    const g2Login = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'd2', mockOpenid: 'openid_dropin_2' })
      .expect(200);
    const g2Reg = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${g2Login.body.data.token}`)
      .send({ realName: '小满' })
      .expect(200);
    const g2Token = g2Reg.body.data.token;

    const hostLogin = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'dh', mockOpenid: 'openid_dropin_host' })
      .expect(200);
    const hostBind = await request(ctx.app)
      .post('/api/mini/host/bind')
      .set('Authorization', `Bearer ${hostLogin.body.data.token}`)
      .send({ adminPassword: 'secret-admin-pass' })
      .expect(200);
    const hostToken = hostBind.body.data.token;

    // 1. Unverified guest sees strictly masked private gathering in both main card and schedule list
    const maskedHome = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${privateG.id}`)
      .set('Authorization', `Bearer ${g1Token}`)
      .expect(200);
    assert.equal(maskedHome.body.data.requiresInviteCode, true);
    assert.equal(maskedHome.body.data.gathering.title, '私密聚会');
    assert.equal(maskedHome.body.data.gathering.coverUrl, '');
    assert.equal(maskedHome.body.data.gathering.issueNo, '');
    assert.equal(maskedHome.body.data.gathering.eventDate, '2027-01-25');
    assert.equal(maskedHome.body.data.gathering.eventTime, '19:30');

    const schedPriv = maskedHome.body.data.scheduleGatherings.find((s) => s.id === privateG.id);
    const schedOpen = maskedHome.body.data.scheduleGatherings.find((s) => s.id === openG.id);
    assert.equal(schedPriv.hasAccess, false);
    assert.equal(schedPriv.title, '私密聚会');
    assert.equal(schedPriv.issueNo, '');
    assert.equal(schedOpen.hasAccess, true);
    assert.equal(schedOpen.title, '公开周末茶话会');

    // 2. Verify invite code -> guest1 unlocks real title & coverUrl
    await request(ctx.app)
      .post(`/api/mini/gatherings/${privateG.id}/verify-code`)
      .set('Authorization', `Bearer ${g1Token}`)
      .send({ inviteCode: 'vip2026' })
      .expect(200);

    const unlockedHome = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${privateG.id}`)
      .set('Authorization', `Bearer ${g1Token}`)
      .expect(200);
    assert.equal(unlockedHome.body.data.requiresInviteCode, false);
    assert.equal(unlockedHome.body.data.gathering.title, '绝密生日惊喜派对');
    assert.equal(unlockedHome.body.data.gathering.coverUrl, '/uploads/covers/secret.webp');
    const schedPrivAfter = unlockedHome.body.data.scheduleGatherings.find((s) => s.id === privateG.id);
    assert.equal(schedPrivAfter.hasAccess, true);
    assert.equal(schedPrivAfter.title, '绝密生日惊喜派对');

    // 3. Guest1 submits spontaneous drop-in -> stays pending, does NOT create gathering, blocks duplicate pending
    const gatheringsCountBefore = (
      await request(ctx.app).get('/api/admin/gatherings').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data.length;

    const dropIn1Res = await request(ctx.app)
      .post('/api/mini/drop-ins')
      .set('Authorization', `Bearer ${g1Token}`)
      .send({
        desiredDate: '2026-12-28',
        desiredTime: '20:00',
        partySize: 2,
        message: '临时起意想来蹭杯手冲',
      })
      .expect(201);
    const dropIn1 = dropIn1Res.body.data;
    assert.equal(dropIn1.status, 'pending');

    const gatheringsCountAfterReq = (
      await request(ctx.app).get('/api/admin/gatherings').set('Authorization', `Bearer ${adminToken}`).expect(200)
    ).body.data.length;
    assert.equal(gatheringsCountAfterReq, gatheringsCountBefore);

    // Duplicate pending rejected with 4096
    const dupRes = await request(ctx.app)
      .post('/api/mini/drop-ins')
      .set('Authorization', `Bearer ${g1Token}`)
      .send({ desiredDate: '2026-12-29', desiredTime: '19:00', partySize: 1 })
      .expect(409);
    assert.equal(dupRes.body.code, 4096);

    // Withdraw and resubmit works cleanly
    await request(ctx.app)
      .delete(`/api/mini/drop-ins/${dropIn1.id}`)
      .set('Authorization', `Bearer ${g1Token}`)
      .expect(200);

    const dropIn1Again = (
      await request(ctx.app)
        .post('/api/mini/drop-ins')
        .set('Authorization', `Bearer ${g1Token}`)
        .send({ desiredDate: '2026-12-28', desiredTime: '20:00', partySize: 2, message: '带上蛋糕来' })
        .expect(201)
    ).body.data;

    // Host sees pendingDropInCount = 1 in home
    const hostHome = await request(ctx.app)
      .get('/api/mini/home')
      .set('Authorization', `Bearer ${hostToken}`)
      .expect(200);
    assert.equal(hostHome.body.data.pendingDropInCount, 1);

    // 4. Admin approves with accept_new (even with inviteCode) -> guest1 enters directly without invite code
    const reviewNewRes = await request(ctx.app)
      .post(`/api/admin/drop-ins/${dropIn1Again.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        action: 'accept_new',
        title: '深夜微醺加场',
        inviteCode: 'inner88',
        hostReply: '门给你留着！',
      })
      .expect(200);
    const newGid = reviewNewRes.body.data.createdGatheringId;
    assert.ok(newGid > 0);
    assert.equal(reviewNewRes.body.data.request.status, 'accepted');

    const g1EnterNew = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${newGid}`)
      .set('Authorization', `Bearer ${g1Token}`)
      .expect(200);
    assert.equal(g1EnterNew.body.data.requiresInviteCode, false);
    assert.equal(g1EnterNew.body.data.gathering.title, '深夜微醺加场');
    assert.equal(g1EnterNew.body.data.myLatestDropIn.status, 'accepted');
    assert.equal(g1EnterNew.body.data.myLatestDropIn.gatheringId, newGid);

    // 5. Guest2 submits drop-in -> Host mini-route approves via accept_existing into privateG -> guest2 gets direct access
    const dropIn2 = (
      await request(ctx.app)
        .post('/api/mini/drop-ins')
        .set('Authorization', `Bearer ${g2Token}`)
        .send({ desiredDate: '2026-12-25', desiredTime: '19:30', partySize: 1, message: '我也想来' })
        .expect(201)
    ).body.data;

    await request(ctx.app)
      .post(`/api/mini/host/drop-ins/${dropIn2.id}/review`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ action: 'accept_existing', gatheringId: privateG.id, hostReply: '一起凑热闹' })
      .expect(200);

    const g2EnterPrivate = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${privateG.id}`)
      .set('Authorization', `Bearer ${g2Token}`)
      .expect(200);
    assert.equal(g2EnterPrivate.body.data.requiresInviteCode, false);
    assert.equal(g2EnterPrivate.body.data.gathering.title, '绝密生日惊喜派对');

    // 6. Guest2 submits another drop-in -> Host declines -> status = declined & hostReply visible
    const dropIn3 = (
      await request(ctx.app)
        .post('/api/mini/drop-ins')
        .set('Authorization', `Bearer ${g2Token}`)
        .send({ desiredDate: '2026-12-30', desiredTime: '21:00', partySize: 1 })
        .expect(201)
    ).body.data;

    await request(ctx.app)
      .post(`/api/mini/host/drop-ins/${dropIn3.id}/review`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ action: 'decline', hostReply: '这天不在家，下周约' })
      .expect(200);

    const g2HomeAfterDecline = await request(ctx.app)
      .get('/api/mini/home')
      .set('Authorization', `Bearer ${g2Token}`)
      .expect(200);
    assert.equal(g2HomeAfterDecline.body.data.myLatestDropIn.status, 'declined');
    assert.equal(g2HomeAfterDecline.body.data.myLatestDropIn.hostReply, '这天不在家，下周约');
  } finally {
    ctx.cleanup();
  }
});

test('WeChat openid unique identity isolates duplicate real names and auto-disambiguates display names', async () => {
  const ctx = setupTestApp();
  try {
    const adminLogin = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = adminLogin.body.data.token;

    const gRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '重名测试场次',
        eventDate: '2027-01-26',
        eventTime: '18:30',
        inviteCode: '',
        status: 'active',
        isDefault: true,
      })
      .expect(201);
    const gathering = gRes.body.data;

    // Two distinct WeChat accounts both register as "123", plus one unique user "林夏"
    const loginA = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'ca1', mockOpenid: 'openid_dup_a' })
      .expect(200);
    assert.equal(loginA.body.data.user.isRegistered, false);
    assert.match(loginA.body.data.user.wxTag, /^[0-9A-F]{4}$/);
    const regA = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${loginA.body.data.token}`)
      .send({ realName: '123', dietaryTags: ['不吃香菜'] })
      .expect(200);
    const tokenA = regA.body.data.token;
    const tagA = regA.body.data.wxTag;

    // Returning wx-login with openid_dup_a recognizes registered user directly
    const reloginA = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'ca2', mockOpenid: 'openid_dup_a' })
      .expect(200);
    assert.equal(reloginA.body.data.user.isRegistered, true);
    assert.equal(reloginA.body.data.user.id, regA.body.data.id);

    const loginB = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'cb1', mockOpenid: 'openid_dup_b' })
      .expect(200);
    const regB = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${loginB.body.data.token}`)
      .send({ realName: '123', dietaryTags: ['不能吃辣'] })
      .expect(200);
    const tokenB = regB.body.data.token;
    const tagB = regB.body.data.wxTag;

    assert.notEqual(regA.body.data.id, regB.body.data.id);
    assert.notEqual(tagA, tagB);

    const loginC = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'cc1', mockOpenid: 'openid_unique_c' })
      .expect(200);
    const regC = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${loginC.body.data.token}`)
      .send({ realName: '林夏' })
      .expect(200);
    const tokenC = regC.body.data.token;

    // All three submit orders -> completely isolated per openid/user_id
    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ rsvpStatus: 'going', partySize: 2, dietaryTags: ['不吃香菜'], remark: 'A的留言', items: [] })
      .expect(200);
    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ rsvpStatus: 'going', partySize: 1, dietaryTags: ['不能吃辣'], remark: 'B的留言', items: [] })
      .expect(200);
    await request(ctx.app)
      .put(`/api/mini/gatherings/${gathering.id}/order`)
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ rsvpStatus: 'going', partySize: 1, remark: '林夏留言', items: [] })
      .expect(200);

    // Wall disambiguates "123" into "123 (#tagA)" & "123 (#tagB)", keeps "林夏" clean
    const wallRes = await request(ctx.app)
      .get(`/api/mini/gatherings/${gathering.id}/wall`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    const names = wallRes.body.data.goingCards.map((c) => c.userName);
    assert.ok(names.includes(`123 (#${tagA})`));
    assert.ok(names.includes(`123 (#${tagB})`));
    assert.ok(names.includes('林夏'));

    // Dashboard orders & dietary overview also disambiguate cleanly
    const dashRes = await request(ctx.app)
      .get(`/api/admin/dashboard?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const dashNames = dashRes.body.data.dashboard.orders.map((o) => o.userName);
    assert.ok(dashNames.includes(`123 (#${tagA})`));
    assert.ok(dashNames.includes(`123 (#${tagB})`));
    assert.ok(dashNames.includes('林夏'));

    // Admin users list flags isDuplicateName for both "123" users only
    const usersRes = await request(ctx.app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const userA = usersRes.body.data.find((u) => u.id === regA.body.data.id);
    const userB = usersRes.body.data.find((u) => u.id === regB.body.data.id);
    const userC = usersRes.body.data.find((u) => u.id === regC.body.data.id);
    assert.equal(userA.isDuplicateName, true);
    assert.equal(userB.isDuplicateName, true);
    assert.equal(userC.isDuplicateName, false);

    // Blocking B by WeChat user_id does NOT affect A (even though both are named "123")
    await request(ctx.app)
      .patch(`/api/admin/users/${regB.body.data.id}/block`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isBlocked: true })
      .expect(200);

    await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(403);
    await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${gathering.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
  } finally {
    ctx.cleanup();
  }
});

test('gathering and drop-in validation rejects non-existent calendar dates and invalid times', async () => {
  const ctx = setupTestApp();
  try {
    const adminLogin = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = adminLogin.body.data.token;

    // 2026-12-98 & 2026-02-30 must be rejected with 400
    await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '非法日期测试1', eventDate: '2026-12-98', eventTime: '18:30' })
      .expect(400);

    await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '非法日期测试2', eventDate: '2026-02-30', eventTime: '18:30' })
      .expect(400);

    // Invalid clock time 25:99 must be rejected with 400
    await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '非法时间测试', eventDate: '2026-12-20', eventTime: '25:99' })
      .expect(400);

    // Valid calendar date & empty optional date/time pass
    await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '合法日期场次', eventDate: '2027-01-20', eventTime: '18:30' })
      .expect(201);

    await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '待定日期场次', eventDate: '', eventTime: '' })
      .expect(201);
  } finally {
    ctx.cleanup();
  }
});

test('continuous 1-based ordering: append default, insert/move resequence, and delete gap-closing', async () => {
  const ctx = setupTestApp();
  try {
    const adminLogin = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = adminLogin.body.data.token;

    // 1. Seeded categories & activities start continuously from 1
    const cats1 = await request(ctx.app)
      .get('/api/admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.deepEqual(
      cats1.body.data.map((c) => c.sortOrder),
      [1, 2, 3, 4, 5]
    );

    const acts1 = await request(ctx.app)
      .get('/api/admin/activities')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.deepEqual(
      acts1.body.data.map((a) => a.sortOrder),
      [1, 2, 3, 4]
    );

    // 2. Append without sortOrder (null) -> becomes 5; insert at 2 -> shifts others down
    const appendAct = await request(ctx.app)
      .post('/api/admin/activities')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '末尾活动', sortOrder: null })
      .expect(201);
    assert.equal(appendAct.body.data.sortOrder, 5);

    const insertAct = await request(ctx.app)
      .post('/api/admin/activities')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '插队活动', sortOrder: 2 })
      .expect(201);
    assert.equal(insertAct.body.data.sortOrder, 2);

    const actsAfterInsert = await request(ctx.app)
      .get('/api/admin/activities')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.deepEqual(
      actsAfterInsert.body.data.map((a) => a.sortOrder),
      [1, 2, 3, 4, 5, 6]
    );
    assert.equal(actsAfterInsert.body.data[1].title, '插队活动');
    assert.equal(actsAfterInsert.body.data[5].title, '末尾活动');

    // 3. Delete #2 -> remaining items close the gap back to 1..5
    await request(ctx.app)
      .delete(`/api/admin/activities/${insertAct.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const actsAfterDel = await request(ctx.app)
      .get('/api/admin/activities')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.deepEqual(
      actsAfterDel.body.data.map((a) => a.sortOrder),
      [1, 2, 3, 4, 5]
    );
    assert.equal(actsAfterDel.body.data[4].title, '末尾活动');

    // 4. Move #5 to #2 -> updates cleanly
    await request(ctx.app)
      .put(`/api/admin/activities/${appendAct.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '末尾活动', description: '', isEnabled: true, sortOrder: 2 })
      .expect(200);

    const actsAfterMove = await request(ctx.app)
      .get('/api/admin/activities')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.deepEqual(
      actsAfterMove.body.data.map((a) => a.sortOrder),
      [1, 2, 3, 4, 5]
    );
    assert.equal(actsAfterMove.body.data[1].title, '末尾活动');

    // 5. Dishes ordered 1..N per category, move between categories renumbers both
    const hotCatId = cats1.body.data[0].id;
    const coldCatId = cats1.body.data[1].id;
    const dishAdd = await request(ctx.app)
      .post('/api/admin/dishes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: hotCatId, name: '新热菜', sortOrder: null })
      .expect(201);
    assert.equal(dishAdd.body.data.sortOrder, 4);

    const dishMove = await request(ctx.app)
      .put(`/api/admin/dishes/${dishAdd.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: coldCatId, name: '新热菜转凉菜', sortOrder: null })
      .expect(200);
    assert.equal(dishMove.body.data.sortOrder, 2);

    const allDishes = await request(ctx.app)
      .get('/api/admin/dishes')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const hotOrders = allDishes.body.data
      .filter((d) => d.categoryId === hotCatId)
      .map((d) => d.sortOrder);
    const coldOrders = allDishes.body.data
      .filter((d) => d.categoryId === coldCatId)
      .map((d) => d.sortOrder);
    assert.deepEqual(hotOrders, [1, 2, 3]);
    assert.deepEqual(coldOrders, [1, 2]);
  } finally {
    ctx.cleanup();
  }
});

test('optimizations: guest inviteToken sharing, atomic checked-state, PUT auto-lock, ETag 304, password rotation, webhook url validation, local snapshot pruning', async () => {
  const { createLocalBackupSnapshot } = await import('../src/services/backup.js');
  const ctx = setupTestApp();
  try {
    const loginRes = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = loginRes.body.data.token;

    // 1. Create private gathering
    const gRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '优化回归家宴',
        eventDate: '2026-12-28',
        eventTime: '19:00',
        inviteCode: 'opt2026',
        kitchenStatus: 'received',
        status: 'active',
        isDefault: true,
      })
      .expect(201);
    const g = gRes.body.data;

    // Register guest and unlock via inviteToken
    const gLogin = await request(ctx.app)
      .post('/api/mini/auth/wx-login')
      .send({ code: 'opt-g1', mockOpenid: 'openid_opt_g1' })
      .expect(200);
    const reg = await request(ctx.app)
      .put('/api/mini/profile')
      .set('Authorization', `Bearer ${gLogin.body.data.token}`)
      .send({ realName: '阿杰', gatheringId: g.id, inviteToken: g.inviteToken })
      .expect(200);
    const guestToken = reg.body.data.token;

    // 2. Unlocked guest gets inviteToken for re-sharing, but NOT plaintext inviteCode
    const home1 = await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${g.id}`)
      .set('Authorization', `Bearer ${guestToken}`)
      .expect(200);
    assert.equal(home1.body.data.gathering.inviteToken, g.inviteToken);
    assert.equal(home1.body.data.gathering.inviteCode, undefined);
    const homeEtag = home1.headers.etag;
    assert.ok(homeEtag);

    // 3. ETag conditional GET returns 304 on /home and /wall
    await request(ctx.app)
      .get(`/api/mini/home?gatheringId=${g.id}`)
      .set('Authorization', `Bearer ${guestToken}`)
      .set('If-None-Match', homeEtag)
      .expect(304);

    const wall1 = await request(ctx.app)
      .get(`/api/mini/gatherings/${g.id}/wall`)
      .set('Authorization', `Bearer ${guestToken}`)
      .expect(200);
    const wallEtag = wall1.headers.etag;
    assert.ok(wallEtag);
    await request(ctx.app)
      .get(`/api/mini/gatherings/${g.id}/wall`)
      .set('Authorization', `Bearer ${guestToken}`)
      .set('If-None-Match', wallEtag)
      .expect(304);

    // 4. Atomic single-key checked-state merge keeps sibling keys intact
    const chk1 = await request(ctx.app)
      .patch(`/api/admin/gatherings/${g.id}/checked-state`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ key: 'dish_1', checked: true })
      .expect(200);
    const chk2 = await request(ctx.app)
      .patch(`/api/admin/gatherings/${g.id}/checked-state`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ key: 'dish_2', checked: true })
      .expect(200);
    assert.equal(chk1.body.data.checkedState.dish_1, true);
    assert.equal(chk2.body.data.checkedState.dish_1, true);
    assert.equal(chk2.body.data.checkedState.dish_2, true);

    // 5. PUT /api/admin/gatherings/:id switching kitchenStatus to shopping auto-locks active -> locked
    const putLock = await request(ctx.app)
      .put(`/api/admin/gatherings/${g.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '优化回归家宴',
        eventDate: '2026-12-28',
        eventTime: '19:00',
        inviteCode: 'opt2026',
        kitchenStatus: 'shopping',
        status: 'active',
        isDefault: true,
      })
      .expect(200);
    assert.equal(putLock.body.data.status, 'locked');

    // 6. Pending drop-in count endpoint reflects new drop-in request
    const cnt0 = await request(ctx.app)
      .get('/api/admin/drop-ins/pending-count')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(cnt0.body.data.count, 0);
    await request(ctx.app)
      .post('/api/mini/drop-ins')
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ desiredDate: '2026-12-29', desiredTime: '19:00', partySize: 2, message: '想来蹭饭' })
      .expect(201);
    const cnt1 = await request(ctx.app)
      .get('/api/admin/drop-ins/pending-count')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.equal(cnt1.body.data.count, 1);

    // 7. Webhook URL validation rejects non-http(s) URLs in settings & test-webhook
    await request(ctx.app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ webhook_config: { enabled: true, channel: 'custom', url: 'file:///etc/passwd' } })
      .expect(400);
    await request(ctx.app)
      .post('/api/admin/settings/test-webhook')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ url: 'javascript:alert(1)' })
      .expect(400);

    // 8. Rotating ADMIN_PASSWORD invalidates old admin JWT while preserving guest token
    const rotatedCfg = loadConfig({
      NODE_ENV: 'test',
      DATA_DIR: ctx.config.dataDir,
      JWT_SECRET: ctx.config.jwtSecret,
      ADMIN_PASSWORD: 'rotated-new-password',
      DEV_MOCK_WX: 'true',
    });
    const rotatedApp = createApp({ config: rotatedCfg, db: ctx.db });
    await request(rotatedApp)
      .get('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(401);
    await request(rotatedApp)
      .get(`/api/mini/home?gatheringId=${g.id}`)
      .set('Authorization', `Bearer ${guestToken}`)
      .expect(200);

    // 9. Local backup snapshot creates .db file and prunes older files beyond keep
    const bDir = path.join(ctx.config.dataDir, 'backups');
    for (let i = 0; i < 4; i++) {
      await createLocalBackupSnapshot(ctx.db, bDir, { keep: 2, tag: `t${i}` });
    }
    const keptFiles = fs.readdirSync(bDir).filter((f) => f.endsWith('.db'));
    assert.equal(keptFiles.length, 2);
  } finally {
    ctx.cleanup();
  }
});

test('auto-archives expired active/locked gatherings and promotes next upcoming default', async () => {
  const ctx = setupTestApp();
  try {
    const loginRes = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = loginRes.body.data.token;

    // 清空种子场次，确保任意本地时段下仅断言本次构造的过期与未来场次
    ctx.db.prepare('DELETE FROM gatherings').run();

    // 创建一场已过期的默认场次与一场未来场次
    const expiredRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '已过期聚会',
        eventDate: '2020-01-01',
        eventTime: '18:00',
        status: 'active',
        isDefault: true,
      })
      .expect(201);

    const futureRes = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: '未来聚会',
        eventDate: '2099-01-01',
        eventTime: '19:00',
        status: 'active',
        isDefault: false,
      })
      .expect(201);

    const listRes = await request(ctx.app)
      .get('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const expired = listRes.body.data.find((g) => g.id === expiredRes.body.data.id);
    const future = listRes.body.data.find((g) => g.id === futureRes.body.data.id);

    assert.equal(expired.status, 'archived');
    assert.equal(expired.isDefault, false);
    assert.equal(expired.kitchenStatus, 'finished');
    assert.equal(future.status, 'active');
    assert.equal(future.isDefault, true);
  } finally {
    ctx.cleanup();
  }
});

test('auto-sequences gathering issueNo chronologically from Vol.01 and closes gaps on delete', async () => {
  const ctx = setupTestApp();
  try {
    const loginRes = await request(ctx.app)
      .post('/api/admin/login')
      .send({ password: 'secret-admin-pass' })
      .expect(200);
    const adminToken = loginRes.body.data.token;

    // 清空种子场次以便精确断言从 Vol.01 起连续编号
    ctx.db.prepare('DELETE FROM gatherings').run();

    const gLate = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '第三场', eventDate: '2027-03-10', eventTime: '19:00', status: 'active' })
      .expect(201);
    const gEarly = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '第一场', eventDate: '2027-01-10', eventTime: '18:00', status: 'active' })
      .expect(201);
    const gMid = await request(ctx.app)
      .post('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '第二场', eventDate: '2027-02-10', eventTime: '18:30', status: 'active' })
      .expect(201);

    const list1 = await request(ctx.app)
      .get('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const map1 = new Map(list1.body.data.map((g) => [g.id, g.issueNo]));
    assert.equal(map1.get(gEarly.body.data.id), 'Vol.01');
    assert.equal(map1.get(gMid.body.data.id), 'Vol.02');
    assert.equal(map1.get(gLate.body.data.id), 'Vol.03');
    // 列表按聚会时间倒序展示：最新日期在最上，最早日期（Vol.01）在最下
    assert.deepEqual(
      list1.body.data.map((g) => g.issueNo),
      ['Vol.03', 'Vol.02', 'Vol.01']
    );

    // 删除中间场次，后续期号自动顺延递补为 Vol.02
    await request(ctx.app)
      .delete(`/api/admin/gatherings/${gMid.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const list2 = await request(ctx.app)
      .get('/api/admin/gatherings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const map2 = new Map(list2.body.data.map((g) => [g.id, g.issueNo]));
    assert.equal(map2.get(gEarly.body.data.id), 'Vol.01');
    assert.equal(map2.get(gLate.body.data.id), 'Vol.02');
  } finally {
    ctx.cleanup();
  }
});
