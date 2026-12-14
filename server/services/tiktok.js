import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { dbApi } from '../db.js';
import { SCREENSHOTS_DIR, ensureDataDirs } from '../utils/paths.js';
import { eventBus } from './events.js';
import { buildPlaywrightProxy } from './proxy.js';

// Active browser contexts keyed by accountId (prevents duplicate Chrome profile lock crashes)
const activeContexts = new Map();
// Captcha pause resolvers keyed by postId
const captchaWaiters = new Map();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function bringWindowsBrowserToFront(titleMarker) {
  if (process.platform !== 'win32' || !titleMarker) return Promise.resolve();
  const safeMarker = String(titleMarker).replace(/[^a-zA-Z0-9_-]/g, '');
  const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WinFocusHelper {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
}
"@
$wshell = New-Object -ComObject WScript.Shell
$procs = Get-Process chrome, msedge, chromium -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*${safeMarker}*" }
foreach ($p in $procs) {
  $h = $p.MainWindowHandle
  [WinFocusHelper]::ShowWindow($h, 9) | Out-Null
  [WinFocusHelper]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 3) | Out-Null
  [WinFocusHelper]::BringWindowToTop($h) | Out-Null
  $wshell.AppActivate($p.Id) | Out-Null
  [WinFocusHelper]::SetForegroundWindow($h) | Out-Null
  Start-Sleep -Milliseconds 150
  [WinFocusHelper]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 3) | Out-Null
}
`;
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    execFile(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 12000 },
      () => resolve()
    );
  });
}

async function launchAccountContext(account, proxy, settings, mode = 'auto') {
  ensureDataDirs();
  fs.mkdirSync(account.profile_dir, { recursive: true });

  if (activeContexts.has(account.id)) {
    throw new Error(
      `Trình duyệt của tài khoản "${account.name}" đang được mở. Hãy kiểm tra thanh Taskbar hoặc bấm "Đóng Chrome" trước.`
    );
  }

  const headless = mode === 'visible' ? false : mode === 'headless' ? true : settings.headless === 'true';
  const channel = settings.browser_channel || 'chrome';
  const proxyCfg = buildPlaywrightProxy(proxy);

  const args = [
    '--window-size=1280,860',
    '--window-position=120,50',
    '--disable-blink-features=AutomationControlled',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-infobars',
  ];
  if (headless) {
    args.push('--headless=new');
  }

  const launchOpts = {
    headless,
    viewport: !headless && mode === 'visible' ? null : { width: 1380, height: 880 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    args,
    ignoreDefaultArgs: ['--enable-automation'],
  };

  if (channel === 'chrome' || channel === 'msedge') {
    launchOpts.channel = channel;
  }
  if (proxyCfg) {
    launchOpts.proxy = proxyCfg;
  }

  let context;
  try {
    context = await chromium.launchPersistentContext(account.profile_dir, launchOpts);
  } catch (err) {
    if (launchOpts.channel === 'chrome') {
      launchOpts.channel = 'msedge';
      context = await chromium.launchPersistentContext(account.profile_dir, launchOpts);
    } else {
      throw err;
    }
  }

  activeContexts.set(account.id, context);
  context.on('close', () => {
    activeContexts.delete(account.id);
  });

  return context;
}

async function detectUsername(page) {
  try {
    const handle = await page.evaluate(() => {
      const profileLinks = Array.from(document.querySelectorAll('a[href*="/@"]'));
      for (const a of profileLinks) {
        const match = (a.getAttribute('href') || '').match(/\/@([a-zA-Z0-9._]+)/);
        if (match && match[1]) return match[1];
      }
      const text = document.body?.innerText || '';
      const atMatch = text.match(/@([a-zA-Z0-9._]{2,24})/);
      return atMatch ? atMatch[1] : '';
    });
    return handle || '';
  } catch {
    return '';
  }
}

async function hasTikTokSessionCookie(context) {
  try {
    const cookies = await context.cookies(['https://www.tiktok.com', 'https://tiktok.com']);
    const authNames = new Set(['sessionid', 'sessionid_ss', 'sid_tt', 'uid_tt']);
    return cookies.some((c) => authNames.has(c.name) && Boolean(c.value));
  } catch {
    return false;
  }
}

async function isLoggedInStudio(page, context = null) {
  if (context && (await hasTikTokSessionCookie(context))) {
    return true;
  }
  const url = page.url();
  if (url.includes('/login')) return false;
  const hasFileInput = await page.locator('input[type="file"]').count().catch(() => 0);
  if (hasFileInput > 0) return true;
  for (const frame of page.frames()) {
    const cnt = await frame.locator('input[type="file"]').count().catch(() => 0);
    if (cnt > 0) return true;
  }
  return url.includes('tiktokstudio') && !url.includes('login');
}

async function hasCaptchaVisible(page) {
  try {
    const selectors = [
      '#captcha-verify-image',
      '.captcha_verify_container',
      '[id*="captcha-verify"]',
      '[class*="captcha_verify"]',
      'iframe[src*="captcha"]',
      'div[role="dialog"]:has-text("Verify to continue")',
      'div[role="dialog"]:has-text("Xác minh để tiếp tục")',
    ];
    for (const sel of selectors) {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout: 250 }).catch(() => false)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function resumeCaptchaWait(postId) {
  const waiter = captchaWaiters.get(postId);
  if (waiter) {
    waiter.resolve();
    captchaWaiters.delete(postId);
    return true;
  }
  return false;
}

export async function closeAccountBrowser(accountId) {
  const ctx = activeContexts.get(accountId);
  if (ctx) {
    await ctx.close().catch(() => {});
    activeContexts.delete(accountId);
    return true;
  }
  return false;
}

export function isAccountBrowserOpen(accountId) {
  return activeContexts.has(accountId);
}

export async function closeAllAccountBrowsers() {
  const entries = Array.from(activeContexts.entries());
  activeContexts.clear();
  await Promise.allSettled(entries.map(([, ctx]) => ctx.close().catch(() => {})));
}

export async function openLoginBrowser(accountId) {
  const account = dbApi.getAccount(accountId);
  if (!account) throw new Error('Không tìm thấy tài khoản');
  const proxy = account.proxy_id ? dbApi.getProxy(account.proxy_id) : null;
  const settings = dbApi.getSettings();

  const context = await launchAccountContext(account, proxy, settings, 'visible');
  const updatedOpen = dbApi.updateAccount(account.id, { status: 'browser_open' });
  eventBus.broadcast('account:updated', updatedOpen);

  const page = context.pages()[0] || (await context.newPage());
  const marker = `TTPro_${account.id.slice(0, 8)}`;

  await page
    .setContent(
      `<!doctype html><html><head><title>${marker}</title></head><body style="margin:0;background:#09090b;color:#fff;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;gap:12px"><div style="font-size:20px;font-weight:700">TikTok Studio Pro — ${account.name}</div><div style="color:#a1a1aa;font-size:14px">Đang mở trang đăng nhập TikTok...</div></body></html>`
    )
    .catch(() => {});
  await page.bringToFront().catch(() => {});
  await sleep(450);
  await bringWindowsBrowserToFront(marker);

  page
    .goto('https://www.tiktok.com/tiktokstudio/upload', { waitUntil: 'domcontentloaded', timeout: 45000 })
    .catch(() => {});

  let detectedLoggedIn = await hasTikTokSessionCookie(context);

  const pollTimer = setInterval(async () => {
    if (!activeContexts.has(account.id)) {
      clearInterval(pollTimer);
      return;
    }
    try {
      const loggedIn = await isLoggedInStudio(page, context);
      if (loggedIn) {
        detectedLoggedIn = true;
        const handle = await detectUsername(page);
        const current = dbApi.getAccount(account.id);
        if (current && handle && handle !== current.username) {
          const u = dbApi.updateAccount(account.id, { username: handle });
          eventBus.broadcast('account:updated', u);
        }
      }
    } catch {
      // ignore transient navigation errors
    }
  }, 2500);

  context.on('close', async () => {
    clearInterval(pollTimer);
    const cur = dbApi.getAccount(account.id);
    if (cur) {
      const nextStatus = detectedLoggedIn ? 'ready' : cur.status === 'browser_open' ? 'needs_login' : cur.status;
      const u = dbApi.updateAccount(account.id, {
        status: nextStatus,
        last_login_check: new Date().toISOString(),
      });
      eventBus.broadcast('account:updated', u);
    }
  });

  return updatedOpen;
}

function parseMetricToken(raw = '') {
  const s = String(raw || '').trim().toUpperCase();
  const m = s.match(/^([\d.,]+)\s*(K|M|B|N|TR)?$/i);
  if (!m) return null;
  let numStr = m[1];
  const suffix = (m[2] || '').toUpperCase();
  if (suffix) {
    numStr = numStr.replace(',', '.');
  } else {
    numStr = numStr.replace(/[.,]/g, '');
  }
  const val = Number(numStr);
  if (Number.isNaN(val)) return null;
  if (suffix === 'K' || suffix === 'N') return Math.round(val * 1_000);
  if (suffix === 'M' || suffix === 'TR') return Math.round(val * 1_000_000);
  if (suffix === 'B') return Math.round(val * 1_000_000_000);
  return Math.round(val);
}

async function scrapeStudioContentRows(page) {
  const rawRows = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]'));
    const seen = new Map();
    const out = [];
    for (const a of anchors) {
      const href = a.href || '';
      const idMatch = href.match(/\/(?:video|photo)\/(\d+)/);
      if (!idMatch) continue;
      const itemId = idMatch[1];
      const anchorText = (a.textContent || '').trim();
      if (seen.has(itemId)) {
        const prev = seen.get(itemId);
        if (anchorText && (!prev.title || anchorText.length > prev.title.length)) {
          prev.title = anchorText;
        }
        continue;
      }

      let row = a.parentElement;
      while (row && row.parentElement) {
        const next = row.parentElement;
        if (next.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]').length > 1) break;
        row = next;
      }

      const img = row ? row.querySelector('img') : null;
      const lines = ((row ? row.innerText : '') || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      const entry = {
        itemId,
        url: href,
        title: anchorText || lines[0] || '',
        thumbUrl: img ? img.src : '',
        lines,
      };
      seen.set(itemId, entry);
      out.push(entry);
    }
    return out;
  });

  return rawRows.map((r) => {
    // Last 3 numeric metric lines on TikTok Studio Content table are [Views, Likes (Tym), Comments]
    const metricIndices = [];
    for (let i = r.lines.length - 1; i >= 0 && metricIndices.length < 3; i -= 1) {
      if (parseMetricToken(r.lines[i]) !== null) {
        metricIndices.unshift(i);
      }
    }

    let viewsCount = 0;
    let likesCount = 0;
    let commentsCount = 0;
    let privacyLabel = '';
    let publishedLabel = '';

    if (metricIndices.length === 3) {
      viewsCount = parseMetricToken(r.lines[metricIndices[0]]) ?? 0;
      likesCount = parseMetricToken(r.lines[metricIndices[1]]) ?? 0;
      commentsCount = parseMetricToken(r.lines[metricIndices[2]]) ?? 0;
      const privIdx = metricIndices[0] - 1;
      if (privIdx >= 0) privacyLabel = r.lines[privIdx];
      if (privIdx - 1 >= 0) publishedLabel = r.lines[privIdx - 1];
    }

    return {
      itemId: r.itemId,
      url: r.url,
      title: r.title,
      lines: r.lines,
      thumbUrl: r.thumbUrl,
      publishedLabel,
      privacyLabel,
      viewsCount,
      likesCount,
      commentsCount,
    };
  });
}

export async function syncAccountEngagement(accountId) {
  const account = dbApi.getAccount(accountId);
  if (!account) throw new Error('Không tìm thấy tài khoản');
  if (activeContexts.has(account.id)) {
    throw new Error(`Tài khoản "${account.name}" đang mở trình duyệt đăng bài hoặc đăng nhập, vui lòng thử lại sau vài giây.`);
  }

  const proxy = account.proxy_id ? dbApi.getProxy(account.proxy_id) : null;
  const settings = dbApi.getSettings();
  const context = await launchAccountContext(account, proxy, settings, 'headless');

  try {
    const page = context.pages()[0] || (await context.newPage());
    await page.goto('https://www.tiktok.com/tiktokstudio/content', {
      waitUntil: 'domcontentloaded',
      timeout: 45000,
    });

    if (page.url().includes('/login')) {
      const u = dbApi.updateAccount(account.id, { status: 'needs_login' });
      eventBus.broadcast('account:updated', u);
      throw new Error(`Tài khoản "${account.name}" chưa đăng nhập hoặc đã hết phiên.`);
    }

    const postAnchor = page.locator('a[href*="/video/"], a[href*="/photo/"]').first();
    await postAnchor.waitFor({ state: 'attached', timeout: 12000 }).catch(() => {});
    await sleep(1500);

    const rows = await scrapeStudioContentRows(page);

    if (rows[0]?.url) {
      const m = rows[0].url.match(/\/@([^/?#]+)\//);
      if (m && m[1] && m[1] !== account.username) {
        const u = dbApi.updateAccount(account.id, { username: m[1], status: 'ready' });
        eventBus.broadcast('account:updated', u);
      }
    }

    const saved = dbApi.upsertChannelVideos(account.id, rows);
    eventBus.broadcast('engagement:updated', { accountId: account.id, count: saved.length });
    return { accountId: account.id, count: rows.length, items: saved };
  } finally {
    await context.close().catch(() => {});
  }
}

export async function checkAccountSession(accountId) {
  const account = dbApi.getAccount(accountId);
  if (!account) throw new Error('Không tìm thấy tài khoản');
  const proxy = account.proxy_id ? dbApi.getProxy(account.proxy_id) : null;
  const settings = dbApi.getSettings();

  const context = await launchAccountContext(account, proxy, settings, 'headless');
  try {
    const hasCookie = await hasTikTokSessionCookie(context);
    const page = context.pages()[0] || (await context.newPage());
    await page.goto('https://www.tiktok.com/tiktokstudio/upload', {
      waitUntil: 'domcontentloaded',
      timeout: 45000,
    });
    await sleep(3000);

    const notOnLogin = !page.url().includes('/login');
    const loggedIn = (hasCookie && notOnLogin) || (await isLoggedInStudio(page, context));
    const handle = loggedIn ? await detectUsername(page) : account.username;
    const status = loggedIn ? 'ready' : 'needs_login';

    const updated = dbApi.updateAccount(account.id, {
      status,
      username: handle || account.username,
      last_login_check: new Date().toISOString(),
    });
    eventBus.broadcast('account:updated', updated);
    return { loggedIn, username: updated.username, account: updated };
  } finally {
    await context.close().catch(() => {});
  }
}

async function takePostScreenshot(page, postId, label = 'shot') {
  try {
    ensureDataDirs();
    const filename = `${postId}_${label}_${Date.now()}.png`;
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, filename), fullPage: false });
    return filename;
  } catch {
    return null;
  }
}

async function waitForCaptchaResolution(page, postId, onCaptchaWait) {
  const detected = await hasCaptchaVisible(page);
  if (!detected) return;

  await page.bringToFront().catch(() => {});
  const pageTitle = await page.title().catch(() => 'TikTok');
  await bringWindowsBrowserToFront(pageTitle.slice(0, 20) || 'TikTok');

  const shot = await takePostScreenshot(page, postId, 'captcha');
  if (onCaptchaWait) {
    await onCaptchaWait(shot);
  }

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      captchaWaiters.delete(postId);
      clearInterval(checker);
      reject(new Error('Quá thời gian chờ người dùng xác minh CAPTCHA (5 phút).'));
    }, 5 * 60 * 1000);

    const finish = () => {
      clearTimeout(timeout);
      clearInterval(checker);
      captchaWaiters.delete(postId);
      resolve();
    };

    captchaWaiters.set(postId, { resolve: finish });

    const checker = setInterval(async () => {
      try {
        if (page.isClosed()) {
          clearTimeout(timeout);
          clearInterval(checker);
          captchaWaiters.delete(postId);
          reject(new Error('Cửa sổ trình duyệt đã bị đóng trong khi chờ xác minh.'));
          return;
        }
        const stillVisible = await hasCaptchaVisible(page);
        if (!stillVisible) {
          finish();
        }
      } catch {
        // ignore
      }
    }, 2500);
  });

  await sleep(1500);
}

async function findWorkingFrame(page) {
  const direct = await page.locator('input[type="file"]').count().catch(() => 0);
  if (direct > 0) return page;
  for (const frame of page.frames()) {
    const cnt = await frame.locator('input[type="file"]').count().catch(() => 0);
    if (cnt > 0) return frame;
  }
  return page;
}

/**
 * Dismisses unsaved draft recovery banner on initial /tiktokstudio/upload landing
 * ("A video you were editing wasn't saved. Continue editing? Discard | Continue")
 */
async function discardUnsavedDraftBanner(root) {
  try {
    const continueBtn = root.locator('button:has-text("Tiếp tục"), button:has-text("Continue")').first();
    const discardBtn = root.locator('button:has-text("Hủy bỏ"), button:has-text("Discard")').first();
    if (
      (await continueBtn.isVisible({ timeout: 1200 }).catch(() => false)) &&
      (await discardBtn.isVisible({ timeout: 800 }).catch(() => false))
    ) {
      await discardBtn.click();
      await sleep(1000);
      const confirmDiscard = root
        .locator('div[role="dialog"] button:has-text("Hủy bỏ"), div[role="dialog"] button:has-text("Discard")')
        .first();
      if (await confirmDiscard.isVisible({ timeout: 1500 }).catch(() => false)) {
        await confirmDiscard.click();
        await sleep(1000);
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Automatically closes TikTok Studio onboarding modals & floating feature tooltips
 * such as:
 *   - "Bật kiểm tra nội dung tự động?" (Turn on automatic content checks? -> Hủy / Cancel / X)
 *   - "Bổ sung tính năng chỉnh sửa mới" (New editing features -> Đã hiểu / Got it)
 *   - Any TUXModal-overlay / floating-ui-portal blocking pointer events
 */
async function dismissTikTokPopups(root, page) {
  const dismissSelectors = [
    // Automatic content check prompt -> click Cancel/Hủy so it doesn't block or slow down upload
    '[data-floating-ui-portal] button:has-text("Hủy")',
    '[data-floating-ui-portal] button:has-text("Cancel")',
    '[data-floating-ui-portal] button:has-text("Not now")',
    '[data-floating-ui-portal] button:has-text("Lúc khác")',
    '[data-floating-ui-portal] button:has-text("Để sau")',
    // Feature introduction tooltips -> Got it / Đã hiểu
    '[data-floating-ui-portal] button:has-text("Đã hiểu")',
    '[data-floating-ui-portal] button:has-text("Got it")',
    '[data-floating-ui-portal] button:has-text("OK")',
    'button:has-text("Đã hiểu")',
    'button:has-text("Got it")',
    // Generic modal close buttons inside floating portals / TUXModal
    '[data-floating-ui-portal] button[aria-label="Close"]',
    '[data-floating-ui-portal] button[aria-label="Đóng"]',
    '[data-floating-ui-portal] [class*="close"]',
    'div[role="dialog"] button[aria-label="Close"]',
    'div[role="dialog"] button[aria-label="Đóng"]',
  ];

  for (let pass = 0; pass < 4; pass += 1) {
    let clickedAny = false;
    for (const sel of dismissSelectors) {
      const btn = root.locator(sel).first();
      if (await btn.isVisible({ timeout: 250 }).catch(() => false)) {
        await btn.click({ force: true }).catch(() => {});
        clickedAny = true;
        await sleep(500);
      }
    }

    // If a TUXModal-overlay is STILL open, press Escape or click its X svg button
    const overlay = root.locator('.TUXModal-overlay[data-transition-status="open"]').first();
    if (await overlay.isVisible({ timeout: 250 }).catch(() => false)) {
      await page.keyboard.press('Escape').catch(() => {});
      await sleep(500);
      // If still visible after Escape, click any button inside the portal header
      if (await overlay.isVisible({ timeout: 200 }).catch(() => false)) {
        const anyCloseBtn = root.locator('[data-floating-ui-portal] button').first();
        if (await anyCloseBtn.isVisible({ timeout: 200 }).catch(() => false)) {
          await anyCloseBtn.click({ force: true }).catch(() => {});
          clickedAny = true;
          await sleep(500);
        }
      }
    }

    if (!clickedAny) break;
  }
}

/**
 * Selects a sound directly inside TikTok Studio's Sound Picker
 * Works for BOTH Photo Carousel ("+ Thêm âm thanh" / "Add sound")
 * AND Video Editor ("Âm thanh" / "Sounds" / "Edit video").
 */
async function attachSoundInTikTokStudio(root, page, keyword, fallbackTitle, isPhotoCarousel, onStep) {
  const primaryQuery = (keyword || '').trim();
  if (!primaryQuery) return;

  try {
    await dismissTikTokPopups(root, page);
    await onStep(71, `Đang mở kho Âm thanh TikTok để tìm nhạc "${primaryQuery}"...`);

    // 1. Open Sound modal (Photo Carousel uses "+ Thêm âm thanh", Video uses "Âm thanh" under phone preview or "Chỉnh sửa video")
    const directSoundBtn = root
      .locator(
        'button:has-text("Thêm âm thanh"), button:has-text("Add sound"), button:has-text("Âm thanh"), button:has-text("Sounds")'
      )
      .first();

    let openedModal = false;
    if (await directSoundBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
      await directSoundBtn.click();
      await sleep(2200);
      openedModal = true;
    } else if (!isPhotoCarousel) {
      const editBtn = root
        .locator('button:has-text("Chỉnh sửa"), button:has-text("Edit video"), button:has-text("Edit")')
        .first();
      if (await editBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await editBtn.click();
        await sleep(2500);
        const soundsTab = root
          .locator('button:has-text("Âm thanh"), button:has-text("Sounds"), [role="tab"]:has-text("Sounds"), [role="tab"]:has-text("Âm thanh")')
          .first();
        if (await soundsTab.isVisible({ timeout: 3000 }).catch(() => false)) {
          await soundsTab.click();
          await sleep(1500);
        }
        openedModal = true;
      }
    }

    if (!openedModal) {
      await onStep(73, 'Không tìm thấy nút mở kho Âm thanh trên giao diện này — bỏ qua gắn nhạc web.');
      return;
    }

    // 2. Search for the track strictly inside the Sound modal (never touch background "Tìm kiếm vị trí"!)
    const searchInput = root
      .locator(
        '[data-floating-ui-portal] input[placeholder*="âm thanh"], [data-floating-ui-portal] input[placeholder*="sound" i], [data-floating-ui-portal] input.TextInput__input, [role="dialog"] input[type="text"], input[placeholder="Tìm kiếm âm thanh"], input[placeholder*="Search sound" i]'
      )
      .first();

    if (await searchInput.isVisible({ timeout: 5000 }).catch(() => false)) {
      const tryQueries = [primaryQuery];
      if (fallbackTitle && fallbackTitle.trim() && fallbackTitle.trim() !== primaryQuery) {
        tryQueries.push(fallbackTitle.trim());
      }

      for (const q of tryQueries) {
        await searchInput.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
        await searchInput.fill(q);
        await searchInput.press('Enter');
        await sleep(3200);

        const useBtn = root
          .locator(
            '[role="dialog"] button:has-text("Use"), [data-floating-ui-portal] button:has-text("Use"), button:text-is("Use"), button:has-text("Sử dụng"), button:has-text("Dùng")'
          )
          .first();

        if (await useBtn.isVisible({ timeout: 3500 }).catch(() => false)) {
          await useBtn.click();
          await sleep(1800);

          // Save edit if inside Video Editor modal
          const saveEditBtn = root
            .locator('button:has-text("Lưu chỉnh sửa"), button:has-text("Save edit"), [role="dialog"] button:text-is("Lưu"), [role="dialog"] button:text-is("Save")')
            .first();
          if (await saveEditBtn.isVisible({ timeout: 1800 }).catch(() => false)) {
            await saveEditBtn.click();
            await sleep(2000);
          } else {
            // Close photo sound modal if it didn't auto-close
            await page.keyboard.press('Escape').catch(() => {});
            await sleep(500);
          }

          await onStep(76, `Đã gắn nhạc TikTok thành công: "${q}"!`);
          return;
        }
      }
    }

    await page.keyboard.press('Escape').catch(() => {});
    await sleep(600);
    await onStep(75, `Không tìm thấy bài "${primaryQuery}" trong kho nhạc TikTok, tiếp tục đăng bài.`);
  } catch (err) {
    await page.keyboard.press('Escape').catch(() => {});
    await onStep(75, `Bỏ qua bước gắn nhạc trên TikTok Studio (${err.message}).`);
  }
}

async function applyTikTokNativeSchedule(root, scheduledIso, onStep) {
  const target = new Date(scheduledIso);
  if (Number.isNaN(target.getTime())) {
    throw new Error('Thời gian hẹn giờ trên TikTok Studio không hợp lệ');
  }
  const diffMin = (target.getTime() - Date.now()) / 60000;
  if (diffMin < 15) {
    throw new Error('TikTok Studio yêu cầu hẹn giờ trước ít nhất 15 phút (tối đa 10 ngày).');
  }
  if (diffMin > 10 * 24 * 60) {
    throw new Error(
      'TikTok Studio chỉ cho phép hẹn giờ tối đa 10 ngày trước. Hãy dùng chế độ "Hẹn giờ trên máy" cho lịch xa hơn.'
    );
  }

  const minutes = Math.ceil(target.getMinutes() / 5) * 5;
  if (minutes === 60) {
    target.setHours(target.getHours() + 1, 0, 0, 0);
  } else {
    target.setMinutes(minutes, 0, 0);
  }

  await onStep(84, `Đang chọn chế độ Lên lịch trên TikTok Studio (${target.toLocaleString('vi-VN')})...`);

  const scheduleOption = root
    .locator('label:has-text("Lên lịch"), label:has-text("Schedule"), input[value="schedule"]')
    .first();
  if (!(await scheduleOption.isVisible({ timeout: 5000 }).catch(() => false))) {
    throw new Error('Không tìm thấy tùy chọn "Lên lịch (Schedule)" trên TikTok Studio.');
  }
  await scheduleOption.click();
  await sleep(1000);

  const allowBtn = root.locator('button:has-text("Cho phép"), button:has-text("Allow")').first();
  if (await allowBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
    await allowBtn.click();
    await sleep(800);
  }

  const dayStr = String(target.getDate());
  const hourStr = String(target.getHours()).padStart(2, '0');
  const minStr = String(target.getMinutes()).padStart(2, '0');

  const pickerInputs = root.locator(
    '.scheduled-picker input, [class*="schedule"] input[readonly], [class*="date-picker"] input, [class*="time-picker"] input'
  );
  const pickerCount = await pickerInputs.count().catch(() => 0);

  if (pickerCount >= 2) {
    await pickerInputs.nth(0).click();
    await sleep(700);
    const dayCell = root
      .locator(
        `span.day.valid:text-is("${dayStr}"), td:not(.disabled) :text-is("${dayStr}"), [class*="calendar"] span:not([class*="disabled"]):text-is("${dayStr}")`
      )
      .first();
    if (await dayCell.isVisible({ timeout: 3000 }).catch(() => false)) {
      await dayCell.click();
      await sleep(500);
    }

    await pickerInputs.nth(1).click();
    await sleep(700);
    const hourOption = root
      .locator(`[class*="timepicker"] .tiktok-timepicker-left span:text-is("${hourStr}"), [class*="time-picker"] :text-is("${hourStr}")`)
      .first();
    if (await hourOption.isVisible({ timeout: 2500 }).catch(() => false)) {
      await hourOption.click();
      await sleep(300);
    }
    const minOption = root
      .locator(`[class*="timepicker"] .tiktok-timepicker-right span:text-is("${minStr}"), [class*="time-picker"] :text-is("${minStr}")`)
      .last();
    if (await minOption.isVisible({ timeout: 2500 }).catch(() => false)) {
      await minOption.click();
      await sleep(300);
    }
  }
}

export async function waitForAllPhotosUploaded(
  root,
  page,
  expectedCount,
  tracker,
  timeoutMs,
  onStep,
  { progressStep = 68, doneStep = 70, finalCheck = false } = {}
) {
  const deadline = Date.now() + Math.max(30000, timeoutMs);
  let consecutiveReady = 0;
  let lastLoggedCount = -1;
  let currentRoot = root;

  while (Date.now() < deadline) {
    if (currentRoot?.isDetached?.()) {
      currentRoot = await findWorkingFrame(page);
    }
    await dismissTikTokPopups(currentRoot, page);

    const state = await currentRoot
      .evaluate(() => {
        const doc = document;
        const bodyText = (doc.body ? doc.body.innerText : '') || '';

        // 1. Detect TikTok Studio's explicit uploaded photo count across UI versions:
        //    - Vietnamese Photo Post UI: "Đã tải lên 4 ảnh. Hãy kéo và thả để sắp xếp lại."
        //    - English Photo Post UI: "4 photos uploaded" / "1 photo uploaded" / "Uploaded 4 photos"
        //    - Counter badge UI: "4/35" or "4 / 35"
        let explicitCount = null;
        const recordCount = (val) => {
          const n = Number(val);
          if (Number.isFinite(n) && n >= 0 && n <= 35) {
            explicitCount = explicitCount === null ? n : Math.max(explicitCount, n);
          }
        };

        for (const m of bodyText.matchAll(/Đã tải lên\s+(\d{1,2})\s*(?:\/\s*\d{1,2}\s*)?ảnh/gi)) {
          recordCount(m[1]);
        }
        for (const m of bodyText.matchAll(
          /\b(\d{1,2})\s+photos?\s+uploaded\b|\buploaded\s+(\d{1,2})\s+photos?\b/gi
        )) {
          recordCount(m[1] || m[2]);
        }
        for (const m of bodyText.matchAll(/\b(\d{1,2})\s*\/\s*35\b/g)) {
          recordCount(m[1]);
        }

        // 2. Check visible uploading text / progress bars / loading masks on individual photo cards
        //    (Ignore large page containers and caption editors so user text containing "%" never false-triggers)
        const cardStatusParts = [];
        const statusCandidates = Array.from(
          doc.querySelectorAll(
            '[role="progressbar"], [class*="upload" i], [class*="photo" i], [class*="image-card" i], [class*="media-card" i], [class*="loading" i]'
          )
        );
        for (const el of statusCandidates) {
          const rect = el.getBoundingClientRect();
          if (
            rect.width <= 0 ||
            rect.height <= 0 ||
            rect.width > 360 ||
            rect.height > 400 ||
            el.closest('[contenteditable="true"], .public-DraftEditor-content') ||
            el.querySelector('[contenteditable="true"], .public-DraftEditor-content')
          ) {
            continue;
          }
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
          cardStatusParts.push((el.innerText || el.textContent || '').trim());
        }
        const cardStatusText = cardStatusParts.join(' ');

        const hasUploadingText =
          /\b(Uploading|Đang tải lên|Đang xử lý ảnh)\b/i.test(cardStatusText || bodyText) ||
          /\b(?:[1-9]?\d)\s*%/.test(cardStatusText);

        const progressEls = Array.from(
          doc.querySelectorAll(
            '[role="progressbar"], [class*="uploading" i], [class*="upload-progress" i], [class*="loading-mask" i], [class*="image-loading" i]'
          )
        );
        const hasVisibleSpinner = progressEls.some((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          if (el.getAttribute('aria-valuenow') === '100') return false;
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
        });

        // 3. Count rendered photo card thumbnails (excluding hidden/0x0 elements and avatars/icons)
        const imgs = Array.from(doc.querySelectorAll('img'));
        let loadedPhotoImgs = 0;
        let pendingBlobImgs = 0;
        for (const img of imgs) {
          const src = img.getAttribute('src') || '';
          const rect = img.getBoundingClientRect();
          if (rect.width < 36 || rect.height < 36) continue;
          const style = window.getComputedStyle(img);
          if (style.display === 'none' || style.visibility === 'hidden') continue;

          const isCandidate =
            src.startsWith('blob:') ||
            (rect.width >= 48 && rect.height >= 48 && !/avatar|logo|icon/i.test(src + ' ' + (img.className || '')));
          if (!isCandidate) continue;
          if (!img.complete || img.naturalWidth === 0) {
            pendingBlobImgs += 1;
          } else {
            loadedPhotoImgs += 1;
          }
        }

        if (loadedPhotoImgs === 0) {
          const bgCards = Array.from(doc.querySelectorAll('[style*="background-image"]'));
          for (const card of bgCards) {
            const rect = card.getBoundingClientRect();
            if (
              rect.width >= 48 &&
              rect.width <= 260 &&
              rect.height >= 48 &&
              rect.height <= 320 &&
              !/avatar|logo|icon/i.test(card.className || '')
            ) {
              loadedPhotoImgs += 1;
            }
          }
        }

        // 4. Check Post / Schedule / Draft button enabled state (if currently rendered in DOM)
        const buttons = Array.from(doc.querySelectorAll('button'));
        const postBtn = buttons.find((b) => {
          const t = (b.textContent || '').trim();
          const e2e = b.getAttribute('data-e2e') || '';
          return (
            e2e === 'post_video_button' ||
            /^(Đăng|Post|Lên lịch|Schedule|Lưu bản nháp|Save draft)$/i.test(t)
          );
        });
        const hasPostBtn = Boolean(postBtn);
        const postEnabled = Boolean(
          postBtn && !postBtn.disabled && postBtn.getAttribute('aria-disabled') !== 'true'
        );

        return {
          explicitCount,
          loadedPhotoImgs,
          pendingBlobImgs,
          hasUploadingText,
          hasVisibleSpinner,
          hasPostBtn,
          postEnabled,
        };
      })
      .catch(() => null);

    if (state) {
      const now = Date.now();
      if (tracker?.activeReqs) {
        for (const [req, startedAt] of tracker.activeReqs.entries()) {
          if (now - startedAt > 20000) {
            tracker.activeReqs.delete(req);
          }
        }
      }
      const activeUploads = tracker?.activeReqs ? tracker.activeReqs.size : 0;
      const sinceLastUploadEnd =
        tracker?.lastUploadEndAt > 0 ? now - tracker.lastUploadEndAt : 99999;

      const detectedCount =
        state.explicitCount !== null ? state.explicitCount : state.loadedPhotoImgs;
      if (
        !finalCheck &&
        detectedCount !== lastLoggedCount &&
        detectedCount >= 0 &&
        detectedCount < expectedCount
      ) {
        lastLoggedCount = detectedCount;
        await onStep(
          progressStep,
          `Đang chờ TikTok Studio tải đủ ${expectedCount} ảnh (hiện đã lên ${Math.min(detectedCount, expectedCount)}/${expectedCount})...`
        );
      }

      const countSatisfied =
        state.explicitCount !== null
          ? state.explicitCount >= expectedCount
          : state.loadedPhotoImgs >= expectedCount;
      const uiClean =
        !state.hasUploadingText && !state.hasVisibleSpinner && state.pendingBlobImgs === 0;
      const postReady = !state.hasPostBtn || state.postEnabled;
      const networkQuiet =
        activeUploads === 0 && (state.explicitCount !== null || sinceLastUploadEnd >= 1200);

      if (countSatisfied && uiClean && postReady && networkQuiet) {
        consecutiveReady += 1;
        const requiredChecks = finalCheck ? 1 : 2;
        if (consecutiveReady >= requiredChecks) {
          await onStep(
            doneStep,
            finalCheck
              ? `Kiểm tra trước khi đăng: đã đủ ${expectedCount}/${expectedCount} ảnh sẵn sàng!`
              : `Đã tải xong đầy đủ ${expectedCount}/${expectedCount} ảnh lên TikTok Studio!`
          );
          return true;
        }
      } else {
        consecutiveReady = 0;
      }
    }

    await sleep(1000);
  }

  throw new Error(
    `Quá thời gian chờ tải đủ ${expectedCount} ảnh lên TikTok Studio (mạng/proxy chậm). Đã dừng đăng để tránh bị thiếu ảnh — hãy bấm Thử lại.`
  );
}

export async function deleteVideosOnTikTokStudio(accountId, postsToDelete = []) {
  const account = dbApi.getAccount(accountId);
  if (!account) throw new Error('Không tìm thấy tài khoản TikTok gắn với video này.');
  if (activeContexts.has(account.id)) {
    throw new Error(
      `Tài khoản "${account.name}" đang mở trình duyệt đăng bài hoặc đăng nhập. Hãy đợi vài giây rồi xóa lại.`
    );
  }

  const proxy = account.proxy_id ? dbApi.getProxy(account.proxy_id) : null;
  const settings = dbApi.getSettings();
  const context = await launchAccountContext(account, proxy, settings, 'headless');
  const results = [];

  try {
    const page = context.pages()[0] || (await context.newPage());
    await page.goto('https://www.tiktok.com/tiktokstudio/content', {
      waitUntil: 'domcontentloaded',
      timeout: 45000,
    });

    if (page.url().includes('/login')) {
      const u = dbApi.updateAccount(account.id, { status: 'needs_login' });
      eventBus.broadcast('account:updated', u);
      throw new Error(`Tài khoản "${account.name}" chưa đăng nhập hoặc đã hết phiên — hãy đăng nhập lại để xóa video.`);
    }

    await page
      .locator('a[href*="/video/"], a[href*="/photo/"]')
      .first()
      .waitFor({ state: 'attached', timeout: 14000 })
      .catch(() => {});
    await sleep(1800);
    await dismissTikTokPopups(page, page);

    for (const post of postsToDelete) {
      const urlMatch = String(post.tiktok_url || '').match(/\/(?:video|photo)\/(\d+)/);
      let targetItemId = urlMatch ? urlMatch[1] : '';

      const rows = await scrapeStudioContentRows(page).catch(() => []);
      if (!targetItemId && rows.length > 0) {
        const matched = rows.find((r) => dbApi.doesTitleMatchPost(post, r.title));
        if (matched?.itemId) targetItemId = String(matched.itemId);
      }

      if (!targetItemId) {
        results.push({ postId: post.id, ok: true, alreadyGone: true, message: 'Không còn trên danh sách kênh' });
        continue;
      }

      // Scroll slightly if not yet rendered in virtual list
      let hasAnchor = (await page.locator(`a[href*="/${targetItemId}"]`).count().catch(() => 0)) > 0;
      if (!hasAnchor) {
        for (let s = 0; s < 4 && !hasAnchor; s += 1) {
          await page.mouse.wheel(0, 900).catch(() => {});
          await sleep(700);
          hasAnchor = (await page.locator(`a[href*="/${targetItemId}"]`).count().catch(() => 0)) > 0;
        }
      }

      if (!hasAnchor) {
        results.push({ postId: post.id, ok: true, alreadyGone: true, itemId: targetItemId, message: 'Video đã được xóa trước đó trên kênh' });
        continue;
      }

      // Mark the exact row container for this itemId
      const marked = await page
        .evaluate((itemId) => {
          document.querySelectorAll('[data-tt-del-row]').forEach((el) => el.removeAttribute('data-tt-del-row'));
          const anchors = Array.from(document.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]'));
          const targetA = anchors.find((a) => (a.href || '').includes(`/${itemId}`));
          if (!targetA) return false;
          let row = targetA.parentElement;
          while (row && row.parentElement) {
            const next = row.parentElement;
            const ids = new Set();
            next.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]').forEach((a) => {
              const m = (a.href || '').match(/\/(?:video|photo)\/(\d+)/);
              if (m) ids.add(m[1]);
            });
            if (ids.size > 1) break;
            row = next;
          }
          if (!row) return false;
          row.setAttribute('data-tt-del-row', itemId);
          row.scrollIntoView({ block: 'center' });
          return true;
        }, targetItemId)
        .catch(() => false);

      if (!marked) {
        results.push({ postId: post.id, ok: false, itemId: targetItemId, message: 'Không xác định được dòng video trên TikTok Studio' });
        continue;
      }

      const rowLoc = page.locator(`[data-tt-del-row="${targetItemId}"]`).first();
      await rowLoc.hover().catch(() => {});
      await sleep(600);

      // Step 1: Click direct Delete button or "..." More menu inside the row
      let openedDeleteConfirm = false;
      const directDelBtn = rowLoc
        .locator(
          '[data-e2e*="delete" i], button[aria-label*="Delete" i], button[aria-label*="Xóa" i], button[aria-label*="Xoá" i]'
        )
        .first();

      if (await directDelBtn.isVisible({ timeout: 500 }).catch(() => false)) {
        await directDelBtn.click().catch(() => {});
        await sleep(800);
      } else {
        // Try explicit "More / ..." trigger or trailing action buttons in the row
        const moreCandidates = rowLoc.locator(
          '[data-e2e*="more" i], [aria-label*="More" i], [aria-label*="Thêm" i], [aria-label*="khác" i], [aria-haspopup="menu"], button, [role="button"]'
        );
        const btnCount = await moreCandidates.count().catch(() => 0);
        // Try from rightmost button backward (More "..." button is always the rightmost action icon in TikTok Studio!)
        for (let idx = btnCount - 1; idx >= Math.max(0, btnCount - 4); idx -= 1) {
          const btn = moreCandidates.nth(idx);
          if (!(await btn.isVisible({ timeout: 300 }).catch(() => false))) continue;
          await btn.click().catch(() => {});
          await sleep(650);

          const menuDeleteItem = page
            .locator(
              '[role="menuitem"], [role="menu"] *, [data-floating-ui-portal] *, [class*="popover" i] *, [class*="dropdown" i] *, li, button'
            )
            .filter({ hasText: /^(Xóa|Xoá|Delete|Xóa bài đăng|Xoá bài đăng|Xóa video|Delete post|Delete video)$/i })
            .last();

          if (await menuDeleteItem.isVisible({ timeout: 700 }).catch(() => false)) {
            await menuDeleteItem.click().catch(() => {});
            await sleep(800);
            openedDeleteConfirm = true;
            break;
          }
        }
      }

      // Step 2: Click confirmation button in modal dialog
      const confirmDeleteBtn = page
        .locator(
          'div[role="dialog"] button, [data-floating-ui-portal] button, [class*="modal" i] button, button'
        )
        .filter({ hasText: /^(Xóa|Xoá|Delete)$/i })
        .last();

      if (await confirmDeleteBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
        openedDeleteConfirm = true;
        await confirmDeleteBtn.click().catch(() => {});
      }

      if (!openedDeleteConfirm) {
        results.push({
          postId: post.id,
          ok: false,
          itemId: targetItemId,
          message: 'Không mở được nút Xóa trên TikTok Studio (giao diện TikTok có thể đang đổi hoặc cần xác minh).',
        });
        continue;
      }

      // Step 3: Wait up to 8s for row to disappear from DOM
      let gone = false;
      for (let w = 0; w < 10; w += 1) {
        await sleep(800);
        const remaining = await page.locator(`a[href*="/${targetItemId}"]`).count().catch(() => 0);
        if (remaining === 0) {
          gone = true;
          break;
        }
      }

      results.push({
        postId: post.id,
        ok: gone,
        itemId: targetItemId,
        message: gone ? 'Đã xóa video khỏi kênh TikTok' : 'Đã bấm xác nhận xóa nhưng video vẫn còn hiển thị trên trang',
      });
    }

    return results;
  } finally {
    await context.close().catch(() => {});
  }
}

export async function publishPostOnTikTok({
  post,
  account,
  proxy,
  videoPath = null,
  imagePaths = [],
  isPhotoCarousel = false,
  captionFinal,
  settings,
  onStep,
  onCaptchaWait,
}) {
  const uploadTimeoutMs = Math.max(60, Number(settings.upload_timeout_sec || 180)) * 1000;
  await onStep(
    52,
    `Đang mở trình duyệt Chrome profile "${account.name}"${proxy ? ` qua proxy ${proxy.host}:${proxy.port}` : ''}...`
  );

  const context = await launchAccountContext(account, proxy, settings, 'auto');
  let page;

  try {
    page = context.pages()[0] || (await context.newPage());
    await onStep(56, 'Đang truy cập TikTok Studio Upload...');
    await page.goto('https://www.tiktok.com/tiktokstudio/upload?from=webapp', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await sleep(3500);

    await waitForCaptchaResolution(page, post.id, onCaptchaWait);

    if (page.url().includes('/login')) {
      const updated = dbApi.updateAccount(account.id, { status: 'needs_login' });
      eventBus.broadcast('account:updated', updated);
      throw new Error(
        'Tài khoản chưa đăng nhập hoặc đã hết phiên. Hãy mở trình duyệt ở mục Tài khoản để đăng nhập lại.'
      );
    }

    let root = await findWorkingFrame(page);

    // Clean up any leftover unsaved draft banner & popups
    await discardUnsavedDraftBanner(root);
    await dismissTikTokPopups(root, page);

    const photoUploadTracker = {
      activeReqs: new Map(),
      finished: 0,
      lastUploadEndAt: 0,
    };
    const isPhotoUploadReq = (req) => {
      const m = req.method();
      if (m !== 'POST' && m !== 'PUT') return false;
      const u = req.url().toLowerCase();
      if (
        u.includes('mon.') ||
        u.includes('mcs.') ||
        u.includes('telemetry') ||
        u.includes('/log') ||
        u.includes('collect')
      ) {
        return false;
      }
      return (
        u.includes('tos-') ||
        u.includes('imagex') ||
        u.includes('/upload/image') ||
        u.includes('applyimageupload') ||
        u.includes('commitimageupload')
      );
    };
    const onReqStart = (req) => {
      if (isPhotoUploadReq(req)) {
        photoUploadTracker.activeReqs.set(req, Date.now());
      }
    };
    const onReqEnd = (req) => {
      if (photoUploadTracker.activeReqs.has(req)) {
        photoUploadTracker.activeReqs.delete(req);
        photoUploadTracker.finished += 1;
        photoUploadTracker.lastUploadEndAt = Date.now();
      }
    };

    if (isPhotoCarousel) {
      page.on('request', onReqStart);
      page.on('requestfinished', onReqEnd);
      page.on('requestfailed', onReqEnd);

      await onStep(60, 'Đang chuyển sang chế độ đăng Ảnh cuộn ngang (Photo Carousel)...');
      const photoTab = root
        .locator('button[role="tab"]:has-text("Ảnh"), button[role="tab"]:has-text("Photos")')
        .first();
      await photoTab.waitFor({ state: 'visible', timeout: 15000 });
      await photoTab.click();
      await sleep(1500);

      const imageInput = root.locator('input[type="file"][accept*="image"]').first();
      await imageInput.waitFor({ state: 'attached', timeout: 15000 });
      await onStep(64, `Đang tải ${imagePaths.length} ảnh cuộn ngang lên TikTok Studio...`);
      photoUploadTracker.lastUploadEndAt = Date.now();
      await imageInput.setInputFiles(imagePaths);
    } else {
      const fileInput = root.locator('input[type="file"][accept*="video"], input[type="file"]').first();
      await fileInput.waitFor({ state: 'attached', timeout: 30000 });
      await onStep(62, 'Đang tải file video lên TikTok Studio...');
      await fileInput.setInputFiles(videoPath);
    }

    // Re-resolve working frame in case TikTok Studio navigated to /tiktokstudio/upload/post/photo
    await sleep(1200);
    root = await findWorkingFrame(page);

    // Wait for editor to appear
    const captionEditor = root
      .locator(
        '.public-DraftEditor-content, div[contenteditable="true"][role="textbox"], div.notranslate[contenteditable="true"]'
      )
      .first();
    await captionEditor.waitFor({ state: 'visible', timeout: uploadTimeoutMs });
    await sleep(1500);

    // Dismiss onboarding modals ("Bật kiểm tra nội dung tự động?", "Bổ sung tính năng chỉnh sửa mới", etc.)
    await dismissTikTokPopups(root, page);

    if (!isPhotoCarousel) {
      await onStep(68, 'Đang chờ TikTok Studio xử lý video tải lên...');
      const uploadDeadline = Date.now() + uploadTimeoutMs;
      while (Date.now() < uploadDeadline) {
        await dismissTikTokPopups(root, page);
        const uploadingText = await root
          .locator('text=/Uploading|Đang tải lên|%/i')
          .first()
          .isVisible({ timeout: 400 })
          .catch(() => false);
        const videoPreviewReady =
          (await root.locator('video').count().catch(() => 0)) > 0 ||
          (await root
            .locator(
              'button[data-e2e="post_video_button"], button:text-is("Đăng"), button:text-is("Post"), button:has-text("Lên lịch"), button:has-text("Schedule")'
            )
            .first()
            .isEnabled()
            .catch(() => false));

        if (!uploadingText && videoPreviewReady) break;
        await sleep(1800);
      }
    } else {
      await onStep(67, `Đang chờ TikTok Studio tải xong đầy đủ ${imagePaths.length} ảnh...`);
      await waitForAllPhotosUploaded(root, page, imagePaths.length, photoUploadTracker, uploadTimeoutMs, onStep, {
        progressStep: 68,
        doneStep: 70,
        finalCheck: false,
      });
      await dismissTikTokPopups(root, page);
    }

    await waitForCaptchaResolution(page, post.id, onCaptchaWait);

    // Attach sound inside TikTok Studio when:
    // 1. User explicitly chose 'tiktok_sound', OR
    // 2. Posting native Photo Carousel AND user picked ANY music track (since raw JPGs don't embed MP3, we attach the matching song via TikTok's Sound Picker!)
    const soundKeyword =
      post.music_config?.tiktokKeyword ||
      (post.music_mode !== 'none' && post.music_config?.title
        ? `${post.music_config.title} ${post.music_config.artist || ''}`.trim()
        : '');

    if (
      (post.music_mode === 'tiktok_sound' && soundKeyword) ||
      (isPhotoCarousel && post.music_mode !== 'none' && soundKeyword)
    ) {
      await attachSoundInTikTokStudio(
        root,
        page,
        soundKeyword,
        post.music_config?.title || '',
        isPhotoCarousel,
        onStep
      );
    }

    await dismissTikTokPopups(root, page);

    // Optional Photo Title (max 90 chars on Photo Carousel editor)
    if (isPhotoCarousel && post.slideshow_config?.photoTitle) {
      const titleInput = root
        .locator('input[placeholder*="Thêm tiêu đề"], input[placeholder*="Add a title"], input[class*="titleInput"]')
        .first();
      if (await titleInput.isVisible({ timeout: 2500 }).catch(() => false)) {
        await onStep(77, 'Đang điền Tiêu đề bài ảnh...');
        await titleInput.click();
        await titleInput.fill(String(post.slideshow_config.photoTitle).slice(0, 90));
        await sleep(300);
      }
    }

    // Enter Caption & Hashtags
    if (captionFinal) {
      await onStep(79, 'Đang điền Caption & Hashtag...');
      await dismissTikTokPopups(root, page);
      await captionEditor.scrollIntoViewIfNeeded().catch(() => {});
      await captionEditor.click();
      await sleep(300);
      await page.keyboard.press('Control+A');
      await page.keyboard.press('Backspace');
      await sleep(200);

      const lines = captionFinal.split('\n');
      for (let idx = 0; idx < lines.length; idx += 1) {
        if (lines[idx]) {
          await page.keyboard.insertText(lines[idx]);
        }
        if (idx < lines.length - 1) {
          await page.keyboard.press('Enter');
        }
      }
      await sleep(400);
      await page.keyboard.press('Escape').catch(() => {});
    }

    await dismissTikTokPopups(root, page);

    // Privacy selection (explicitly ensure target privacy, even if TikTok remembered a different previous setting)
    if (post.privacy) {
      const dropdown = root
        .locator(
          '[class*="Select__trigger"]:has-text("Mọi người"), [class*="Select__trigger"]:has-text("Bạn bè"), [class*="Select__trigger"]:has-text("Chỉ mình tôi"), [class*="Select__trigger"]:has-text("Everyone"), [class*="Select__trigger"]:has-text("Friends"), [class*="Select__trigger"]:has-text("Only you"), button:has-text("Mọi người"), button:has-text("Everyone")'
        )
        .first();
      if (await dropdown.isVisible({ timeout: 2500 }).catch(() => false)) {
        const currentLabel = ((await dropdown.textContent().catch(() => '')) || '').trim();
        const alreadyMatches =
          (post.privacy === 'public' && /Mọi người|Everyone|Public|Công khai/i.test(currentLabel)) ||
          (post.privacy === 'friends' && /Bạn bè|Friends/i.test(currentLabel)) ||
          (post.privacy === 'private' && /Chỉ mình tôi|Only you|Only me|Private|Riêng tư/i.test(currentLabel));

        if (!alreadyMatches) {
          await onStep(82, `Đang thiết lập quyền riêng tư (${post.privacy})...`);
          await dropdown.click();
          await sleep(500);
          const labelPattern =
            post.privacy === 'public'
              ? 'Everyone|Mọi người|Public|Công khai'
              : post.privacy === 'friends'
                ? 'Friends|Bạn bè'
                : 'Only you|Only me|Chỉ mình tôi|Private|Riêng tư';
          const option = root
            .locator(`[role="option"]:has-text(/${labelPattern}/i), div:text-matches("${labelPattern}", "i")`)
            .first();
          if (await option.isVisible({ timeout: 3000 }).catch(() => false)) {
            await option.click();
            await sleep(400);
          }
        }
      }
    }

    // Scroll main form container down so bottom action buttons (Đăng / Lưu bản nháp) are cleanly in view
    await page
      .evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
        document.querySelectorAll('div').forEach((el) => {
          if (el.scrollHeight > el.clientHeight + 100 && getComputedStyle(el).overflowY !== 'visible') {
            el.scrollTop = el.scrollHeight;
          }
        });
      })
      .catch(() => {});
    await sleep(400);
    await dismissTikTokPopups(root, page);

    // Final safety check for Photo Carousel: ensure all images are still 100% loaded & zero in-flight uploads right before clicking Post
    if (isPhotoCarousel) {
      await waitForAllPhotosUploaded(root, page, imagePaths.length, photoUploadTracker, uploadTimeoutMs, onStep, {
        progressStep: 85,
        doneStep: 86,
        finalCheck: true,
      });
    }

    // Submit depending on post_mode
    if (post.post_mode === 'draft') {
      await onStep(88, 'Đang lưu bài vào Bản nháp (Draft)...');
      const draftBtn = root.getByRole('button', { name: /^(Lưu bản nháp|Save draft)$/i }).first();
      await draftBtn.scrollIntoViewIfNeeded().catch(() => {});
      await draftBtn.waitFor({ state: 'visible', timeout: 15000 });
      await draftBtn.click();
    } else if (post.post_mode === 'tiktok_schedule') {
      await applyTikTokNativeSchedule(root, post.scheduled_at, onStep);
      await dismissTikTokPopups(root, page);
      await onStep(90, 'Đang xác nhận Lên lịch trên TikTok Studio...');
      const submitScheduleBtn = root.getByRole('button', { name: /^(Lên lịch|Schedule)$/i }).last();
      await submitScheduleBtn.scrollIntoViewIfNeeded().catch(() => {});
      await submitScheduleBtn.waitFor({ state: 'visible', timeout: 15000 });
      await submitScheduleBtn.click();
    } else {
      await onStep(90, 'Đang bấm Đăng bài lên TikTok...');
      const postBtn = root
        .locator('button[data-e2e="post_video_button"], button')
        .filter({ hasText: /^(Đăng|Post)$/ })
        .first();
      await postBtn.scrollIntoViewIfNeeded().catch(() => {});
      await postBtn.waitFor({ state: 'visible', timeout: 15000 });
      await postBtn.click();
    }

    await sleep(2500);

    // Handle optional "Post now" / "Đăng ngay" confirmation dialog
    const confirmBtn = root
      .locator(
        'div[role="dialog"] button:has-text("Đăng ngay"), div[role="dialog"] button:has-text("Post now"), [data-floating-ui-portal] button:has-text("Đăng ngay"), [data-floating-ui-portal] button:has-text("Post now")'
      )
      .first();
    if (await confirmBtn.isVisible({ timeout: 3500 }).catch(() => false)) {
      await confirmBtn.click();
      await sleep(2000);
    }

    await waitForCaptchaResolution(page, post.id, onCaptchaWait);

    // Wait for confirmation state
    await onStep(95, 'Đang xác nhận trạng thái đăng bài từ TikTok...');
    const confirmDeadline = Date.now() + 45000;
    let confirmed = false;
    while (Date.now() < confirmDeadline) {
      const currentUrl = page.url();
      if (currentUrl.includes('/content') || currentUrl.includes('/posts')) {
        confirmed = true;
        break;
      }
      const successVisible = await root
        .locator(
          'text=/uploaded|scheduled|saved to drafts|đã được tải lên|đã đăng|đã lên lịch|đã lưu vào bản nháp|Manage your posts|Quản lý bài đăng/i'
        )
        .first()
        .isVisible({ timeout: 600 })
        .catch(() => false);
      if (successVisible) {
        confirmed = true;
        break;
      }
      await sleep(1500);
    }

    const finalShot = await takePostScreenshot(page, post.id, confirmed ? 'done' : 'verify');
    if (!confirmed) {
      throw new Error(
        'Đã bấm đăng nhưng chưa nhận được xác nhận thành công từ TikTok Studio. Hãy bấm icon Ảnh để kiểm tra màn hình kết quả.'
      );
    }

    // Extract the direct TikTok video/photo URL (https://www.tiktok.com/@handle/video/7...) from /tiktokstudio/content
    // Snapshot all previously known item IDs so we NEVER accidentally attach an older post's URL!
    const knownItemIds = dbApi.getKnownAccountItemIds(account.id);
    const norm = (s) =>
      String(s || '')
        .normalize('NFC')
        .replace(/#\S+/g, ' ')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    const expectedKeys = [
      String(captionFinal || '').split(/\r?\n/)[0],
      captionFinal,
      post.slideshow_config?.photoTitle,
      post.caption_raw,
    ]
      .map((s) => norm(s).slice(0, 20).trim())
      .filter((k, idx, arr) => k.length >= 8 && arr.indexOf(k) === idx);
    const rowMatchesExpected = (r) => {
      const hay = norm(`${r.title || ''} ${(r.lines || []).join(' ')}`);
      return expectedKeys.some((k) => hay.includes(k));
    };

    let directPostUrl = null;
    let detectedHandle = '';
    if (post.post_mode !== 'draft') {
      try {
        await onStep(94, 'Đang chờ TikTok hiển thị bài mới để lấy đúng link...');
        let latestRows = [];

        for (let attempt = 0; attempt < 6; attempt += 1) {
          if (attempt === 0) {
            if (!page.url().includes('/tiktokstudio/content')) {
              await page.goto('https://www.tiktok.com/tiktokstudio/content', {
                waitUntil: 'domcontentloaded',
                timeout: 25000,
              });
            }
            const postAnchor = page.locator('a[href*="/video/"], a[href*="/photo/"]').first();
            await postAnchor.waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
            await sleep(2500);
          } else {
            await sleep(4500);
            await page
              .goto('https://www.tiktok.com/tiktokstudio/content', {
                waitUntil: 'domcontentloaded',
                timeout: 25000,
              })
              .catch(() => {});
            await page
              .locator('a[href*="/video/"], a[href*="/photo/"]')
              .first()
              .waitFor({ state: 'attached', timeout: 8000 })
              .catch(() => {});
            await sleep(1200);
          }

          latestRows = await scrapeStudioContentRows(page).catch(() => []);
          if (latestRows.length === 0) continue;

          // Only consider brand-new item IDs that did NOT exist on this account before posting
          const freshRows = latestRows.filter((r) => r.itemId && !knownItemIds.has(String(r.itemId)));

          let matchedRow = null;
          if (expectedKeys.length > 0) {
            matchedRow = freshRows.find(rowMatchesExpected);
          }
          if (!matchedRow && freshRows.length > 0) {
            // If a brand-new item appeared at the very top of the channel right after publishing
            const topFresh = freshRows[0];
            if (latestRows[0]?.itemId === topFresh.itemId && (topFresh.viewsCount ?? 0) <= 5) {
              matchedRow = topFresh;
            }
          }
          // Fallback only when DB had zero known IDs (very first post) AND title clearly matches
          if (!matchedRow && knownItemIds.size === 0 && expectedKeys.length > 0) {
            matchedRow = latestRows.find(rowMatchesExpected);
          }

          if (matchedRow?.url) {
            directPostUrl = matchedRow.url;
            const m = matchedRow.url.match(/\/@([^/?#]+)\//);
            if (m && m[1]) detectedHandle = m[1];
            break;
          }
        }

        // Save latest channel engagement rows while already on /tiktokstudio/content
        if (latestRows.length > 0) {
          dbApi.upsertChannelVideos(account.id, latestRows);
          eventBus.broadcast('engagement:updated', { accountId: account.id, count: latestRows.length });
        }
      } catch {
        // leave directPostUrl as null so we never attach an older post's URL
      }
    }

    return {
      success: true,
      screenshotFile: finalShot,
      tiktokUrl: directPostUrl,
      detectedHandle,
    };
  } catch (err) {
    const errShot = page ? await takePostScreenshot(page, post.id, 'error') : null;
    err.screenshotFile = errShot;
    throw err;
  } finally {
    await context.close().catch(() => {});
  }
}
