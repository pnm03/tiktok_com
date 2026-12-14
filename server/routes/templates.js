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

router.post('/bulk', (req, res) => {
  try {
    const { text = '', category = 'Mẫu nhanh', extraTags = '' } = req.body || {};
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      return res.status(400).json({ error: 'Chưa có dòng mẫu caption nào để lưu.' });
    }

    const extraList = (String(extraTags || '').match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.toLowerCase());
    const created = [];

    for (const line of lines) {
      const foundTags = line.match(/#[\p{L}\p{N}_]+/gu) || [];
      const captionBody = line
        .replace(/#[\p{L}\p{N}_]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!captionBody) continue;

      const mergedSet = new Set();
      const mergedTags = [];
      for (const tag of [...foundTags, ...extraList]) {
        const lower = tag.toLowerCase();
        if (!mergedSet.has(lower)) {
          mergedSet.add(lower);
          mergedTags.push(tag.startsWith('#') ? tag : `#${tag}`);
        }
      }

      const shortName = captionBody.length > 42 ? `${captionBody.slice(0, 42)}…` : captionBody;
      const tpl = dbApi.createTemplate({
        name: shortName,
        category: category || 'Mẫu nhanh',
        caption: captionBody,
        hashtags: mergedTags.join(' '),
      });
      created.push(tpl);
    }

    if (created.length === 0) {
      return res.status(400).json({ error: 'Không tách được nội dung caption hợp lệ từ dữ liệu nhập.' });
    }
    res.status(201).json({ ok: true, count: created.length, templates: created });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Lưu danh sách mẫu thất bại.' });
  }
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
