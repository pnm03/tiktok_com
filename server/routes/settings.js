import { Router } from 'express';
import { dbApi } from '../db.js';
import { scanQueue } from '../services/scheduler.js';

const router = Router();

router.get('/', (_req, res) => {
  res.json(dbApi.getSettings());
});

router.put('/', (req, res) => {
  const updated = dbApi.updateSettings(req.body || {});
  setImmediate(scanQueue);
  res.json(updated);
});

export default router;
