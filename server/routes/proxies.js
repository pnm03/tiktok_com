import { Router } from 'express';
import { dbApi } from '../db.js';
import { eventBus } from '../services/events.js';
import { checkProxy, parseProxyLines, rotateProxy } from '../services/proxy.js';

const router = Router();

router.get('/', (_req, res) => {
  res.json(dbApi.listProxies());
});

router.post('/', (req, res) => {
  try {
    const body = req.body || {};
    if (!body.host || !body.port) {
      return res.status(400).json({ error: 'Vui lòng nhập Host và Port của proxy.' });
    }
    const proxy = dbApi.createProxy(body);
    eventBus.broadcast('proxy:updated', proxy);
    res.status(201).json(proxy);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/bulk', (req, res) => {
  try {
    const { text, protocol = 'http', type = 'static', rotate_url = '', rotate_wait_sec = 6, namePrefix = 'Proxy' } =
      req.body || {};
    const parsed = parseProxyLines(text, { protocol, type, rotate_url, rotate_wait_sec, namePrefix });
    if (parsed.length === 0) {
      return res.status(400).json({ error: 'Không đọc được dòng proxy hợp lệ nào. Định dạng: host:port hoặc host:port:user:pass' });
    }
    const created = parsed.map((item) => dbApi.createProxy(item));
    eventBus.broadcast('proxy:bulk_created', { count: created.length });
    res.status(201).json({ count: created.length, proxies: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id', (req, res) => {
  try {
    const updated = dbApi.updateProxy(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: 'Không tìm thấy proxy.' });
    eventBus.broadcast('proxy:updated', updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  const ok = dbApi.deleteProxy(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Không tìm thấy proxy.' });
  eventBus.broadcast('proxy:deleted', { id: req.params.id });
  res.json({ ok: true });
});

router.post('/:id/check', async (req, res) => {
  try {
    const proxy = dbApi.getProxy(req.params.id);
    if (!proxy) return res.status(404).json({ error: 'Không tìm thấy proxy.' });
    const result = await checkProxy(proxy);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/check-all', async (_req, res) => {
  try {
    const list = dbApi.listProxies();
    const results = [];
    // Run in batches of 5 so we don't overload sockets
    for (let i = 0; i < list.length; i += 5) {
      const batch = list.slice(i, i + 5);
      const batchRes = await Promise.all(batch.map((p) => checkProxy(p)));
      results.push(...batchRes);
    }
    res.json({ checked: results.length, results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/rotate', async (req, res) => {
  try {
    const proxy = dbApi.getProxy(req.params.id);
    if (!proxy) return res.status(404).json({ error: 'Không tìm thấy proxy.' });
    const result = await rotateProxy(proxy);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
