import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { dbApi } from '../db.js';
import { BUFF_DIR, ensureDataDirs } from '../utils/paths.js';
import { eventBus } from './events.js';
import { syncAccountEngagement } from './tiktok.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const DEFAULT_BUFF_SERVICE_PATH = '/services/dich-vu-tiktok/tiktok-views-xu-huong';

export const TIKTOK_SERVICE_PRESETS = [
  {
    id: 58,
    slug: 'tiktok-views-xu-huong',
    path: '/services/dich-vu-tiktok/tiktok-views-xu-huong',
    name: 'Tiktok Views Xu Hướng',
    shortLabel: 'Views Xu Hướng',
    featured: true,
  },
  {
    id: 55,
    slug: 'tiktok-like-tim',
    path: '/services/dich-vu-tiktok/tiktok-like-tim',
    name: 'Tiktok Like, Tim',
    shortLabel: 'Like, Tim',
    featured: false,
  },
  {
    id: 57,
    slug: 'tiktok-views',
    path: '/services/dich-vu-tiktok/tiktok-views',
    name: 'Tiktok Views',
    shortLabel: 'Views thường',
    featured: false,
  },
  {
    id: 56,
    slug: 'tiktok-follower',
    path: '/services/dich-vu-tiktok/tiktok-follower',
    name: 'Tiktok Follower',
    shortLabel: 'Follower',
    featured: false,
  },
  {
    id: 61,
    slug: 'tiktok-yeu-thich-save',
    path: '/services/dich-vu-tiktok/tiktok-yeu-thich-save',
    name: 'Tiktok Yêu Thích (Save)',
    shortLabel: 'Yêu Thích (Save)',
    featured: false,
  },
  {
    id: 62,
    slug: 'tiktok-share',
    path: '/services/dich-vu-tiktok/tiktok-share',
    name: 'Tiktok Share',
    shortLabel: 'Share',
    featured: false,
  },
  {
    id: 59,
    slug: 'tiktok-views-co-the-bat-kiem-tien',
    path: '/services/dich-vu-tiktok/tiktok-views-co-the-bat-kiem-tien',
    name: 'Tiktok Views Bật Kiếm Tiền',
    shortLabel: 'Views Bật KT',
    featured: false,
  },
];

// Một trình duyệt duy nhất, dùng profile riêng để giữ phiên đăng nhập web buff.
let context = null;
let page = null;
let launchPromise = null;
let contextIsHeadless = true;
let loginWindowOpen = false;
let manuallyClosed = false;
let lastError = '';
// Cache bảng giá theo từng servicePath để chuyển giữa Views Xu Hướng / Like / Views... cực nhanh.
const configCache = new Map();
let cachedAvailableServices = [...TIKTOK_SERVICE_PRESETS];

function hasSavedProfile() {
  try {
    return fs.existsSync(BUFF_DIR) && fs.readdirSync(BUFF_DIR).length > 0;
  } catch {
    return false;
  }
}

function isHeadlessPreferred() {
  return String(getSettings().buff_headless ?? 'true') !== 'false';
}

async function closeContextInternal() {
  if (!context) {
    page = null;
    loginWindowOpen = false;
    return false;
  }
  const ctx = context;
  context = null;
  page = null;
  loginWindowOpen = false;
  await ctx.close().catch(() => {});
  return true;
}

// Mọi thao tác buff đi qua hàng đợi để không bắn 2 đơn cùng lúc lên một session.
let opQueue = Promise.resolve();
function enqueue(fn) {
  const run = opQueue.then(fn);
  opQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function getSettings() {
  return dbApi.getSettings();
}

export function getBaseUrl() {
  const raw = String(getSettings().buff_base_url || 'https://tanglike68.pro').trim();
  return raw.replace(/\/+$/, '') || 'https://tanglike68.pro';
}

export function normalizeServicePath(rawPath) {
  const raw = String(rawPath || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      return (u.pathname + (u.search || '')).replace(/\/+$/, '') || '/';
    } catch {
      return '';
    }
  }
  const prefixed = raw.startsWith('/') ? raw : `/${raw}`;
  return prefixed.replace(/\/+$/, '') || '/';
}

export function getServicePath() {
  const normalized = normalizeServicePath(getSettings().buff_service_path);
  return normalized || DEFAULT_BUFF_SERVICE_PATH;
}

export function getAvailableServices() {
  return cachedAvailableServices;
}

// Trình duyệt có còn sống thật không (người dùng tự tắt cửa sổ, Chrome crash...)
function contextAlive() {
  if (!context) return false;
  try {
    const browser = typeof context.browser === 'function' ? context.browser() : null;
    if (browser && typeof browser.isConnected === 'function' && !browser.isConnected()) {
      context = null;
      page = null;
      configCache.clear();
      return false;
    }
    return true;
  } catch {
    context = null;
    page = null;
    configCache.clear();
    return false;
  }
}

export function isBrowserOpen() {
  return contextAlive();
}

// Tự đóng Chrome sau khi đặt đơn xong — CHỈ khi người dùng bật trong Cấu hình.
// Mặc định TẮT: giữ trình duyệt sống để đặt đơn tiếp mà không phải đăng nhập lại.
let autoCloseTimer = null;

export function isAutoCloseAfterOrderEnabled() {
  const raw = getSettings().buff_close_after_order;
  return raw === undefined || raw === null ? false : String(raw) === 'true';
}

export function cancelAutoClose() {
  if (autoCloseTimer) {
    clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
    return true;
  }
  return false;
}

export function scheduleAutoClose(delayMs = 1200) {
  if (!isAutoCloseAfterOrderEnabled()) return false;
  if (!contextAlive()) return false;
  cancelAutoClose();
  const wait = Math.max(200, Math.min(15000, Number(delayMs) || 1200));
  autoCloseTimer = setTimeout(() => {
    autoCloseTimer = null;
    closeBrowser()
      .then(() => {
        eventBus.broadcast('buff:status', { browserOpen: false, autoClosed: true });
      })
      .catch(() => {});
  }, wait);
  if (typeof autoCloseTimer.unref === 'function') autoCloseTimer.unref();
  return true;
}

export function invalidateConfig(servicePath = '') {
  const norm = normalizeServicePath(servicePath);
  if (norm) {
    configCache.delete(norm);
  } else {
    configCache.clear();
  }
}

export async function ensureBrowser(options = {}) {
  cancelAutoClose();
  manuallyClosed = false;
  const desiredHeadless =
    typeof options.headless === 'boolean' ? options.headless : isHeadlessPreferred();

  // Nếu đang mở sẵn trình duyệt:
  // - Chỉ khởi động lại khi cần mở cửa sổ hiện hình để đăng nhập mà trình duyệt hiện tại đang chạy ẩn.
  // - Còn lại LUÔN dùng lại đúng trình duyệt đang mở, KHÔNG BAO GIỜ bật thêm cửa sổ Chrome thứ 2.
  if (contextAlive()) {
    if (options.headless === false && contextIsHeadless) {
      await closeContextInternal();
      await sleep(400);
    } else {
      return context;
    }
  }
  if (launchPromise) return launchPromise;

  launchPromise = (async () => {
    ensureDataDirs();
    fs.mkdirSync(BUFF_DIR, { recursive: true });

    const s = getSettings();
    const channel = s.browser_channel || 'chrome';
    const baseOptions = {
      headless: desiredHeadless,
      viewport: { width: 1280, height: 900 },
      locale: 'vi-VN',
      acceptDownloads: false,
      ...(process.env.BUFF_CHROMIUM_PATH ? { executablePath: process.env.BUFF_CHROMIUM_PATH } : {}),
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-features=Translate',
      ],
    };

    let ctx;
    try {
      ctx = await chromium.launchPersistentContext(BUFF_DIR, { ...baseOptions, channel });
    } catch {
      // Máy không có Chrome bản cài đặt thì dùng Chromium đi kèm Playwright
      ctx = await chromium.launchPersistentContext(BUFF_DIR, baseOptions);
    }

    context = ctx;
    contextIsHeadless = desiredHeadless;
    loginWindowOpen = !desiredHeadless && Boolean(options.forLogin);
    lastError = '';
    ctx.on('close', () => {
      if (context === ctx) {
        context = null;
        page = null;
        loginWindowOpen = false;
        configCache.clear();
        eventBus.broadcast('buff:status', { browserOpen: false });
      }
    });
    return ctx;
  })();

  try {
    return await launchPromise;
  } catch (err) {
    lastError = err.message || String(err);
    throw new Error(
      `Không mở được trình duyệt cho web buff. Đóng các cửa sổ Chrome đang dùng profile này rồi thử lại. (${lastError})`
    );
  } finally {
    launchPromise = null;
  }
}

async function getPage() {
  const ctx = await ensureBrowser();
  if (page && !page.isClosed()) return page;
  const existing = ctx.pages();
  page = existing.length > 0 ? existing[0] : await ctx.newPage();
  page.setDefaultTimeout(45000);
  return page;
}

async function ensureOnSite(p) {
  const base = getBaseUrl();
  const current = p.url() || '';
  if (current.startsWith(base + '/') || current === base) return;
  await p.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  await sleep(400);
}

/* ============ Đọc cấu hình trang bán (danh sách server + giá + tồn kho) ============ */

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function extractInertiaPage(html) {
  const match = String(html || '').match(/data-page="([^"]*)"/);
  if (!match) return null;
  try {
    return JSON.parse(decodeEntities(match[1]));
  } catch {
    return null;
  }
}

function normalizeMap(raw, groupName) {
  const apiStatus =
    raw.api_service && typeof raw.api_service.status !== 'undefined' ? raw.api_service.status : raw.api_status;
  const active = raw.status !== false && raw.maintain !== true && apiStatus !== false;
  return {
    id: Number(raw.id),
    name: raw.custom_title || raw.old_name || raw.name || `Server ${raw.id}`,
    group: groupName || '',
    unitPrice: Number(raw.calculated_price) || 0,
    min: Number(raw.min) || 1,
    max: Number(raw.max) || 100000,
    active,
    maintenance: raw.maintain === true,
    note: stripHtml(raw.description || '').slice(0, 400),
  };
}

function extractAvailableTikTokServices(props) {
  const categories = Array.isArray(props.activeCategories) ? props.activeCategories : [];
  const tiktokCat =
    categories.find((c) => c && c.slug === 'dich-vu-tiktok') ||
    categories.find((c) => c && /tiktok/i.test(String(c.name || c.slug || '')));

  if (!tiktokCat || !Array.isArray(tiktokCat.services) || tiktokCat.services.length === 0) {
    return [...TIKTOK_SERVICE_PRESETS];
  }

  const presetByPath = new Map(TIKTOK_SERVICE_PRESETS.map((p) => [p.path, p]));
  const discovered = [];
  const seen = new Set();

  for (const sv of tiktokCat.services) {
    if (!sv || !sv.slug) continue;
    const svcPath = `/services/${tiktokCat.slug}/${sv.slug}`;
    if (seen.has(svcPath)) continue;
    seen.add(svcPath);
    const preset = presetByPath.get(svcPath);
    discovered.push({
      id: Number(sv.id) || (preset ? preset.id : 0),
      slug: String(sv.slug),
      path: svcPath,
      name: String(sv.name || (preset ? preset.name : sv.slug)).trim(),
      shortLabel: preset ? preset.shortLabel : String(sv.name || sv.slug).replace(/^Tiktok\s+/i, '').trim(),
      featured: svcPath === DEFAULT_BUFF_SERVICE_PATH,
    });
  }

  // Đưa Tiktok Views Xu Hướng lên đầu, kế tiếp là Tiktok Like, Tim để người dùng đổi cực nhanh
  const priorityOrder = [
    '/services/dich-vu-tiktok/tiktok-views-xu-huong',
    '/services/dich-vu-tiktok/tiktok-like-tim',
    '/services/dich-vu-tiktok/tiktok-views',
    '/services/dich-vu-tiktok/tiktok-follower',
    '/services/dich-vu-tiktok/tiktok-yeu-thich-save',
    '/services/dich-vu-tiktok/tiktok-share',
    '/services/dich-vu-tiktok/tiktok-views-co-the-bat-kiem-tien',
  ];
  discovered.sort((a, b) => {
    const ia = priorityOrder.indexOf(a.path);
    const ib = priorityOrder.indexOf(b.path);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return 0;
  });

  return discovered.length > 0 ? discovered : [...TIKTOK_SERVICE_PRESETS];
}

export function parseServiceHtml(html) {
  const pageJson = extractInertiaPage(html);
  if (!pageJson || !pageJson.props) return null;

  const props = pageJson.props || {};
  const user = (props.auth && props.auth.user) || props.user || null;
  const balanceRaw = user && (user.balance ?? user.money ?? user.total_deposit ?? user.balance_available ?? null);

  const maps = [];
  for (const raw of props.serviceMaps || []) maps.push(normalizeMap(raw, ''));
  for (const child of props.childServices || []) {
    for (const raw of (child && child.service_maps) || []) maps.push(normalizeMap(raw, child.name || ''));
  }

  const availableServices = extractAvailableTikTokServices(props);

  return {
    fetchedAt: Date.now(),
    version: pageJson.version || '',
    servicePath: props.service && props.service.slug ? `/services/dich-vu-tiktok/${props.service.slug}` : '',
    serviceName: (props.service && props.service.name) || '',
    serviceSlug: (props.service && props.service.slug) || '',
    serviceTemplate: (props.service && props.service.template) || 'default',
    maps,
    availableServices,
    loggedIn: Boolean(user),
    user: user
      ? {
          id: user.id ?? null,
          username: user.username || user.name || user.email || '',
          name: user.name || user.username || '',
          balance: balanceRaw === null ? null : Number(balanceRaw),
        }
      : null,
    balance: balanceRaw === null || typeof balanceRaw === 'undefined' ? null : Number(balanceRaw),
  };
}

async function readConfigFromBrowser(force, requestedServicePath = '') {
  const servicePath = normalizeServicePath(requestedServicePath) || getServicePath();
  const cached = configCache.get(servicePath);
  if (!force && cached && Date.now() - cached.fetchedAt < 45000) return cached;

  const p = await getPage();
  await ensureOnSite(p);

  let lastStatus = 0;
  let lastText = '';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await p.evaluate(
      async ({ pathName }) => {
        const r = await fetch(pathName, {
          credentials: 'include',
          headers: { Accept: 'text/html,application/xhtml+xml' },
        });
        return { status: r.status, url: r.url, text: await r.text() };
      },
      { pathName: servicePath }
    );
    lastStatus = res.status;
    lastText = res.text || '';

    const parsed = parseServiceHtml(lastText);
    if (parsed) {
      const entry = { ...parsed, servicePath };
      configCache.set(servicePath, entry);
      if (Array.isArray(parsed.availableServices) && parsed.availableServices.length > 0) {
        cachedAvailableServices = parsed.availableServices;
      }
      return entry;
    }
    await sleep(1200);
  }

  if (lastStatus === 403 || /just a moment|cf-challenge|checking your browser/i.test(lastText)) {
    throw new Error(
      'Web buff đang chặn kiểm tra trình duyệt. Bấm "Mở trình duyệt" rồi đợi trang tải xong, sau đó thử lại.'
    );
  }
  throw new Error(
    `Không đọc được bảng giá từ web buff (HTTP ${lastStatus || '?'}). Kiểm tra lại đường dẫn dịch vụ: ${servicePath}`
  );
}

export async function getConfig(options = {}) {
  const targetPath = normalizeServicePath(options.servicePath) || getServicePath();
  return enqueue(async () => {
    const entry = await readConfigFromBrowser(Boolean(options.force), targetPath);
    // Nếu vừa mở cửa sổ hiện hình chỉ để đăng nhập và giờ đã đăng nhập xong -> tự đóng cửa sổ đó để chạy ngầm gọn gàng
    if (loginWindowOpen && entry.loggedIn && isHeadlessPreferred()) {
      await closeContextInternal();
      eventBus.broadcast('buff:status', { browserOpen: false, loggedIn: true, switchedToHeadless: true });
    }
    return entry;
  });
}

export async function getStatus(requestedServicePath = '') {
  const base = getBaseUrl();
  const servicePath = normalizeServicePath(requestedServicePath) || getServicePath();
  const headless = isHeadlessPreferred();

  // Nếu chưa mở browser nhưng đang bật chạy ngầm & đã có profile đăng nhập cũ -> kiểm tra ngầm luôn (KHÔNG bật cửa sổ Chrome)
  const canSilentProbe = !contextAlive() && headless && hasSavedProfile() && !manuallyClosed;
  if (!contextAlive() && !canSilentProbe) {
    return {
      browserOpen: false,
      loggedIn: false,
      balance: null,
      user: null,
      servicePath,
      baseUrl: base,
      headless,
      autoCloseAfterOrder: isAutoCloseAfterOrderEnabled(),
      availableServices: cachedAvailableServices,
      error: '',
    };
  }

  try {
    const cfg = await getConfig({ servicePath });
    return {
      browserOpen: contextAlive() || cfg.loggedIn,
      loggedIn: cfg.loggedIn,
      balance: cfg.balance,
      user: cfg.user,
      servicePath,
      baseUrl: base,
      serviceName: cfg.serviceName,
      headless,
      autoCloseAfterOrder: isAutoCloseAfterOrderEnabled(),
      availableServices: cfg.availableServices || cachedAvailableServices,
      error: '',
    };
  } catch (err) {
    return {
      browserOpen: contextAlive(),
      loggedIn: false,
      balance: null,
      user: null,
      servicePath,
      baseUrl: base,
      headless,
      autoCloseAfterOrder: isAutoCloseAfterOrderEnabled(),
      availableServices: cachedAvailableServices,
      error: err.message,
    };
  }
}

export async function openLogin() {
  return enqueue(async () => {
    cancelAutoClose();
    manuallyClosed = false;
    const base = getBaseUrl();

    // Nếu cửa sổ Chrome hiện hình đã mở sẵn -> dùng lại ngay, KHÔNG mở thêm cửa sổ mới
    if (contextAlive() && !contextIsHeadless) {
      const p = await getPage();
      if (!String(p.url() || '').startsWith(base)) {
        await p.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      }
      await p.bringToFront?.().catch(() => {});
      loginWindowOpen = true;
      configCache.clear();
      return { ok: true, url: p.url(), pages: context.pages().length, reused: true };
    }

    const ctx = await ensureBrowser({ headless: false, forLogin: true });
    const p = await getPage();
    await p.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await p.bringToFront?.().catch(() => {});
    configCache.clear();
    return { ok: true, url: p.url(), pages: ctx.pages().length };
  });
}

export async function closeBrowser() {
  return enqueue(async () => {
    cancelAutoClose();
    manuallyClosed = true;
    configCache.clear();
    const closed = await closeContextInternal();
    return { ok: true, closed };
  });
}

/* ============ Đặt đơn ============ */

function parseOrderResponse(status, text) {
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (json) {
    if (json.price_changed) {
      return {
        ok: false,
        code: 'PRICE_CHANGED',
        message:
          json.message ||
          `Giá vừa thay đổi (${json.old_price ?? '?'} → ${json.new_price ?? '?'}). Bấm tải lại bảng giá rồi đặt lại.`,
        newPrice: json.new_price,
      };
    }
    const props = json.props || {};
    const errs =
      json.errors && typeof json.errors === 'object' && !Array.isArray(json.errors) ? json.errors : props.errors;
    if (errs && Object.keys(errs).length > 0) {
      const msg = Object.keys(errs)
        .map((k) => {
          const v = errs[k];
          return Array.isArray(v) ? v.join(' ') : String(v);
        })
        .join(' | ');
      return { ok: false, code: 'VALIDATION', message: msg };
    }
    if (status >= 200 && status < 300) {
      const flash = props.flash || {};
      const okMsg = flash.success || flash.message || 'Đã đặt đơn thành công';
      const digits = String(okMsg).match(/#?\s*(\d{3,})/);
      return { ok: true, message: okMsg, remoteOrderId: digits ? digits[1] : null };
    }
    if (json.message) return { ok: false, code: `HTTP_${status}`, message: json.message };
  }

  if (status === 419) {
    return { ok: false, code: 'SESSION', message: 'Hết phiên đăng nhập web buff (419). Bấm "Đăng nhập lại" rồi thử lại.' };
  }
  if (status === 401 || status === 403) {
    return { ok: false, code: 'AUTH', message: `Web buff từ chối (HTTP ${status}). Có thể chưa đăng nhập.` };
  }
  if (status === 422) return { ok: false, code: 'VALIDATION', message: 'Dữ liệu đơn không hợp lệ (422).' };
  if (status === 409) return { ok: false, code: 'STALE', message: 'Trang đã cũ (409). Bấm tải lại bảng giá rồi thử lại.' };
  if (status >= 200 && status < 300) {
    const short = String(text || '').slice(0, 200);
    if (/thành công|success/i.test(short)) return { ok: true, message: 'Đã đặt đơn' };
  }
  return { ok: false, code: `HTTP_${status}`, message: `Phản hồi không xác định (HTTP ${status}).` };
}

function normalizeTargetUrl(raw) {
  const input = String(raw || '').trim().split(/\s+/)[0];
  if (!input) return '';
  if (!/^https?:\/\//i.test(input)) return `https://${input.replace(/^\/+/, '')}`;
  return input;
}

/**
 * Kiểm tra nhanh xem link video TikTok đã công khai thật chưa (hết trạng thái chờ duyệt / xử lý)
 * bằng endpoint oEmbed công khai của TikTok.
 * Trả về: 'public' | 'not_public' | 'unknown'
 */
export async function checkTikTokUrlPublic(rawUrl) {
  const url = normalizeTargetUrl(rawUrl);
  if (!url) return { status: 'not_public', reason: 'Link trống' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
      },
    });
    if (res.status === 200) {
      const data = await res.json().catch(() => null);
      if (data && (data.author_name || data.title || data.html)) {
        return { status: 'public', title: data.title || '', author: data.author_name || '' };
      }
      return { status: 'unknown', reason: 'Phản hồi oEmbed không đủ dữ liệu' };
    }
    if (res.status === 400 || res.status === 404) {
      return { status: 'not_public', reason: `Video chưa công khai hoặc đang chờ duyệt (HTTP ${res.status})` };
    }
    return { status: 'unknown', reason: `Không xác định (HTTP ${res.status})` };
  } catch (err) {
    return { status: 'unknown', reason: err?.message || 'Lỗi mạng khi kiểm tra oEmbed' };
  } finally {
    clearTimeout(timer);
  }
}

function extractItemId(url) {
  const m = String(url || '').match(/\/(?:video|photo)\/(\d+)/);
  return m ? m[1] : '';
}

/**
 * Kiểm tra thật chuẩn đúng link trước khi bắn đơn buff:
 * 1) Nếu buff từ 1 bài đăng cụ thể (postId): tự khớp lại link trong DB, kiểm tra tiêu đề trên kênh & tiêu đề live trên TikTok;
 *    nếu phát hiện đang trỏ nhầm sang bài cũ thì tự quét lại kênh để lấy đúng link mới, không tìm được thì CHẶN luôn để không buff nhầm.
 * 2) Kiểm tra link đã công khai thật chưa (hết chờ duyệt / không phải 404).
 */
export async function verifyAndResolveOrderTarget(rawUrl, postId = null, checkFn = checkTikTokUrlPublic) {
  let target = normalizeTargetUrl(rawUrl);
  let post = postId ? dbApi.getPost(postId) : null;
  let syncedLive = false;

  if (post && post.account_id) {
    dbApi.repairPostLinksForAccount(post.account_id);
    const repaired = dbApi.getPost(post.id);
    if (
      repaired?.tiktok_url &&
      (repaired.tiktok_url.includes('/video/') || repaired.tiktok_url.includes('/photo/')) &&
      repaired.tiktok_url !== post.tiktok_url
    ) {
      post = repaired;
      target = normalizeTargetUrl(repaired.tiktok_url);
      eventBus.broadcast('post:updated', repaired);
    } else if (!target && repaired?.tiktok_url) {
      target = normalizeTargetUrl(repaired.tiktok_url);
    }

    // Kiểm tra trong bảng channel_videos xem itemId này có bị thuộc về 1 bài khác tiêu đề không
    const itemId = extractItemId(target);
    if (itemId) {
      const cv = dbApi.raw
        .prepare('SELECT title FROM channel_videos WHERE account_id = ? AND item_id = ?')
        .get(post.account_id, itemId);
      if (cv?.title && !dbApi.doesTitleMatchPost(post, cv.title)) {
        await syncAccountEngagement(post.account_id).catch(() => null);
        syncedLive = true;
        const fresh = dbApi.getPost(post.id);
        if (fresh?.tiktok_url && fresh.tiktok_url !== target) {
          post = fresh;
          target = normalizeTargetUrl(fresh.tiktok_url);
          eventBus.broadcast('post:updated', fresh);
        }
      }
    }
  }

  if (!target || !/^https?:\/\//i.test(target)) {
    throw new Error('Link video không hợp lệ hoặc bài mới chưa lấy được link công khai.');
  }

  let pubCheck = await checkFn(target);
  if (pubCheck.status === 'not_public') {
    throw new Error(
      'Link video này chưa công khai hoặc đang chờ TikTok duyệt — đã chặn buff ngay để không mất tiền! Hãy đợi vài phút hoặc chọn Hẹn giờ buff.'
    );
  }

  if (post && pubCheck.status === 'public' && pubCheck.title && !dbApi.doesTitleMatchPost(post, pubCheck.title)) {
    if (!syncedLive && post.account_id) {
      await syncAccountEngagement(post.account_id).catch(() => null);
      syncedLive = true;
      const fresh = dbApi.getPost(post.id);
      if (fresh?.tiktok_url && normalizeTargetUrl(fresh.tiktok_url) !== target) {
        const candidate = normalizeTargetUrl(fresh.tiktok_url);
        const recheck = await checkFn(candidate);
        if (recheck.status === 'not_public') {
          throw new Error(
            'Đã tìm thấy link bài mới nhưng video đang chờ TikTok duyệt chưa công khai — hãy đợi vài phút rồi buff lại.'
          );
        }
        if (!recheck.title || dbApi.doesTitleMatchPost(fresh, recheck.title)) {
          eventBus.broadcast('post:updated', fresh);
          return candidate;
        }
      }
    }
    throw new Error(
      `Link hiện tại đang trỏ nhầm sang bài khác ("${pubCheck.title.slice(0, 45)}...") — đã chặn không buff để tránh buff nhầm bài cũ! Hãy bấm "Cập nhật Tym & Cmt" để lấy đúng link bài mới.`
    );
  }

  return target;
}

export async function placeOrder({ url, mapId, quantity, postId = null, note = '', servicePath = '', skipVerify = false }) {
  return enqueue(async () => {
    // Đơn mới tới thì huỷ hẹn tự đóng (nếu có) — trình duyệt phải sống suốt phiên làm việc.
    cancelAutoClose();
    const target = skipVerify
      ? normalizeTargetUrl(url)
      : await verifyAndResolveOrderTarget(url, postId);
    if (!target || !/^https?:\/\//i.test(target)) throw new Error('Link video không hợp lệ.');

    const numericMapId = Number(mapId);
    if (!numericMapId) throw new Error('Chưa chọn server buff.');

    let activePath = normalizeServicePath(servicePath) || getServicePath();
    let cfg = await readConfigFromBrowser(false, activePath);
    let map = cfg.maps.find((m) => m.id === numericMapId);

    if (!map) {
      cfg = await readConfigFromBrowser(true, activePath);
      map = cfg.maps.find((m) => m.id === numericMapId);
    }

    // Fallback cho đơn cũ (chưa lưu service_path): thử kiểm tra thêm dịch vụ Like, Tim nếu không thấy ở dịch vụ hiện tại
    if (!map && !servicePath) {
      const legacyPath = '/services/dich-vu-tiktok/tiktok-like-tim';
      if (legacyPath !== activePath) {
        try {
          const legacyCfg = await readConfigFromBrowser(false, legacyPath);
          const legacyMap = legacyCfg.maps.find((m) => m.id === numericMapId);
          if (legacyMap) {
            activePath = legacyPath;
            cfg = legacyCfg;
            map = legacyMap;
          }
        } catch {
          // bỏ qua
        }
      }
    }

    if (!map) throw new Error('Server buff này không còn trong bảng giá. Bấm tải lại bảng giá.');
    if (!map.active) throw new Error(`Server "${map.name}" đang bảo trì hoặc tạm tắt.`);

    const qty = Math.round(Number(quantity) || 0);
    if (!qty || qty < map.min || qty > map.max) {
      throw new Error(`Số lượng phải trong khoảng ${map.min} – ${map.max} cho server này.`);
    }

    const created = dbApi.createBuffOrder({
      post_id: postId,
      target_url: target,
      service_map_id: map.id,
      service_name: map.name,
      service_path: activePath,
      service_title: cfg.serviceName || '',
      quantity: qty,
      unit_price: map.unitPrice,
      total_price: Math.ceil(map.unitPrice * qty * 100) / 100,
      status: 'pending',
      message: note || '',
    });
    const recordId = created.id;

    const unitPrice = Math.ceil(map.unitPrice * 100) / 100;
    const payload = {
      id: map.id,
      link: target,
      quantity: qty,
      speed: 0,
      meta_data: {},
      comments: '',
      months: 1,
      service_map_id: map.id,
      service_map_ids: null,
      client_price: unitPrice,
      links: [target],
      bulk_mode: false,
    };

    const base = getBaseUrl();
    const p = await getPage();

    const submit = async (version) =>
      p.evaluate(
        async ({ endpoint, body, inertiaVersion }) => {
          const readCookie = (name) => {
            const found = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
            return found ? found.slice(name.length + 1) : null;
          };
          const headers = {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/plain, */*',
            'X-Requested-With': 'XMLHttpRequest',
            'X-Inertia': 'true',
            'X-Inertia-Version': inertiaVersion || '',
          };
          const xsrf = readCookie('XSRF-TOKEN');
          if (xsrf) headers['X-XSRF-TOKEN'] = decodeURIComponent(xsrf);
          const r = await fetch(endpoint, {
            method: 'POST',
            credentials: 'include',
            headers,
            body: JSON.stringify(body),
          });
          return { status: r.status, text: await r.text() };
        },
        { endpoint: `${base}/orders`, body: payload, inertiaVersion: version }
      );

    let firstTry;
    try {
      firstTry = await submit(cfg.version);
    } catch (err) {
      dbApi.updateBuffOrder(recordId, { status: 'failed', message: `Lỗi gửi đơn: ${err.message}` });
      throw err;
    }
    let result = parseOrderResponse(firstTry.status, firstTry.text);

    // Token/phiên cũ: đọc lại trang để lấy version + cookie mới rồi thử lại 1 lần
    if (!result.ok && ['SESSION', 'STALE'].includes(result.code)) {
      cfg = await readConfigFromBrowser(true, activePath);
      const retry = await submit(cfg.version);
      result = parseOrderResponse(retry.status, retry.text);
    }

    if (!result.ok && result.code === 'PRICE_CHANGED') {
      configCache.delete(activePath);
    }

    const updated = dbApi.updateBuffOrder(recordId, {
      status: result.ok ? 'success' : 'failed',
      remote_order_id: result.remoteOrderId || null,
      message: result.message || '',
    });

    eventBus.broadcast('buff:order', updated);
    return { ...updated, raw: result };
  });
}
