import { Router } from 'express';
import { dbApi } from '../db.js';
import { eventBus } from '../services/events.js';
import { executeBuffScheduleJob, scanBuffSchedules } from '../services/scheduler.js';
import {
  closeBrowser,
  getAvailableServices,
  getBaseUrl,
  getConfig,
  getStatus,
  invalidateConfig,
  isBrowserOpen,
  normalizeServicePath,
  openLogin,
  placeOrder,
  scheduleAutoClose,
} from '../services/buff.js';

const router = Router();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(res, err, code = 400) {
  res.status(code).json({ error: err && err.message ? err.message : String(err) });
}

function csvCell(v) {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

router.get('/status', async (req, res) => {
  try {
    const servicePath = typeof req.query.servicePath === 'string' ? req.query.servicePath : '';
    res.json(await getStatus(servicePath));
  } catch (err) {
    fail(res, err, 500);
  }
});

router.post('/login', async (_req, res) => {
  try {
    const info = await openLogin();
    res.json({ ok: true, ...info });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/close', async (_req, res) => {
  try {
    res.json(await closeBrowser());
  } catch (err) {
    fail(res, err);
  }
});

router.get('/services', async (req, res) => {
  try {
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    const servicePath = typeof req.query.servicePath === 'string' ? req.query.servicePath : '';
    const cfg = await getConfig({ force, servicePath });
    res.json({
      baseUrl: getBaseUrl(),
      browserOpen: isBrowserOpen(),
      loggedIn: cfg.loggedIn,
      balance: cfg.balance,
      user: cfg.user,
      serviceName: cfg.serviceName,
      servicePath: cfg.servicePath,
      availableServices: cfg.availableServices || getAvailableServices(),
      version: cfg.version,
      fetchedAt: cfg.fetchedAt,
      maps: cfg.maps,
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/config', (req, res) => {
  try {
    const patch = {};
    const { baseUrl, servicePath, headless, closeAfterOrder } = req.body || {};
    if (typeof baseUrl === 'string' && baseUrl.trim()) patch.buff_base_url = baseUrl.trim();
    if (typeof servicePath === 'string' && servicePath.trim()) {
      patch.buff_service_path = normalizeServicePath(servicePath) || servicePath.trim();
    }
    if (typeof headless !== 'undefined') patch.buff_headless = headless ? 'true' : 'false';
    if (typeof closeAfterOrder !== 'undefined') patch.buff_close_after_order = closeAfterOrder ? 'true' : 'false';
    dbApi.updateSettings(patch);
    invalidateConfig();
    eventBus.broadcast('buff:status', { configUpdated: true });
    res.json(dbApi.getSettings());
  } catch (err) {
    fail(res, err);
  }
});

router.get('/orders', (req, res) => {
  try {
    const limit = Number(req.query.limit) || 50;
    const offset = Number(req.query.offset) || 0;
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const servicePath = typeof req.query.servicePath === 'string' ? req.query.servicePath : '';
    const postId = typeof req.query.postId === 'string' ? req.query.postId : '';
    const targetUrl = typeof req.query.targetUrl === 'string' ? req.query.targetUrl : '';
    const opts = { offset, status, q, servicePath, postId, targetUrl };
    res.json({
      orders: dbApi.listBuffOrders(limit, opts),
      total: dbApi.countBuffOrders(opts),
      stats: dbApi.buffOrderStats(),
    });
  } catch (err) {
    fail(res, err);
  }
});

router.get('/orders/export.csv', (req, res) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const servicePath = typeof req.query.servicePath === 'string' ? req.query.servicePath : '';
    const rows = dbApi.listBuffOrders(500, { status, q, servicePath });

    const header = [
      'Thoi gian',
      'Dich vu',
      'Server',
      'Link',
      'So luong',
      'Don gia',
      'Tong tien',
      'Trang thai',
      'Ma don web',
      'Thong bao',
    ];
    const lines = [header.map(csvCell).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.created_at,
          r.service_title || r.service_path || '',
          r.service_name,
          r.target_url,
          r.quantity,
          r.unit_price,
          r.total_price,
          r.status,
          r.remote_order_id || '',
          r.message || '',
        ]
          .map(csvCell)
          .join(',')
      );
    }

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="lich-su-buff-${stamp}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (err) {
    fail(res, err, 500);
  }
});

router.post('/order', async (req, res) => {
  try {
    const body = req.body || {};
    const mapId = Number(body.mapId || body.service_map_id);
    const quantity = Number(body.quantity);
    const postId = body.postId || null;
    const servicePath = typeof body.servicePath === 'string' ? body.servicePath : '';

    const links =
      Array.isArray(body.urls) && body.urls.length > 0
        ? body.urls
        : Array.isArray(body.links) && body.links.length > 0
          ? body.links
          : [body.url || body.link];

    const cleaned = links.map((l) => String(l || '').trim()).filter(Boolean);

    if (cleaned.length === 0) throw new Error('Chưa có link video TikTok nào.');
    if (!mapId) throw new Error('Chưa chọn server buff.');

    const delaySec = Math.max(0, Math.min(60, Number(dbApi.getSettings().buff_delay_sec) || 0));
    const results = [];

    for (let i = 0; i < cleaned.length; i += 1) {
      try {
        const order = await placeOrder({ url: cleaned[i], mapId, quantity, postId, servicePath });
        const ok = order && order.status === 'success';
        results.push({
          ok,
          url: cleaned[i],
          order,
          message: (order && order.message) || (ok ? 'Đã đặt đơn' : 'Không đặt được đơn'),
        });
      } catch (err) {
        results.push({ ok: false, url: cleaned[i], message: err.message || String(err) });
      }
      if (i < cleaned.length - 1 && delaySec > 0) await sleep(delaySec * 1000);
    }

    // Chỉ tự đóng Chrome nếu người dùng chủ động bật tuỳ chọn này trong Cấu hình
    scheduleAutoClose();

    const successCount = results.filter((r) => r.ok).length;
    res.json({
      ok: successCount === results.length,
      successCount,
      failedCount: results.length - successCount,
      results,
      stats: dbApi.buffOrderStats(),
      orders: dbApi.listBuffOrders(20),
    });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/orders/:id/retry', async (req, res) => {
  try {
    const order = dbApi.getBuffOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'Không tìm thấy đơn buff này.' });
    const result = await placeOrder({
      url: order.target_url,
      mapId: order.service_map_id,
      quantity: order.quantity,
      postId: order.post_id,
      servicePath: order.service_path || '',
      note: 'Đặt lại',
    });
    scheduleAutoClose();
    res.json({ ok: result.status === 'success', order: result });
  } catch (err) {
    fail(res, err);
  }
});

router.delete('/orders/:id', (req, res) => {
  try {
    const row = dbApi.getBuffOrder(req.params.id);
    if (!row) return res.status(404).json({ error: 'Không tìm thấy đơn.' });
    dbApi.raw.prepare('DELETE FROM buff_orders WHERE id = ?').run(req.params.id);
    eventBus.broadcast('buff:order', { deleted: req.params.id });
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

/* ============ Lịch hẹn buff tự động ============ */

router.get('/schedules', (req, res) => {
  try {
    const limit = Number(req.query.limit) || 100;
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const postId = typeof req.query.postId === 'string' ? req.query.postId : '';
    const targetUrl = typeof req.query.targetUrl === 'string' ? req.query.targetUrl : '';
    res.json({
      schedules: dbApi.listBuffSchedules(limit, { status, postId, targetUrl }),
    });
  } catch (err) {
    fail(res, err, 500);
  }
});

router.post('/schedules', async (req, res) => {
  try {
    const body = req.body || {};
    const mapId = Number(body.mapId || body.service_map_id);
    const quantity = Math.round(Number(body.quantity) || 0);
    const postId = body.postId || null;
    const servicePath = normalizeServicePath(body.servicePath || '') || '/services/dich-vu-tiktok/tiktok-views-xu-huong';
    const scheduledDate = body.scheduledAt ? new Date(body.scheduledAt) : null;

    if (!scheduledDate || Number.isNaN(scheduledDate.getTime())) {
      throw new Error('Vui lòng chọn ngày giờ hẹn buff hợp lệ.');
    }
    if (!mapId) throw new Error('Chưa chọn server buff.');
    if (!quantity || quantity < 1) throw new Error('Số lượng buff không hợp lệ.');

    const links =
      Array.isArray(body.urls) && body.urls.length > 0
        ? body.urls
        : Array.isArray(body.links) && body.links.length > 0
          ? body.links
          : [body.url || body.link];
    const cleaned = links.map((l) => String(l || '').trim()).filter(Boolean);
    if (cleaned.length === 0) throw new Error('Chưa có link video TikTok nào.');

    const unitPrice = Number(body.unitPrice) || 0;
    const totalPrice = Math.ceil(unitPrice * quantity * 100) / 100;
    const verifyPublic = body.verifyPublic !== false;
    const created = [];

    for (let i = 0; i < cleaned.length; i += 1) {
      const targetTime = new Date(scheduledDate.getTime() + i * 5000).toISOString();
      const row = dbApi.createBuffSchedule({
        post_id: postId,
        target_url: cleaned[i],
        service_path: servicePath,
        service_title: body.serviceTitle || '',
        service_map_id: mapId,
        service_name: body.serviceName || `Server #${mapId}`,
        quantity,
        unit_price: unitPrice,
        total_price: totalPrice,
        scheduled_at: targetTime,
        verify_public: verifyPublic,
      });
      created.push(row);
      eventBus.broadcast('buff:schedule', row);
    }

    setImmediate(scanBuffSchedules);
    res.status(201).json({ ok: true, count: created.length, schedules: created });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/schedules/:id/run-now', async (req, res) => {
  try {
    const sched = dbApi.getBuffSchedule(req.params.id);
    if (!sched) return res.status(404).json({ error: 'Không tìm thấy lịch buff này.' });
    const updated = await executeBuffScheduleJob(sched.id, {
      force: true,
      skipVerify: Boolean(req.body?.skipVerify),
    });
    res.json({ ok: updated?.status === 'completed', schedule: updated });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/schedules/:id/cancel', (req, res) => {
  try {
    const sched = dbApi.getBuffSchedule(req.params.id);
    if (!sched) return res.status(404).json({ error: 'Không tìm thấy lịch buff.' });
    const updated = dbApi.updateBuffSchedule(sched.id, {
      status: 'cancelled',
      last_error: 'Đã hủy bởi người dùng.',
    });
    eventBus.broadcast('buff:schedule', updated);
    res.json({ ok: true, schedule: updated });
  } catch (err) {
    fail(res, err);
  }
});

router.delete('/schedules/:id', (req, res) => {
  try {
    const ok = dbApi.deleteBuffSchedule(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Không tìm thấy lịch buff.' });
    eventBus.broadcast('buff:schedule', { deleted: req.params.id });
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

export default router;
