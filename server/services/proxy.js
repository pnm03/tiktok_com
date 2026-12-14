import http from 'node:http';
import https from 'node:https';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { dbApi } from '../db.js';
import { eventBus } from './events.js';

export function buildProxyUrl(proxy) {
  if (!proxy || !proxy.host || !proxy.port) return null;
  const proto = (proxy.protocol || 'http').toLowerCase();
  const auth =
    proxy.username
      ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password || '')}@`
      : '';
  return `${proto}://${auth}${proxy.host}:${proxy.port}`;
}

export function buildPlaywrightProxy(proxy) {
  if (!proxy || !proxy.host || !proxy.port) return undefined;
  const proto = (proxy.protocol || 'http').toLowerCase();
  const cfg = {
    server: `${proto}://${proxy.host}:${proxy.port}`,
  };
  if (proxy.username) {
    cfg.username = proxy.username;
    cfg.password = proxy.password || '';
  }
  return cfg;
}

/**
 * Parses multi-line bulk proxy text.
 * Supports:
 *   host:port
 *   host:port:username:password
 *   protocol://user:pass@host:port
 *   host:port:user:pass|https://rotate-api-url
 */
export function parseProxyLines(rawText = '', defaults = {}) {
  const results = [];
  const defaultProtocol = (defaults.protocol || 'http').toLowerCase();
  const defaultType = defaults.type === 'rotating' ? 'rotating' : 'static';

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i];
    let rotateUrl = '';
    if (line.includes('|')) {
      const [mainPart, rotPart] = line.split('|');
      line = mainPart.trim();
      rotateUrl = (rotPart || '').trim();
    }

    let protocol = defaultProtocol;
    let host = '';
    let port = 0;
    let username = '';
    let password = '';

    try {
      if (line.includes('://')) {
        const parsed = new URL(line);
        protocol = parsed.protocol.replace(':', '').toLowerCase();
        host = parsed.hostname;
        port = Number(parsed.port);
        username = decodeURIComponent(parsed.username || '');
        password = decodeURIComponent(parsed.password || '');
      } else if (line.includes('@')) {
        const parsed = new URL(`${defaultProtocol}://${line}`);
        host = parsed.hostname;
        port = Number(parsed.port);
        username = decodeURIComponent(parsed.username || '');
        password = decodeURIComponent(parsed.password || '');
      } else {
        const parts = line.split(':');
        if (parts.length >= 2) {
          host = parts[0].trim();
          port = Number(parts[1].trim());
          if (parts.length >= 4) {
            username = parts[2].trim();
            password = parts.slice(3).join(':').trim();
          }
        }
      }
    } catch {
      continue;
    }

    if (host && port > 0 && port <= 65535) {
      results.push({
        name: `${defaults.namePrefix || 'Proxy'} ${host}:${port}`,
        type: rotateUrl ? 'rotating' : defaultType,
        protocol: ['http', 'https', 'socks5'].includes(protocol) ? protocol : 'http',
        host,
        port,
        username,
        password,
        rotate_url: rotateUrl || defaults.rotate_url || '',
        rotate_wait_sec: Number(defaults.rotate_wait_sec ?? 6),
      });
    }
  }
  return results;
}

function requestViaAgent(targetUrl, agent, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const isHttps = targetUrl.startsWith('https://');
    const mod = isHttps ? https : http;
    const req = mod.get(
      targetUrl,
      {
        agent,
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'TikTokStudioPro/1.0',
          Accept: 'application/json',
        },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(body);
          } else {
            reject(new Error(`HTTP ${res.statusCode}`));
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Kết nối proxy quá thời gian (timeout)'));
    });
    req.on('error', (err) => reject(err));
  });
}

export async function checkProxy(proxy) {
  const url = buildProxyUrl(proxy);
  if (!url) {
    return { live: false, error: 'Cấu hình proxy không hợp lệ' };
  }

  const agent =
    proxy.protocol === 'socks5'
      ? new SocksProxyAgent(url)
      : new HttpsProxyAgent(url);

  const startedAt = Date.now();
  let ip = '';
  let country = '';
  let isp = '';
  let live = false;
  let error = null;

  try {
    const raw = await requestViaAgent(
      'http://ip-api.com/json/?fields=status,query,country,countryCode,isp',
      agent,
      12000
    );
    const json = JSON.parse(raw);
    if (json.status === 'success' && json.query) {
      ip = json.query;
      country = json.countryCode ? `${json.country} (${json.countryCode})` : json.country || '';
      isp = json.isp || '';
      live = true;
    } else {
      throw new Error('Không đọc được IP từ ip-api');
    }
  } catch (err1) {
    try {
      const raw2 = await requestViaAgent('https://api.ipify.org?format=json', agent, 10000);
      const json2 = JSON.parse(raw2);
      if (json2.ip) {
        ip = json2.ip;
        live = true;
      } else {
        error = err1.message;
      }
    } catch (err2) {
      error = err2.message || err1.message || 'Proxy không phản hồi';
    }
  }

  const latencyMs = Date.now() - startedAt;
  const now = new Date().toISOString();
  const updated = dbApi.updateProxy(proxy.id, {
    status: live ? 'live' : 'dead',
    last_ip: live ? ip : proxy.last_ip || '',
    country: live ? country : proxy.country || '',
    latency_ms: live ? latencyMs : null,
    last_checked_at: now,
  });

  eventBus.broadcast('proxy:updated', updated);
  return { live, ip, country, isp, latencyMs, error, proxy: updated };
}

export async function rotateProxy(proxy, onLog = null) {
  if (!proxy) {
    throw new Error('Không tìm thấy proxy');
  }
  if (!proxy.rotate_url) {
    return { rotated: false, message: 'Proxy này là proxy tĩnh (không có URL xoay IP)', proxy };
  }

  if (onLog) onLog(`Đang gọi API xoay IP cho proxy "${proxy.name}"...`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let apiResponseText = '';

  try {
    const res = await fetch(proxy.rotate_url, {
      method: 'GET',
      signal: controller.signal,
      headers: { 'User-Agent': 'TikTokStudioPro/1.0' },
    });
    apiResponseText = (await res.text()).slice(0, 300);
    if (!res.ok) {
      throw new Error(`API xoay proxy trả về HTTP ${res.status}: ${apiResponseText}`);
    }
  } finally {
    clearTimeout(timer);
  }

  const waitSec = Math.max(1, Math.min(60, Number(proxy.rotate_wait_sec ?? 6)));
  if (onLog) onLog(`API xoay IP thành công. Chờ ${waitSec}s để IP mới ổn định...`);
  await new Promise((r) => setTimeout(r, waitSec * 1000));

  dbApi.updateProxy(proxy.id, { last_rotated_at: new Date().toISOString() });
  const check = await checkProxy(dbApi.getProxy(proxy.id));
  if (onLog) {
    onLog(
      check.live
        ? `IP mới sau khi xoay: ${check.ip} (${check.country || 'N/A'}, ${check.latencyMs}ms)`
        : `Cảnh báo: Không thể xác nhận IP mới sau khi xoay (${check.error})`
    );
  }

  return {
    rotated: true,
    apiResponse: apiResponseText,
    check,
    proxy: check.proxy,
  };
}
