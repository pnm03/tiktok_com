import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import { DB_PATH, PROFILES_DIR, ensureDataDirs } from './utils/paths.js';

ensureDataDirs();

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS proxies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'static',
    protocol TEXT NOT NULL DEFAULT 'http',
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    username TEXT DEFAULT '',
    password TEXT DEFAULT '',
    rotate_url TEXT DEFAULT '',
    rotate_wait_sec INTEGER DEFAULT 6,
    status TEXT DEFAULT 'unchecked',
    last_ip TEXT DEFAULT '',
    country TEXT DEFAULT '',
    latency_ms INTEGER DEFAULT NULL,
    last_checked_at TEXT DEFAULT NULL,
    last_rotated_at TEXT DEFAULT NULL,
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    username TEXT DEFAULT '',
    group_name TEXT DEFAULT 'Mặc định',
    proxy_id TEXT DEFAULT NULL REFERENCES proxies(id) ON DELETE SET NULL,
    profile_dir TEXT NOT NULL,
    status TEXT DEFAULT 'needs_login',
    avatar_color TEXT DEFAULT '#fe2c55',
    posts_count INTEGER DEFAULT 0,
    last_login_check TEXT DEFAULT NULL,
    last_post_at TEXT DEFAULT NULL,
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS music_tracks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT DEFAULT '',
    source TEXT NOT NULL DEFAULT 'local',
    file_path TEXT NOT NULL,
    preview_url TEXT DEFAULT '',
    artwork_url TEXT DEFAULT '',
    duration_sec REAL DEFAULT 0,
    tags TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS caption_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'Bán hàng',
    caption TEXT NOT NULL,
    hashtags TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    batch_id TEXT DEFAULT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    media_type TEXT NOT NULL,
    media_files TEXT NOT NULL,
    slideshow_config TEXT DEFAULT '{}',
    caption_raw TEXT DEFAULT '',
    caption_final TEXT DEFAULT '',
    hashtags TEXT DEFAULT '',
    music_mode TEXT DEFAULT 'none',
    music_config TEXT DEFAULT '{}',
    post_mode TEXT NOT NULL DEFAULT 'now',
    scheduled_at TEXT DEFAULT NULL,
    privacy TEXT DEFAULT 'public',
    allow_comment INTEGER DEFAULT 1,
    allow_duet INTEGER DEFAULT 1,
    allow_stitch INTEGER DEFAULT 1,
    anti_duplicate INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'queued',
    step TEXT DEFAULT '',
    progress INTEGER DEFAULT 0,
    rendered_file TEXT DEFAULT NULL,
    error_message TEXT DEFAULT NULL,
    screenshot_file TEXT DEFAULT NULL,
    tiktok_url TEXT DEFAULT NULL,
    logs TEXT DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    published_at TEXT DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS buff_orders (
    id TEXT PRIMARY KEY,
    post_id TEXT DEFAULT NULL,
    target_url TEXT NOT NULL,
    service_map_id INTEGER NOT NULL,
    service_name TEXT DEFAULT '',
    quantity INTEGER NOT NULL,
    unit_price REAL DEFAULT 0,
    total_price REAL DEFAULT 0,
    status TEXT DEFAULT 'pending',
    remote_order_id TEXT DEFAULT NULL,
    message TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS buff_schedules (
    id TEXT PRIMARY KEY,
    post_id TEXT DEFAULT NULL,
    account_id TEXT DEFAULT NULL,
    target_url TEXT DEFAULT '',
    caption_hint TEXT DEFAULT '',
    service_path TEXT NOT NULL,
    service_title TEXT DEFAULT '',
    service_map_id INTEGER NOT NULL,
    service_name TEXT DEFAULT '',
    quantity INTEGER NOT NULL,
    unit_price REAL DEFAULT 0,
    total_price REAL DEFAULT 0,
    scheduled_at TEXT NOT NULL,
    verify_public INTEGER DEFAULT 1,
    retry_count INTEGER DEFAULT 0,
    max_retries INTEGER DEFAULT 4,
    status TEXT NOT NULL DEFAULT 'scheduled',
    last_error TEXT DEFAULT '',
    order_id TEXT DEFAULT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    executed_at TEXT DEFAULT NULL
  );

  CREATE TABLE IF NOT EXISTS channel_videos (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    url TEXT NOT NULL,
    title TEXT DEFAULT '',
    thumb_url TEXT DEFAULT '',
    published_label TEXT DEFAULT '',
    privacy_label TEXT DEFAULT '',
    views_count INTEGER DEFAULT 0,
    likes_count INTEGER DEFAULT 0,
    comments_count INTEGER DEFAULT 0,
    synced_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_posts_status_scheduled ON posts(status, scheduled_at);
  CREATE INDEX IF NOT EXISTS idx_posts_account ON posts(account_id);
  CREATE INDEX IF NOT EXISTS idx_buff_orders_created ON buff_orders(created_at);
  CREATE INDEX IF NOT EXISTS idx_buff_schedules_due ON buff_schedules(status, scheduled_at);
  CREATE INDEX IF NOT EXISTS idx_channel_videos_account ON channel_videos(account_id, synced_at DESC);
`);

// Safe migrations for engagement columns on existing posts table & multi-service buff columns
for (const colSql of [
  'ALTER TABLE posts ADD COLUMN views_count INTEGER DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN likes_count INTEGER DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN comments_count INTEGER DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN stats_updated_at TEXT DEFAULT NULL',
  "ALTER TABLE posts ADD COLUMN buff_config TEXT DEFAULT '{}'",
  "ALTER TABLE buff_orders ADD COLUMN service_path TEXT DEFAULT ''",
  "ALTER TABLE buff_orders ADD COLUMN service_title TEXT DEFAULT ''",
]) {
  try {
    db.exec(colSql);
  } catch {
    // column already exists
  }
}

const DEFAULT_SETTINGS = {
  max_concurrency: '1',
  browser_channel: 'chrome',
  headless: 'false',
  upload_timeout_sec: '180',
  default_slideshow_sec: '3',
  default_music_volume: '0.35',
  default_original_volume: '1.0',
  auto_rotate_before_post: 'true',
  keep_rendered_files: 'true',
  buff_base_url: 'https://tanglike68.pro',
  buff_service_path: '/services/dich-vu-tiktok/tiktok-views-xu-huong',
  buff_headless: 'true',
  buff_delay_sec: '3',
  buff_auto_after_post: 'false',
  buff_close_after_order: 'false',
};

const insertSettingStmt = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
  insertSettingStmt.run(key, value);
}

// Migration 1 lần: mặc định giữ phiên buff & chạy ngầm (không bật cửa sổ Chrome khi đã đăng nhập)
if (!db.prepare("SELECT value FROM settings WHERE key = 'buff_keep_alive_migrated'").get()) {
  db.prepare("UPDATE settings SET value = 'false' WHERE key = 'buff_close_after_order'").run();
  insertSettingStmt.run('buff_keep_alive_migrated', new Date().toISOString());
}

if (!db.prepare("SELECT value FROM settings WHERE key = 'buff_headless_default_migrated'").get()) {
  db.prepare("UPDATE settings SET value = 'true' WHERE key = 'buff_headless'").run();
  insertSettingStmt.run('buff_headless_default_migrated', new Date().toISOString());
}

// Migration 1 lần: chuyển dịch vụ buff mặc định sang Tiktok Views Xu Hướng (vẫn giữ đầy đủ Like/Tim & dịch vụ khác để chọn nhanh)
if (!db.prepare("SELECT value FROM settings WHERE key = 'buff_default_xu_huong_migrated'").get()) {
  const curPath = db.prepare("SELECT value FROM settings WHERE key = 'buff_service_path'").get();
  if (!curPath || curPath.value === '/services/dich-vu-tiktok/tiktok-like-tim') {
    db.prepare("UPDATE settings SET value = '/services/dich-vu-tiktok/tiktok-views-xu-huong' WHERE key = 'buff_service_path'").run();
  }
  insertSettingStmt.run('buff_default_xu_huong_migrated', new Date().toISOString());
}

// Seed 3 starter Vietnamese e-commerce caption templates if empty
const templateCount = db.prepare('SELECT COUNT(*) as c FROM caption_templates').get().c;
if (templateCount === 0) {
  const now = new Date().toISOString();
  const seedTemplate = db.prepare(
    'INSERT INTO caption_templates (id, name, category, caption, hashtags, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  seedTemplate.run(
    crypto.randomUUID(),
    'Flash Sale chốt đơn',
    'Bán hàng',
    '{Deal hời hôm nay|Siêu sale giới hạn|Giá sốc trong ngày} 🔥 {Ai nhanh tay thì còn|Số lượng có hạn thôi nha cả nhà}!\nBấm ngay vào link bên dưới để {săn ưu đãi|đặt hàng kẻo hết} 👇',
    '#xuhuong #tiktokshop #review #dealhoi #muasam',
    now
  );
  seedTemplate.run(
    crypto.randomUUID(),
    'Review chân thực sản phẩm',
    'Review',
    '{Dùng thử rồi mới dám khen|Test thực tế em này quá đỉnh luôn} 😍\n{Thiết kế đẹp, dùng cực êm|Đáng tiền từng đồng luôn mọi người ơi}. Ai cần mình để thông tin chi tiết nhé!',
    '#reviewchanthat #hangtot #tiktokvietnam #fyp #xuhuong',
    now
  );
  seedTemplate.run(
    crypto.randomUUID(),
    'Ảnh sản phẩm + CTA nhắn tin',
    'Bán hàng',
    '{Hàng mới về nóng hổi|Mẫu hot trend vừa cập bến} ✨\n{Đủ màu đủ size cho cả nhà lựa chọn|Freeship toàn quốc hôm nay}. {Nhắn tin ngay|Bình luận bên dưới} để được tư vấn nhanh nhất nha 💬',
    '#thoitrang #sanphamhot #chotdon #xuhuongtiktok #viral',
    now
  );
}

// Recover any posts stuck in 'processing' from an unexpected shutdown
db.prepare(
  `UPDATE posts SET status = 'failed', error_message = 'Tiến trình bị ngắt do tắt máy chủ đột ngột. Bấm Chạy lại để tiếp tục.', updated_at = ? WHERE status IN ('processing', 'waiting_captcha')`
).run(new Date().toISOString());

// Recover any buff schedules interrupted mid-submission (avoid accidental double-spend on restart)
db.prepare(
  `UPDATE buff_schedules SET status = 'failed', last_error = 'Bị ngắt khi đang gửi đơn do tắt máy. Kiểm tra web buff rồi bấm Chạy ngay nếu chưa lên đơn.', updated_at = ? WHERE status = 'running'`
).run(new Date().toISOString());

db.prepare(
  `UPDATE accounts SET status = CASE WHEN last_post_at IS NOT NULL THEN 'ready' ELSE 'needs_login' END WHERE status = 'browser_open'`
).run();

const AVATAR_COLORS = ['#fe2c55', '#25f4ee', '#8b5cf6', '#f59e0b', '#10b981', '#ec4899', '#3b82f6'];

function parseJsonSafe(str, fallback) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function hydratePost(row) {
  if (!row) return null;
  return {
    ...row,
    media_files: parseJsonSafe(row.media_files, []),
    slideshow_config: parseJsonSafe(row.slideshow_config, {}),
    music_config: parseJsonSafe(row.music_config, {}),
    buff_config: parseJsonSafe(row.buff_config, {}),
    logs: parseJsonSafe(row.logs, []),
    allow_comment: Boolean(row.allow_comment),
    allow_duet: Boolean(row.allow_duet),
    allow_stitch: Boolean(row.allow_stitch),
    anti_duplicate: Boolean(row.anti_duplicate),
  };
}

function hydrateBuffSchedule(row) {
  if (!row) return null;
  return {
    ...row,
    verify_public: Boolean(row.verify_public),
  };
}

function normalizeCompareText(str) {
  return String(str || '')
    .normalize('NFC')
    .replace(/#\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getPostMatchKeys(post) {
  const candidates = [
    String(post.caption_final || '').split(/\r?\n/)[0],
    post.caption_final,
    String(post.caption_raw || '').split(/\r?\n/)[0],
    post.caption_raw,
    post.slideshow_config?.photoTitle,
    `${post.slideshow_config?.photoTitle || ''} ${post.caption_final || ''}`,
  ];
  const keys = [];
  const seen = new Set();
  for (const raw of candidates) {
    const norm = normalizeCompareText(raw);
    if (!norm) continue;
    for (const len of [28, 18, 12]) {
      const k = norm.slice(0, len).trim();
      if (k.length >= 8 && !seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
    }
  }
  return keys;
}

function extractItemIdFromUrl(url) {
  const m = String(url || '').match(/\/(?:video|photo)\/(\d+)/);
  return m ? m[1] : '';
}

function buildPostOrUrlFilter(options = {}, where = [], params = []) {
  const postId = String(options.postId || '').trim();
  const targetUrl = String(options.targetUrl || '').trim();
  const itemId = extractItemIdFromUrl(targetUrl);
  if (postId && targetUrl) {
    if (itemId) {
      where.push('(post_id = ? OR target_url LIKE ?)');
      params.push(postId, `%/${itemId}%`);
    } else {
      where.push('(post_id = ? OR target_url = ?)');
      params.push(postId, targetUrl);
    }
  } else if (postId) {
    where.push('post_id = ?');
    params.push(postId);
  } else if (targetUrl) {
    if (itemId) {
      where.push('target_url LIKE ?');
      params.push(`%/${itemId}%`);
    } else {
      where.push('target_url = ?');
      params.push(targetUrl);
    }
  }
}

export const dbApi = {
  raw: db,

  doesTitleMatchPost(post, liveTitle) {
    if (!post) return true;
    const keys = getPostMatchKeys(post);
    if (keys.length === 0) return true;
    const normLive = normalizeCompareText(liveTitle || '');
    if (!normLive) return true;
    return keys.some((k) => normLive.includes(k) || k.includes(normLive.slice(0, 12)));
  },

  // Buff (web tang like / view xu huong)
  listBuffOrders(limit = 50, options = {}) {
    const lim = Math.max(1, Math.min(500, Number(limit) || 50));
    const offset = Math.max(0, Number(options.offset) || 0);
    const status = ['success', 'failed', 'pending'].includes(options.status) ? options.status : '';
    const q = String(options.q || '').trim();
    const servicePath = String(options.servicePath || '').trim();
    const where = [];
    const params = [];
    if (status) {
      where.push('status = ?');
      params.push(status);
    }
    if (servicePath) {
      where.push('service_path = ?');
      params.push(servicePath);
    }
    buildPostOrUrlFilter(options, where, params);
    if (q) {
      where.push("(target_url LIKE ? OR service_name LIKE ? OR IFNULL(service_title, '') LIKE ? OR IFNULL(remote_order_id, '') LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    params.push(lim, offset);
    return db
      .prepare(`SELECT * FROM buff_orders ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(...params);
  },
  countBuffOrders(options = {}) {
    const status = ['success', 'failed', 'pending'].includes(options.status) ? options.status : '';
    const q = String(options.q || '').trim();
    const servicePath = String(options.servicePath || '').trim();
    const where = [];
    const params = [];
    if (status) {
      where.push('status = ?');
      params.push(status);
    }
    if (servicePath) {
      where.push('service_path = ?');
      params.push(servicePath);
    }
    buildPostOrUrlFilter(options, where, params);
    if (q) {
      where.push("(target_url LIKE ? OR service_name LIKE ? OR IFNULL(service_title, '') LIKE ? OR IFNULL(remote_order_id, '') LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return db.prepare(`SELECT COUNT(*) AS c FROM buff_orders ${clause}`).get(...params).c;
  },
  getBuffOrder(id) {
    return db.prepare('SELECT * FROM buff_orders WHERE id = ?').get(id) || null;
  },
  createBuffOrder(data) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO buff_orders
        (id, post_id, target_url, service_map_id, service_name, service_path, service_title, quantity, unit_price, total_price, status, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      data.post_id || null,
      data.target_url,
      Number(data.service_map_id),
      data.service_name || '',
      data.service_path || '',
      data.service_title || '',
      Number(data.quantity),
      Number(data.unit_price) || 0,
      Number(data.total_price) || 0,
      data.status || 'pending',
      data.message || '',
      now
    );
    return this.getBuffOrder(id);
  },
  updateBuffOrder(id, patch = {}) {
    const existing = this.getBuffOrder(id);
    if (!existing) return null;
    const fields = ['status', 'remote_order_id', 'message', 'total_price', 'unit_price'];
    const sets = [];
    const values = [];
    for (const f of fields) {
      if (patch[f] !== undefined) {
        sets.push(`${f} = ?`);
        values.push(patch[f]);
      }
    }
    if (sets.length > 0) {
      values.push(id);
      db.prepare(`UPDATE buff_orders SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    }
    return this.getBuffOrder(id);
  },
  buffOrderStats() {
    return db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) AS success,
           SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
           SUM(CASE WHEN status = 'success' THEN total_price ELSE 0 END) AS spent
         FROM buff_orders`
      )
      .get();
  },

  // Buff Schedules (hẹn giờ buff / tự động buff sau khi đăng bài)
  listBuffSchedules(limit = 100, options = {}) {
    const lim = Math.max(1, Math.min(300, Number(limit) || 100));
    const status = String(options.status || '').trim();
    const where = [];
    const params = [];
    if (status && status !== 'all') {
      where.push('status = ?');
      params.push(status);
    }
    buildPostOrUrlFilter(options, where, params);
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    params.push(lim);
    return db
      .prepare(
        `SELECT * FROM buff_schedules ${clause}
         ORDER BY CASE WHEN status IN ('running', 'scheduled') THEN 0 ELSE 1 END ASC,
                  scheduled_at ASC,
                  created_at DESC
         LIMIT ?`
      )
      .all(...params)
      .map(hydrateBuffSchedule);
  },
  getBuffSchedule(id) {
    if (!id) return null;
    return hydrateBuffSchedule(db.prepare('SELECT * FROM buff_schedules WHERE id = ?').get(id) || null);
  },
  getDueBuffSchedules(limit = 10) {
    const now = new Date().toISOString();
    return db
      .prepare(
        `SELECT * FROM buff_schedules
         WHERE status = 'scheduled' AND scheduled_at <= ?
         ORDER BY scheduled_at ASC
         LIMIT ?`
      )
      .all(now, Math.max(1, Math.min(50, Number(limit) || 10)))
      .map(hydrateBuffSchedule);
  },
  createBuffSchedule(data) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO buff_schedules (
        id, post_id, account_id, target_url, caption_hint,
        service_path, service_title, service_map_id, service_name,
        quantity, unit_price, total_price, scheduled_at,
        verify_public, retry_count, max_retries, status, last_error,
        order_id, created_at, updated_at, executed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'scheduled', '', NULL, ?, ?, NULL)`
    ).run(
      id,
      data.post_id || null,
      data.account_id || null,
      data.target_url || '',
      data.caption_hint || '',
      data.service_path || '/services/dich-vu-tiktok/tiktok-views-xu-huong',
      data.service_title || '',
      Number(data.service_map_id),
      data.service_name || '',
      Number(data.quantity),
      Number(data.unit_price) || 0,
      Number(data.total_price) || 0,
      data.scheduled_at,
      data.verify_public === false ? 0 : 1,
      Math.max(0, Math.min(12, Number(data.max_retries ?? 4))),
      now,
      now
    );
    return this.getBuffSchedule(id);
  },
  updateBuffSchedule(id, patch = {}) {
    const existing = this.getBuffSchedule(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const allowed = [
      'target_url', 'service_path', 'service_title', 'service_map_id', 'service_name',
      'quantity', 'unit_price', 'total_price', 'scheduled_at', 'verify_public',
      'retry_count', 'max_retries', 'status', 'last_error', 'order_id', 'executed_at',
    ];
    const sets = ['updated_at = ?'];
    const values = [now];
    for (const f of allowed) {
      if (patch[f] !== undefined) {
        sets.push(`${f} = ?`);
        values.push(f === 'verify_public' ? (patch[f] ? 1 : 0) : patch[f]);
      }
    }
    values.push(id);
    db.prepare(`UPDATE buff_schedules SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    return this.getBuffSchedule(id);
  },
  deleteBuffSchedule(id) {
    const res = db.prepare('DELETE FROM buff_schedules WHERE id = ?').run(id);
    return res.changes > 0;
  },

  // Settings
  getSettings() {
    const rows = db.prepare('SELECT key, value FROM settings').all();
    const map = { ...DEFAULT_SETTINGS };
    for (const r of rows) map[r.key] = r.value;
    return map;
  },
  updateSettings(patch = {}) {
    const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined && v !== null) {
        stmt.run(k, String(v));
      }
    }
    return this.getSettings();
  },

  // Proxies
  listProxies() {
    return db
      .prepare(
        `SELECT p.*, (SELECT COUNT(*) FROM accounts a WHERE a.proxy_id = p.id) AS account_count
         FROM proxies p ORDER BY p.created_at DESC`
      )
      .all();
  },
  getProxy(id) {
    if (!id) return null;
    return db.prepare('SELECT * FROM proxies WHERE id = ?').get(id) || null;
  },
  createProxy(data) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO proxies (id, name, type, protocol, host, port, username, password, rotate_url, rotate_wait_sec, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      data.name || `${data.host}:${data.port}`,
      data.type === 'rotating' ? 'rotating' : 'static',
      data.protocol || 'http',
      data.host.trim(),
      Number(data.port),
      data.username || '',
      data.password || '',
      data.rotate_url || '',
      Number(data.rotate_wait_sec ?? 6),
      data.notes || '',
      now
    );
    return this.getProxy(id);
  },
  updateProxy(id, patch) {
    const existing = this.getProxy(id);
    if (!existing) return null;
    const fields = [
      'name', 'type', 'protocol', 'host', 'port', 'username', 'password',
      'rotate_url', 'rotate_wait_sec', 'status', 'last_ip', 'country',
      'latency_ms', 'last_checked_at', 'last_rotated_at', 'notes',
    ];
    const sets = [];
    const values = [];
    for (const f of fields) {
      if (patch[f] !== undefined) {
        sets.push(`${f} = ?`);
        values.push(patch[f]);
      }
    }
    if (sets.length > 0) {
      values.push(id);
      db.prepare(`UPDATE proxies SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    }
    return this.getProxy(id);
  },
  deleteProxy(id) {
    const res = db.prepare('DELETE FROM proxies WHERE id = ?').run(id);
    return res.changes > 0;
  },

  // Accounts
  listAccounts() {
    return db
      .prepare(
        `SELECT a.*,
                p.name AS proxy_name,
                p.type AS proxy_type,
                p.protocol AS proxy_protocol,
                p.host AS proxy_host,
                p.port AS proxy_port,
                p.status AS proxy_status,
                p.last_ip AS proxy_ip,
                p.country AS proxy_country
         FROM accounts a
         LEFT JOIN proxies p ON a.proxy_id = p.id
         ORDER BY a.created_at DESC`
      )
      .all();
  },
  getAccount(id) {
    if (!id) return null;
    return (
      db
        .prepare(
          `SELECT a.*,
                  p.name AS proxy_name,
                  p.type AS proxy_type,
                  p.protocol AS proxy_protocol,
                  p.host AS proxy_host,
                  p.port AS proxy_port,
                  p.status AS proxy_status,
                  p.last_ip AS proxy_ip,
                  p.country AS proxy_country
           FROM accounts a
           LEFT JOIN proxies p ON a.proxy_id = p.id
           WHERE a.id = ?`
        )
        .get(id) || null
    );
  },
  createAccount(data) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const profileDir = path.join(PROFILES_DIR, id);
    const color = data.avatar_color || AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    db.prepare(
      `INSERT INTO accounts (id, name, username, group_name, proxy_id, profile_dir, status, avatar_color, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'needs_login', ?, ?, ?)`
    ).run(
      id,
      data.name.trim(),
      (data.username || '').replace(/^@/, '').trim(),
      (data.group_name || 'Mặc định').trim(),
      data.proxy_id || null,
      profileDir,
      color,
      data.notes || '',
      now
    );
    return this.getAccount(id);
  },
  updateAccount(id, patch) {
    const existing = this.getAccount(id);
    if (!existing) return null;
    const fields = [
      'name', 'username', 'group_name', 'proxy_id', 'status',
      'avatar_color', 'posts_count', 'last_login_check', 'last_post_at', 'notes',
    ];
    const sets = [];
    const values = [];
    for (const f of fields) {
      if (patch[f] !== undefined) {
        sets.push(`${f} = ?`);
        values.push(patch[f] === '' && f === 'proxy_id' ? null : patch[f]);
      }
    }
    if (sets.length > 0) {
      values.push(id);
      db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    }
    return this.getAccount(id);
  },
  deleteAccount(id) {
    const res = db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    return res.changes > 0;
  },

  // Music Tracks
  listMusic() {
    return db.prepare('SELECT * FROM music_tracks ORDER BY created_at DESC').all();
  },
  getMusic(id) {
    if (!id) return null;
    return db.prepare('SELECT * FROM music_tracks WHERE id = ?').get(id) || null;
  },
  createMusic(data) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO music_tracks (id, title, artist, source, file_path, preview_url, artwork_url, duration_sec, tags, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      data.title || 'Không tên',
      data.artist || '',
      data.source || 'local',
      data.file_path,
      data.preview_url || '',
      data.artwork_url || '',
      Number(data.duration_sec || 0),
      data.tags || '',
      now
    );
    return this.getMusic(id);
  },
  deleteMusic(id) {
    const res = db.prepare('DELETE FROM music_tracks WHERE id = ?').run(id);
    return res.changes > 0;
  },

  // Caption Templates
  listTemplates() {
    return db.prepare('SELECT * FROM caption_templates ORDER BY created_at DESC').all();
  },
  createTemplate(data) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO caption_templates (id, name, category, caption, hashtags, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, data.name.trim(), data.category || 'Bán hàng', data.caption || '', data.hashtags || '', now);
    return db.prepare('SELECT * FROM caption_templates WHERE id = ?').get(id);
  },
  updateTemplate(id, data) {
    db.prepare(
      `UPDATE caption_templates SET name = ?, category = ?, caption = ?, hashtags = ? WHERE id = ?`
    ).run(data.name.trim(), data.category || 'Bán hàng', data.caption || '', data.hashtags || '', id);
    return db.prepare('SELECT * FROM caption_templates WHERE id = ?').get(id) || null;
  },
  deleteTemplate(id) {
    const res = db.prepare('DELETE FROM caption_templates WHERE id = ?').run(id);
    return res.changes > 0;
  },

  // Posts
  listPosts({ status, accountId, limit = 200 } = {}) {
    const where = [];
    const params = [];
    if (status && status !== 'all') {
      where.push('p.status = ?');
      params.push(status);
    }
    if (accountId && accountId !== 'all') {
      where.push('p.account_id = ?');
      params.push(accountId);
    }
    const sql = `
      SELECT p.*, a.name AS account_name, a.username AS account_username, a.avatar_color AS account_color
      FROM posts p
      LEFT JOIN accounts a ON p.account_id = a.id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY p.created_at DESC
      LIMIT ?
    `;
    params.push(Number(limit));
    return db.prepare(sql).all(...params).map(hydratePost);
  },
  getPost(id) {
    if (!id) return null;
    const row = db
      .prepare(
        `SELECT p.*, a.name AS account_name, a.username AS account_username, a.avatar_color AS account_color
         FROM posts p
         LEFT JOIN accounts a ON p.account_id = a.id
         WHERE p.id = ?`
      )
      .get(id);
    return hydratePost(row);
  },
  createPost(data) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const initialStatus =
      data.post_mode === 'local_schedule' && data.scheduled_at && new Date(data.scheduled_at).getTime() > Date.now()
        ? 'scheduled'
        : 'queued';

    db.prepare(
      `INSERT INTO posts (
        id, batch_id, account_id, media_type, media_files, slideshow_config,
        caption_raw, caption_final, hashtags, music_mode, music_config, buff_config,
        post_mode, scheduled_at, privacy, allow_comment, allow_duet, allow_stitch,
        anti_duplicate, status, step, progress, logs, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    ).run(
      id,
      data.batch_id || null,
      data.account_id,
      data.media_type,
      JSON.stringify(data.media_files || []),
      JSON.stringify(data.slideshow_config || {}),
      data.caption_raw || '',
      data.caption_final || '',
      data.hashtags || '',
      data.music_mode || 'none',
      JSON.stringify(data.music_config || {}),
      JSON.stringify(data.buff_config || {}),
      data.post_mode || 'now',
      data.scheduled_at || null,
      data.privacy || 'public',
      data.allow_comment === false ? 0 : 1,
      data.allow_duet === false ? 0 : 1,
      data.allow_stitch === false ? 0 : 1,
      data.anti_duplicate ? 1 : 0,
      initialStatus,
      initialStatus === 'scheduled' ? 'Đã lên lịch chờ tới giờ' : 'Đang chờ xử lý trong hàng đợi',
      JSON.stringify([{ time: now, level: 'info', message: 'Đã tạo tác vụ đăng bài' }]),
      now,
      now
    );
    return this.getPost(id);
  },
  updatePost(id, patch) {
    const existing = this.getPost(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const jsonFields = new Set(['media_files', 'slideshow_config', 'music_config', 'buff_config', 'logs']);
    const allowed = [
      'caption_final', 'status', 'step', 'progress', 'rendered_file',
      'error_message', 'screenshot_file', 'tiktok_url', 'logs',
      'scheduled_at', 'published_at', 'post_mode', 'buff_config',
      'views_count', 'likes_count', 'comments_count', 'stats_updated_at',
    ];
    const sets = ['updated_at = ?'];
    const values = [now];
    for (const f of allowed) {
      if (patch[f] !== undefined) {
        sets.push(`${f} = ?`);
        values.push(jsonFields.has(f) ? JSON.stringify(patch[f]) : patch[f]);
      }
    }
    values.push(id);
    db.prepare(`UPDATE posts SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    return this.getPost(id);
  },
  appendPostLog(id, message, level = 'info', extraPatch = {}) {
    const existing = this.getPost(id);
    if (!existing) return null;
    const logs = Array.isArray(existing.logs) ? existing.logs : [];
    logs.push({ time: new Date().toISOString(), level, message });
    return this.updatePost(id, { ...extraPatch, logs: logs.slice(-80) });
  },
  deletePost(id) {
    const res = db.prepare('DELETE FROM posts WHERE id = ?').run(id);
    return res.changes > 0;
  },
  getDueScheduledPosts() {
    const now = new Date().toISOString();
    return db
      .prepare(
        `SELECT * FROM posts
         WHERE status = 'scheduled' AND post_mode = 'local_schedule' AND scheduled_at IS NOT NULL AND scheduled_at <= ?
         ORDER BY scheduled_at ASC`
      )
      .all(now)
      .map(hydratePost);
  },
  getQueuedPosts(limit = 10) {
    return db
      .prepare(`SELECT * FROM posts WHERE status = 'queued' ORDER BY created_at ASC LIMIT ?`)
      .all(limit)
      .map(hydratePost);
  },

  // Channel Videos & Engagement Stats (Views / Likes / Comments)
  getKnownAccountItemIds(accountId) {
    const ids = new Set();
    if (!accountId) return ids;
    const cvRows = db.prepare('SELECT item_id FROM channel_videos WHERE account_id = ?').all(accountId);
    for (const r of cvRows) {
      if (r.item_id) ids.add(String(r.item_id));
    }
    const postRows = db
      .prepare("SELECT tiktok_url FROM posts WHERE account_id = ? AND tiktok_url IS NOT NULL AND tiktok_url != ''")
      .all(accountId);
    for (const r of postRows) {
      const id = extractItemIdFromUrl(r.tiktok_url);
      if (id) ids.add(id);
    }
    return ids;
  },

  upsertChannelVideos(accountId, items = []) {
    const now = new Date().toISOString();
    const upsertStmt = db.prepare(`
      INSERT INTO channel_videos (
        id, account_id, item_id, url, title, thumb_url, published_label, privacy_label,
        views_count, likes_count, comments_count, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        url = excluded.url,
        title = CASE WHEN excluded.title != '' THEN excluded.title ELSE channel_videos.title END,
        thumb_url = CASE WHEN excluded.thumb_url != '' THEN excluded.thumb_url ELSE channel_videos.thumb_url END,
        published_label = CASE WHEN excluded.published_label != '' THEN excluded.published_label ELSE channel_videos.published_label END,
        privacy_label = CASE WHEN excluded.privacy_label != '' THEN excluded.privacy_label ELSE channel_videos.privacy_label END,
        views_count = excluded.views_count,
        likes_count = excluded.likes_count,
        comments_count = excluded.comments_count,
        synced_at = excluded.synced_at
    `);

    const updatePostStatsStmt = db.prepare(`
      UPDATE posts
      SET views_count = ?, likes_count = ?, comments_count = ?, stats_updated_at = ?
      WHERE account_id = ? AND tiktok_url LIKE ?
    `);

    const byItemId = new Map();
    for (const it of items) {
      if (!it.itemId) continue;
      const itemId = String(it.itemId);
      const rowId = `${accountId}_${itemId}`;
      const views = Number(it.viewsCount || 0);
      const likes = Number(it.likesCount || 0);
      const comments = Number(it.commentsCount || 0);
      upsertStmt.run(
        rowId,
        accountId,
        itemId,
        it.url || '',
        it.title || '',
        it.thumbUrl || '',
        it.publishedLabel || '',
        it.privacyLabel || '',
        views,
        likes,
        comments,
        now
      );
      byItemId.set(itemId, { ...it, itemId, viewsCount: views, likesCount: likes, commentsCount: comments });
    }

    // Tự động khớp lại link cho bài đăng bị thiếu link hoặc bị lệch link bài cũ
    this.repairPostLinksForAccount(accountId);

    for (const it of byItemId.values()) {
      updatePostStatsStmt.run(it.viewsCount, it.likesCount, it.commentsCount, now, accountId, `%/${it.itemId}%`);
    }

    return this.listChannelVideos({ accountId });
  },

  repairPostLinksForAccount(accountId) {
    if (!accountId) return 0;
    const now = new Date().toISOString();
    const allSynced = db
      .prepare(
        `SELECT item_id, url, title, views_count, likes_count, comments_count
         FROM channel_videos
         WHERE account_id = ? AND url IS NOT NULL AND url != ''
         ORDER BY LENGTH(item_id) DESC, item_id DESC
         LIMIT 100`
      )
      .all(accountId)
      .map((r) => ({
        itemId: String(r.item_id),
        url: r.url,
        title: r.title || '',
        titleNorm: normalizeCompareText(r.title || ''),
        viewsCount: Number(r.views_count || 0),
        likesCount: Number(r.likes_count || 0),
        commentsCount: Number(r.comments_count || 0),
      }));

    if (allSynced.length === 0) return 0;
    const byItemId = new Map(allSynced.map((it) => [it.itemId, it]));

    const completedPosts = db
      .prepare(
        `SELECT id, tiktok_url, caption_final, caption_raw, slideshow_config, created_at
         FROM posts
         WHERE account_id = ? AND status = 'completed' AND post_mode != 'draft'
         ORDER BY COALESCE(published_at, created_at) DESC, rowid DESC
         LIMIT 60`
      )
      .all(accountId)
      .map((r) => ({ ...r, slideshow_config: parseJsonSafe(r.slideshow_config, {}) }));

    const fixPostStmt = db.prepare(
      `UPDATE posts
       SET tiktok_url = ?, views_count = ?, likes_count = ?, comments_count = ?, stats_updated_at = ?, updated_at = ?
       WHERE id = ?`
    );
    const fixSchedUrlStmt = db.prepare(
      "UPDATE buff_schedules SET target_url = ?, updated_at = ? WHERE post_id = ? AND status = 'scheduled'"
    );

    const usedItemIds = new Set();
    let fixedCount = 0;

    // Pass 1: Chỉ giữ nguyên những bài đã khớp đúng tiêu đề VÀ là duy nhất (hoặc không có bài mới hơn trùng tiêu đề đang bị bỏ trống)
    const needsRepair = [];
    for (const p of completedPosts) {
      const keys = getPostMatchKeys(p);
      const currentId = extractItemIdFromUrl(p.tiktok_url);
      const currentItem = currentId ? byItemId.get(currentId) : null;
      const currentMatches =
        currentItem && keys.length > 0 && keys.some((k) => currentItem.titleNorm.includes(k));
      const sameTitleMatches =
        currentMatches && keys[0] ? allSynced.filter((it) => it.titleNorm.includes(keys[0])) : [];

      if (currentMatches && sameTitleMatches.length === 1 && !usedItemIds.has(currentId)) {
        usedItemIds.add(currentId);
      } else if (keys.length > 0) {
        needsRepair.push({ post: p, keys, currentId });
      }
    }

    // Pass 2: Khớp các bài bị thiếu link / bị trỏ nhầm bài cũ (ưu tiên bài mới nhất trước, khớp key dài nhất trước)
    for (const { post: p, keys, currentId } of needsRepair) {
      let chosen = null;
      for (const k of keys) {
        const matches = allSynced.filter((it) => it.titleNorm.includes(k));
        if (matches.length === 0) continue;
        const unused = matches.filter((it) => !usedItemIds.has(it.itemId));
        if (unused.length === 1) {
          chosen = unused[0];
          break;
        }
        if (unused.length > 1) {
          // Nhiều bài cùng tiêu đề: chọn bài mới nhất chưa được gán (vì completedPosts cũng đang duyệt từ mới nhất)
          chosen = unused[0];
          break;
        }
        if (matches.length === 1) {
          chosen = matches[0];
          break;
        }
      }

      if (chosen && chosen.url) {
        usedItemIds.add(chosen.itemId);
        if (chosen.itemId !== currentId || p.tiktok_url !== chosen.url) {
          fixPostStmt.run(
            chosen.url,
            chosen.viewsCount,
            chosen.likesCount,
            chosen.commentsCount,
            now,
            now,
            p.id
          );
          fixSchedUrlStmt.run(chosen.url, now, p.id);
          fixedCount += 1;
        }
      }
    }

    return fixedCount;
  },

  listChannelVideos({ accountId, limit = 50 } = {}) {
    const hasFilter = accountId && accountId !== 'all';
    const sql = `
      SELECT cv.*, a.name AS account_name, a.username AS account_username, a.avatar_color AS account_color
      FROM channel_videos cv
      LEFT JOIN accounts a ON cv.account_id = a.id
      ${hasFilter ? 'WHERE cv.account_id = ?' : ''}
      ORDER BY LENGTH(cv.item_id) DESC, cv.item_id DESC
      LIMIT ?
    `;
    const rows = hasFilter
      ? db.prepare(sql).all(accountId, Number(limit))
      : db.prepare(sql).all(Number(limit));
    return rows;
  },

  getEngagementSummary({ accountId } = {}) {
    const items = this.listChannelVideos({ accountId, limit: 100 });
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let lastSyncedAt = null;
    for (const r of items) {
      totalViews += Number(r.views_count || 0);
      totalLikes += Number(r.likes_count || 0);
      totalComments += Number(r.comments_count || 0);
      if (!lastSyncedAt || (r.synced_at && r.synced_at > lastSyncedAt)) {
        lastSyncedAt = r.synced_at;
      }
    }
    return {
      summary: {
        videosCount: items.length,
        totalViews,
        totalLikes,
        totalComments,
        lastSyncedAt,
      },
      items,
    };
  },

  // Dashboard metrics
  getDashboardStats() {
    const accountsTotal = db.prepare('SELECT COUNT(*) as c FROM accounts').get().c;
    const accountsReady = db.prepare(`SELECT COUNT(*) as c FROM accounts WHERE status = 'ready'`).get().c;
    const proxiesTotal = db.prepare('SELECT COUNT(*) as c FROM proxies').get().c;
    const proxiesLive = db.prepare(`SELECT COUNT(*) as c FROM proxies WHERE status = 'live'`).get().c;
    const postsCompleted = db.prepare(`SELECT COUNT(*) as c FROM posts WHERE status = 'completed'`).get().c;
    const postsPending = db.prepare(`SELECT COUNT(*) as c FROM posts WHERE status IN ('queued', 'scheduled', 'processing', 'waiting_captcha')`).get().c;
    const postsFailed = db.prepare(`SELECT COUNT(*) as c FROM posts WHERE status = 'failed'`).get().c;
    const musicTotal = db.prepare('SELECT COUNT(*) as c FROM music_tracks').get().c;

    const upcoming = db
      .prepare(
        `SELECT p.*, a.name AS account_name, a.username AS account_username, a.avatar_color AS account_color
         FROM posts p
         LEFT JOIN accounts a ON p.account_id = a.id
         WHERE p.status IN ('scheduled', 'queued', 'processing', 'waiting_captcha')
         ORDER BY COALESCE(p.scheduled_at, p.created_at) ASC
         LIMIT 8`
      )
      .all()
      .map(hydratePost);

    const recent = db
      .prepare(
        `SELECT p.*, a.name AS account_name, a.username AS account_username, a.avatar_color AS account_color
         FROM posts p
         LEFT JOIN accounts a ON p.account_id = a.id
         ORDER BY p.updated_at DESC
         LIMIT 8`
      )
      .all()
      .map(hydratePost);

    return {
      counts: {
        accountsTotal,
        accountsReady,
        proxiesTotal,
        proxiesLive,
        postsCompleted,
        postsPending,
        postsFailed,
        musicTotal,
      },
      upcoming,
      recent,
    };
  },
};

// Tự động kiểm tra & khớp lại link các bài đăng bị lệch ngay khi khởi động server
try {
  const accIds = db.prepare('SELECT DISTINCT account_id FROM channel_videos').all();
  let totalFixed = 0;
  for (const r of accIds) {
    if (r.account_id) totalFixed += dbApi.repairPostLinksForAccount(r.account_id);
  }
  if (totalFixed > 0) {
    console.log(`[LinkRepair] Đã tự động khớp lại đúng link cho ${totalFixed} bài đăng.`);
  }
} catch {
  // ignore startup repair error
}
