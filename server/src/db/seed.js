/**
 * 数据库幂等种子数据初始化
 * 仅在对应数据表为空时写入出厂默认配置、示例菜品分类/菜品、预设活动、到家指南与默认聚会场次。
 */
import { DEFAULT_SETTINGS } from '../schemas/settings.js';

export function seedDatabase(db) {
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    const insertSetting = db.prepare(
      'INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)'
    );
    for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
      insertSetting.run(key, JSON.stringify(val), now);
    }

    const catCount = db.prepare('SELECT COUNT(*) AS cnt FROM categories').get().cnt;
    if (catCount === 0) {
      const insertCat = db.prepare(
        'INSERT INTO categories (name, sort_order, created_at) VALUES (?, ?, ?)'
      );
      const hotId = insertCat.run('热菜', 1, now).lastInsertRowid;
      const coldId = insertCat.run('凉菜', 2, now).lastInsertRowid;
      const soupId = insertCat.run('汤锅', 3, now).lastInsertRowid;
      const stapleId = insertCat.run('主食', 4, now).lastInsertRowid;
      const drinkId = insertCat.run('饮品甜点', 5, now).lastInsertRowid;

      const insertDish = db.prepare(
        `INSERT INTO dishes (
          category_id, name, description, ingredients_hint,
          thumb_url, image_url, count_mode, tags, spicy_level,
          base_gathering_count, is_available, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', '', ?, ?, ?, ?, 1, ?, ?, ?)`
      );

      const sampleDishes = [
        [
          hotId,
          '番茄慢炖牛腩',
          '牛腩小火炖至软烂，酸甜浓郁，适合配米饭',
          '牛腩 2 斤、大番茄 5 个、洋葱 1 个、姜蒜八角',
          'vote',
          ['招牌拿手', '下饭', '耗时炖煮'],
          '不辣',
          5,
          1,
        ],
        [
          hotId,
          '葱油蒸鲈鱼',
          '清蒸鲜嫩，热油激出葱姜香气',
          '鲜活鲈鱼 1 条、小葱 1 把、生姜、蒸鱼豉油',
          'vote',
          ['清淡', '招牌拿手'],
          '不辣',
          4,
          2,
        ],
        [
          hotId,
          '川味口水鸡',
          '嫩滑鸡腿肉配红油芝麻花椒汁',
          '琵琶鸡腿 4 只、花生碎、白芝麻、香菜、花椒油',
          'vote',
          ['下饭'],
          '微辣',
          3,
          3,
        ],
        [
          coldId,
          '话梅冰镇小番茄',
          '去皮浸泡一晚，酸甜解腻的开胃前菜',
          '千禧小番茄 2 盒、话梅 8 颗、冰糖、柠檬半个',
          'vote',
          ['清淡', '应季'],
          '冷盘',
          6,
          1,
        ],
        [
          soupId,
          '菌菇老母鸡汤',
          '松茸姬松茸文火慢煲，暖胃鲜香',
          '土鸡半只、干松茸、茶树菇、红枣枸杞',
          'vote',
          ['清淡', '耗时炖煮'],
          '不辣',
          4,
          1,
        ],
        [
          stapleId,
          '腊味煲仔饭',
          '广式腊肠与锅巴焦香，淋上秘制甜酱油',
          '丝苗米、广式腊肠 3 根、腊肉、上海青',
          'vote',
          ['招牌拿手', '下饭'],
          '不辣',
          3,
          1,
        ],
        [
          drinkId,
          '香料热红酒',
          '橙片肉桂丁香小火慢煮，按杯准备',
          '干红葡萄酒 2 瓶、甜橙 2 个、肉桂棒、丁香、冰糖',
          'portion',
          ['微醺', '应季'],
          '热饮',
          6,
          1,
        ],
        [
          drinkId,
          '桂花乌龙冷萃',
          '无酒精清香冷泡茶，提前 12 小时冷萃',
          '桂花乌龙茶包、纯净水 2L、冰块',
          'portion',
          ['清淡'],
          '冷饮',
          4,
          2,
        ],
      ];

      for (const d of sampleDishes) {
        insertDish.run(
          d[0],
          d[1],
          d[2],
          d[3],
          d[4],
          JSON.stringify(d[5]),
          d[6],
          d[7],
          d[8],
          now,
          now
        );
      }
    }

    const actCount = db.prepare('SELECT COUNT(*) AS cnt FROM activities').get().cnt;
    if (actCount === 0) {
      const insertAct = db.prepare(
        'INSERT INTO activities (title, description, is_enabled, sort_order, created_at) VALUES (?, ?, 1, ?, ?)'
      );
      insertAct.run('客厅投影看电影', '备好片单，吃饱窝在沙发慢慢看', 1, now);
      insertAct.run('轻松桌游与纸牌', '规则简单，新手也能很快上手', 2, now);
      insertAct.run('Switch 派对合作', '马力欧派对、胡闹厨房等多人游戏', 3, now);
      insertAct.run('阳台吹风聊聊天', '泡壶茶或小酌一杯，随意慢聊', 4, now);
    }

    const guideCount = db.prepare('SELECT COUNT(*) AS cnt FROM guide_items').get().cnt;
    if (guideCount === 0) {
      const insertGuide = db.prepare(
        `INSERT INTO guide_items (title, content, copyable, is_enabled, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?)`
      );
      insertGuide.run('停车指引', '小区南门可进地库，临停访客车位在 B1 层 A 区', 0, 1, now, now);
      insertGuide.run('门禁与楼层', '到达单元楼下后在门禁机输入房号呼叫即可开门', 0, 2, now, now);
      insertGuide.run('入户小提醒', '门口已备好拖鞋，无需自带酒水，人来就好', 0, 3, now, now);
    }

    const gatheringCount = db.prepare('SELECT COUNT(*) AS cnt FROM gatherings').get().cnt;
    if (gatheringCount === 0) {
      const localNow = new Date();
      const dateStr = `${localNow.getFullYear()}-${String(localNow.getMonth() + 1).padStart(2, '0')}-${String(localNow.getDate()).padStart(2, '0')}`;
      db.prepare(
        `INSERT INTO gatherings (
          issue_no, title, cover_url, event_date, event_time,
          announcement, invite_code, kitchen_status, kitchen_updated_at,
          status, is_default, guide_visibility, module_overrides, checked_state,
          created_at, updated_at
        ) VALUES (?, ?, '', ?, ?, ?, '', 'received', ?, 'active', 1, 'verified', '{}', '{}', ?, ?)`
      ).run(
        'Vol.01',
        '周末私房小聚',
        dateStr,
        '18:30',
        '欢迎来家里吃饭，提前选几道想吃的菜，方便我早起去菜场采买。',
        now,
        now,
        now
      );
    }
  });

  tx();
}
