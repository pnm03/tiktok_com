import { Router } from 'express';
import { dbApi } from '../db.js';
import { getSchedulerStatus } from '../services/scheduler.js';

const router = Router();

router.get('/stats', (_req, res) => {
  const stats = dbApi.getDashboardStats();
  res.json({
    ...stats,
    scheduler: getSchedulerStatus(),
  });
});

export default router;
