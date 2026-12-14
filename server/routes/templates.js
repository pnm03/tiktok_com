import { Router } from 'express';
import { dbApi } from '../db.js';
import { previewSpintax } from '../utils/spintax.js';

const router = Router();

router.get('/', (_req, res) => {
  res.json(dbApi.listTemplates());
});

router.post('/', (req, res) => {
  const { name, category, caption, hashtags } = req.body || {};
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Vui lòng nhập tên mẫu caption.' });
  }
  const tpl = dbApi.createTemplate({ name, category, caption, hashtags });
  res.status(201).json(tpl);
});

router.put('/:id', (req, res) => {
  const updated = dbApi.updateTemplate(req.params.id, req.body || {});
  if (!updated) return res.status(404).json({ error: 'Không tìm thấy mẫu caption.' });
  res.json(updated);
});

router.delete('/:id', (req, res) => {
  const ok = dbApi.deleteTemplate(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Không tìm thấy mẫu caption.' });
  res.json({ ok: true });
});

router.post('/preview-spintax', (req, res) => {
  const { caption = '', count = 3 } = req.body || {};
  res.json({ variants: previewSpintax(caption, Math.min(8, Math.max(1, Number(count)))) });
});

export default router;
