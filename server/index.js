import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import {
  CLIENT_DIST_DIR,
  MUSIC_DIR,
  RENDERED_DIR,
  SCREENSHOTS_DIR,
  UPLOADS_DIR,
  ensureDataDirs,
} from './utils/paths.js';
import { closeBrowser as closeBuffBrowser } from './services/buff.js';
import { eventBus } from './services/events.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';
import { closeAllAccountBrowsers } from './services/tiktok.js';
import { registerRestartHandler, startUpdateChecker, stopUpdateChecker } from './services/updater.js';
import accountsRouter from './routes/accounts.js';
import buffRouter from './routes/buff.js';
import dashboardRouter from './routes/dashboard.js';
import musicRouter from './routes/music.js';
import postsRouter from './routes/posts.js';
import proxiesRouter from './routes/proxies.js';
import settingsRouter from './routes/settings.js';
import systemRouter from './routes/system.js';
import templatesRouter from './routes/templates.js';

ensureDataDirs();

const app = express();
const PORT = Number(process.env.PORT || 3456);

app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Static media routes (with range support for video/audio scrubbing)
app.use('/media/uploads', express.static(UPLOADS_DIR));
app.use('/media/music', express.static(MUSIC_DIR));
app.use('/media/rendered', express.static(RENDERED_DIR));
app.use('/media/screenshots', express.static(SCREENSHOTS_DIR));

// Server-Sent Events for realtime UI sync
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  eventBus.addClient(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on('close', () => clearInterval(heartbeat));
});

// REST API
app.use('/api/dashboard', dashboardRouter);
app.use('/api/accounts', accountsRouter);
app.use('/api/proxies', proxiesRouter);
app.use('/api/music', musicRouter);
app.use('/api/templates', templatesRouter);
app.use('/api/posts', postsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/buff', buffRouter);
app.use('/api/system', systemRouter);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Serve production Vite build when available
if (fs.existsSync(path.join(CLIENT_DIST_DIR, 'index.html'))) {
  app.use(express.static(CLIENT_DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/media/')) return next();
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('[API Error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Lỗi máy chủ nội bộ' });
});

const server = app.listen(PORT, () => {
  console.log(`\n🚀 TikTok Studio Pro đang chạy tại: http://localhost:${PORT}\n`);
  startScheduler();
  startUpdateChecker();
});

function gracefulShutdown(exitCode = 0) {
  stopScheduler();
  stopUpdateChecker();
  Promise.allSettled([closeBuffBrowser(), closeAllAccountBrowsers()]).finally(() => {
    server.close(() => process.exit(exitCode));
  });
  setTimeout(() => process.exit(exitCode), 3000).unref();
}

registerRestartHandler((code) => gracefulShutdown(code));

process.on('SIGINT', () => gracefulShutdown(0));
process.on('SIGTERM', () => gracefulShutdown(0));
