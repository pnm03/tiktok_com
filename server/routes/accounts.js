import fs from 'node:fs';
import { Router } from 'express';
import { dbApi } from '../db.js';
import { eventBus } from '../services/events.js';
import {
  checkAccountSession,
  closeAccountBrowser,
  isAccountBrowserOpen,
  openLoginBrowser,
} from '../services/tiktok.js';

const router = Router();

router.get('/', (_req, res) => {
  const accounts = dbApi.listAccounts().map((a) => ({
    ...a,
    browser_open: isAccountBrowserOpen(a.id),
  }));
  res.json(accounts);
});

router.post('/', (req, res) => {
  try {
    const { name, username, group_name, proxy_id, avatar_color, notes } = req.body || {};
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Vui lòng nhập tên gợi nhớ cho tài khoản.' });
    }
    const account = dbApi.createAccount({ name, username, group_name, proxy_id, avatar_color, notes });
    eventBus.broadcast('account:updated', account);
    res.status(201).json(account);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id', (req, res) => {
  try {
    const updated = dbApi.updateAccount(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    eventBus.broadcast('account:updated', updated);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const account = dbApi.getAccount(req.params.id);
    if (!account) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    await closeAccountBrowser(account.id);
    dbApi.deleteAccount(account.id);
    if (account.profile_dir && fs.existsSync(account.profile_dir)) {
      fs.rmSync(account.profile_dir, { recursive: true, force: true });
    }
    eventBus.broadcast('account:deleted', { id: account.id });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/open-login', async (req, res) => {
  try {
    const account = await openLoginBrowser(req.params.id);
    res.json({ ok: true, account });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/close-browser', async (req, res) => {
  try {
    await closeAccountBrowser(req.params.id);
    const updated = dbApi.updateAccount(req.params.id, { status: 'ready' });
    eventBus.broadcast('account:updated', updated);
    res.json({ ok: true, account: updated });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/:id/check-session', async (req, res) => {
  try {
    const result = await checkAccountSession(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
