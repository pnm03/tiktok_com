import { Router } from 'express';
import { applyUpdate, checkForUpdates } from '../services/updater.js';

const router = Router();

router.get('/update-status', async (req, res) => {
  try {
    const force = req.query.force === '1' || req.query.force === 'true';
    const info = await checkForUpdates({ force });
    res.json(info);
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Không kiểm tra được cập nhật.' });
  }
});

router.post('/update-now', async (_req, res) => {
  try {
    const result = await applyUpdate();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Cập nhật thất bại.' });
  }
});

export default router;
