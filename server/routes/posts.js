import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { dbApi } from '../db.js';
import { MUSIC_DIR, RENDERED_DIR, SCREENSHOTS_DIR, UPLOADS_DIR, ensureDataDirs, safeFilename } from '../utils/paths.js';
import { buildFinalCaption } from '../utils/spintax.js';
import { eventBus } from '../services/events.js';
import { preparePostVideo, probeMedia } from '../services/media.js';
import { downloadOnlinePreview } from '../services/music.js';
import { resumePostAfterCaptcha, scanQueue } from '../services/scheduler.js';
import { deleteVideosOnTikTokStudio, syncAccountEngagement } from '../services/tiktok.js';

ensureDataDirs();

const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => cb(null, safeFilename(file.originalname)),
  }),
  limits: { fileSize: 500 * 1024 * 1024, files: 35 },
});

const router = Router();

router.get('/', (req, res) => {
  const { status, accountId, limit } = req.query;
  res.json(dbApi.listPosts({ status, accountId, limit }));
});

router.get('/engagement', (req, res) => {
  try {
    const accountId = String(req.query.accountId || 'all');
    res.json(dbApi.getEngagementSummary({ accountId }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sync-engagement', async (req, res) => {
  try {
    const requestedIds = Array.isArray(req.body?.accountIds) ? req.body.accountIds.filter(Boolean) : [];
    const accounts = dbApi.listAccounts();
    const targets =
      requestedIds.length > 0
        ? accounts.filter((a) => requestedIds.includes(a.id))
        : accounts.filter((a) => a.status === 'ready');

    if (targets.length === 0) {
      return res.status(400).json({
        error: 'Chưa có tài khoản TikTok nào ở trạng thái Đã đăng nhập để lấy dữ liệu Tym & Bình luận.',
      });
    }

    const synced = [];
    const errors = [];
    for (const acc of targets) {
      try {
        const r = await syncAccountEngagement(acc.id);
        synced.push({ accountId: acc.id, accountName: acc.name, count: r.count });
      } catch (err) {
        errors.push({ accountId: acc.id, accountName: acc.name, error: err.message });
      }
    }

    const filterAcc = requestedIds.length === 1 ? requestedIds[0] : 'all';
    const data = dbApi.getEngagementSummary({ accountId: filterAcc });
    res.json({
      synced,
      errors,
      ...data,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/upload-media', mediaUpload.array('files', 35), async (req, res) => {
  try {
    const files = req.files || [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 ảnh hoặc video.' });
    }

    const uploaded = [];
    for (const f of files) {
      const absPath = path.join(UPLOADS_DIR, f.filename);
      const isVideo = f.mimetype.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi)$/i.test(f.originalname);
      const probe = isVideo ? await probeMedia(absPath) : null;
      uploaded.push({
        filename: f.filename,
        originalName: f.originalname,
        mimeType: f.mimetype,
        size: f.size,
        kind: isVideo ? 'video' : 'image',
        url: `/media/uploads/${f.filename}`,
        duration: probe?.duration || 0,
        width: probe?.width || 0,
        height: probe?.height || 0,
      });
    }

    res.status(201).json({ files: uploaded });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Render a quick local preview video (e.g. from images + music or video + music)
 * so the user can watch/listen to the exact output before publishing!
 */
router.post('/preview-render', async (req, res) => {
  try {
    const {
      media_type,
      media_files = [],
      slideshow_config = {},
      music_mode = 'none',
      music_config = {},
      anti_duplicate = false,
    } = req.body || {};

    if (!media_files.length) {
      return res.status(400).json({ error: 'Chưa có file ảnh hoặc video để tạo bản xem trước.' });
    }

    let musicFilePath = null;
    if (music_mode === 'local_mix' && music_config?.trackId) {
      const track = dbApi.getMusic(music_config.trackId);
      if (track) musicFilePath = path.join(MUSIC_DIR, track.file_path);
    } else if (music_mode === 'online_mix' && music_config?.previewUrl) {
      const dl = await downloadOnlinePreview({
        previewUrl: music_config.previewUrl,
        title: music_config.title || 'preview',
        artist: music_config.artist || '',
        source: music_config.source || 'itunes',
        saveToLibrary: false,
      });
      musicFilePath = dl.absPath;
    }

    const { outputFilename } = await preparePostVideo({
      postId: `preview_${Date.now()}`,
      mediaType: media_type,
      mediaFiles: media_files,
      slideshowConfig: slideshow_config,
      musicMode: music_mode,
      musicFilePath,
      musicConfig: music_config,
      antiDuplicate: Boolean(anti_duplicate),
    });

    res.json({
      filename: outputFilename,
      url: `/media/rendered/${outputFilename}`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', (req, res) => {
  try {
    const body = req.body || {};
    const accountIds = Array.isArray(body.account_ids) && body.account_ids.length
      ? body.account_ids
      : body.account_id
        ? [body.account_id]
        : [];

    if (accountIds.length === 0) {
      return res.status(400).json({ error: 'Vui lòng chọn ít nhất 1 tài khoản TikTok để đăng.' });
    }
    if (!Array.isArray(body.media_files) || body.media_files.length === 0) {
      return res.status(400).json({ error: 'Vui lòng tải lên ít nhất 1 ảnh hoặc video.' });
    }

    const postMode = body.post_mode || 'now';
    const staggerMinutes = Math.max(0, Number(body.stagger_minutes || 0));
    const baseScheduledTime = body.scheduled_at ? new Date(body.scheduled_at) : null;

    if ((postMode === 'local_schedule' || postMode === 'tiktok_schedule') && (!baseScheduledTime || Number.isNaN(baseScheduledTime.getTime()))) {
      return res.status(400).json({ error: 'Vui lòng chọn ngày giờ hẹn đăng hợp lệ.' });
    }

    if (postMode === 'tiktok_schedule') {
      const diffMin = (baseScheduledTime.getTime() - Date.now()) / 60000;
      if (diffMin < 15) {
        return res.status(400).json({ error: 'Lên lịch trực tiếp trên TikTok Studio phải cách hiện tại tối thiểu 15 phút.' });
      }
      if (diffMin > 10 * 24 * 60) {
        return res.status(400).json({ error: 'Lên lịch trên TikTok Studio tối đa 10 ngày. Hãy chọn "Hẹn giờ trên máy" nếu cần hẹn xa hơn.' });
      }
    }

    const batchId = accountIds.length > 1 ? crypto.randomUUID() : null;
    const createdPosts = [];

    for (let i = 0; i < accountIds.length; i += 1) {
      const accountId = accountIds[i];
      let scheduledIso = null;
      let effectiveMode = postMode;

      if (baseScheduledTime) {
        const dt = new Date(baseScheduledTime.getTime() + i * staggerMinutes * 60000);
        scheduledIso = dt.toISOString();
      } else if (postMode === 'now' && staggerMinutes > 0 && i > 0) {
        // Stagger multiple accounts even when posting now!
        effectiveMode = 'local_schedule';
        scheduledIso = new Date(Date.now() + i * staggerMinutes * 60000).toISOString();
      }

      const captionFinal = buildFinalCaption(body.caption_raw || '', body.hashtags || '');

      const post = dbApi.createPost({
        batch_id: batchId,
        account_id: accountId,
        media_type: body.media_type || 'video',
        media_files: body.media_files,
        slideshow_config: body.slideshow_config || {},
        caption_raw: body.caption_raw || '',
        caption_final: captionFinal,
        hashtags: body.hashtags || '',
        music_mode: body.music_mode || 'none',
        music_config: body.music_config || {},
        buff_config: body.buff_config || {},
        post_mode: effectiveMode,
        scheduled_at: scheduledIso,
        privacy: body.privacy || 'public',
        allow_comment: body.allow_comment !== false,
        allow_duet: body.allow_duet !== false,
        allow_stitch: body.allow_stitch !== false,
        anti_duplicate: Boolean(body.anti_duplicate),
      });

      createdPosts.push(post);
      eventBus.broadcast('post:created', post);
    }

    setImmediate(scanQueue);
    res.status(201).json({ count: createdPosts.length, posts: createdPosts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/run-now', (req, res) => {
  const post = dbApi.getPost(req.params.id);
  if (!post) return res.status(404).json({ error: 'Không tìm thấy tác vụ.' });
  const updated = dbApi.appendPostLog(post.id, 'Kích hoạt chạy ngay thủ công.', 'info', {
    status: 'queued',
    step: 'Đang chờ chạy ngay...',
    progress: 0,
    error_message: null,
  });
  eventBus.broadcast('post:updated', updated);
  setImmediate(scanQueue);
  res.json(updated);
});

router.post('/:id/retry', (req, res) => {
  const post = dbApi.getPost(req.params.id);
  if (!post) return res.status(404).json({ error: 'Không tìm thấy tác vụ.' });
  const updated = dbApi.appendPostLog(post.id, 'Đã đưa vào hàng đợi để thử đăng lại.', 'info', {
    status: 'queued',
    step: 'Đang xếp hàng thử lại...',
    progress: 0,
    error_message: null,
  });
  eventBus.broadcast('post:updated', updated);
  setImmediate(scanQueue);
  res.json(updated);
});

router.post('/:id/resume-captcha', (req, res) => {
  const ok = resumePostAfterCaptcha(req.params.id);
  if (!ok) {
    return res.status(400).json({ error: 'Tác vụ này hiện không ở trạng thái chờ xác minh CAPTCHA.' });
  }
  res.json({ ok: true });
});

router.post('/:id/cancel', (req, res) => {
  const post = dbApi.getPost(req.params.id);
  if (!post) return res.status(404).json({ error: 'Không tìm thấy tác vụ.' });
  const updated = dbApi.appendPostLog(post.id, 'Tác vụ đã bị hủy bởi người dùng.', 'warn', {
    status: 'cancelled',
    step: 'Đã hủy',
  });
  eventBus.broadcast('post:updated', updated);
  res.json(updated);
});

function cleanupLocalPostAssets(post, removeUploads = false) {
  try {
    if (post.rendered_file) {
      const abs = path.join(RENDERED_DIR, post.rendered_file);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    }
    if (post.screenshot_file) {
      const absShot = path.join(SCREENSHOTS_DIR, post.screenshot_file);
      if (fs.existsSync(absShot)) fs.unlinkSync(absShot);
    }
    if (removeUploads && Array.isArray(post.media_files)) {
      for (const mf of post.media_files) {
        if (!mf?.filename) continue;
        const stillUsed = dbApi.raw
          .prepare('SELECT COUNT(*) AS c FROM posts WHERE id != ? AND media_files LIKE ?')
          .get(post.id, `%${mf.filename}%`)?.c;
        if (!stillUsed) {
          const absUp = path.isAbsolute(mf.filename) ? mf.filename : path.join(UPLOADS_DIR, mf.filename);
          if (fs.existsSync(absUp)) fs.unlinkSync(absUp);
        }
      }
    }
  } catch {
    // ignore file cleanup errors
  }
}

router.post('/batch-delete', async (req, res) => {
  try {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = [...new Set(rawIds.map((x) => String(x || '').trim()).filter(Boolean))];
    const mode = req.body?.mode === 'schedule' ? 'schedule' : 'video';
    const deleteRemote = req.body?.deleteRemote !== false;

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Chưa chọn bài nào để xóa.' });
    }

    const posts = ids.map((id) => dbApi.getPost(id)).filter(Boolean);
    if (posts.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy bài đăng nào phù hợp.' });
    }

    if (mode === 'schedule') {
      const eligible = posts.filter((p) => p.status !== 'completed' && p.status !== 'processing');
      if (eligible.length === 0) {
        return res.status(400).json({
          error: 'Bài đã đăng lên kênh rồi thì không thể xóa lịch đăng — hãy chọn "Xóa video"!',
        });
      }

      const deletedIds = [];
      for (const p of eligible) {
        dbApi.raw.prepare("DELETE FROM buff_schedules WHERE post_id = ? AND status = 'scheduled'").run(p.id);
        cleanupLocalPostAssets(p, false);
        dbApi.deletePost(p.id);
        deletedIds.push(p.id);
        eventBus.broadcast('post:deleted', { id: p.id });
      }
      eventBus.broadcast('buff:schedule', { batchDeleted: true });

      return res.json({
        ok: true,
        mode: 'schedule',
        deletedCount: deletedIds.length,
        skippedCount: posts.length - deletedIds.length,
        deletedIds,
      });
    }

    // mode === 'video': Xóa video trên kênh TikTok Studio (với các bài đã đăng) + xóa file & dữ liệu trên máy
    const remoteErrors = new Map();
    if (deleteRemote) {
      const byAccount = new Map();
      for (const p of posts) {
        if (p.status === 'completed' && p.post_mode !== 'draft' && p.account_id) {
          const arr = byAccount.get(p.account_id) || [];
          arr.push(p);
          byAccount.set(p.account_id, arr);
        }
      }

      for (const [accountId, accPosts] of byAccount.entries()) {
        try {
          const remoteRes = await deleteVideosOnTikTokStudio(accountId, accPosts);
          for (const r of remoteRes) {
            if (!r.ok) {
              remoteErrors.set(r.postId, r.message || 'Không xóa được video trên TikTok Studio.');
            }
          }
        } catch (err) {
          for (const p of accPosts) {
            remoteErrors.set(p.id, err?.message || 'Lỗi kết nối TikTok Studio khi xóa video.');
          }
        }
      }
    }

    const deletedIds = [];
    const failed = [];
    const touchedAccounts = new Set();

    for (const p of posts) {
      if (p.status === 'processing') {
        failed.push({ id: p.id, error: 'Bài đang trong quá trình đăng, vui lòng đợi xong.' });
        continue;
      }
      if (remoteErrors.has(p.id)) {
        failed.push({ id: p.id, error: remoteErrors.get(p.id) });
        continue;
      }

      const itemMatch = String(p.tiktok_url || '').match(/\/(?:video|photo)\/(\d+)/);
      if (itemMatch && p.account_id) {
        dbApi.raw
          .prepare('DELETE FROM channel_videos WHERE account_id = ? AND item_id = ?')
          .run(p.account_id, itemMatch[1]);
        touchedAccounts.add(p.account_id);
      }

      dbApi.raw.prepare("DELETE FROM buff_schedules WHERE post_id = ? AND status = 'scheduled'").run(p.id);
      cleanupLocalPostAssets(p, true);
      dbApi.deletePost(p.id);
      deletedIds.push(p.id);
      eventBus.broadcast('post:deleted', { id: p.id });
    }

    if (touchedAccounts.size > 0) {
      eventBus.broadcast('engagement:updated', { deleted: deletedIds.length });
    }
    eventBus.broadcast('buff:schedule', { batchDeleted: true });

    res.json({
      ok: failed.length === 0,
      mode: 'video',
      deletedCount: deletedIds.length,
      failedCount: failed.length,
      deletedIds,
      failed,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Xóa video thất bại.' });
  }
});

router.delete('/:id', (req, res) => {
  const post = dbApi.getPost(req.params.id);
  if (!post) return res.status(404).json({ error: 'Không tìm thấy tác vụ.' });
  if (post.rendered_file) {
    const abs = path.join(RENDERED_DIR, post.rendered_file);
    if (fs.existsSync(abs)) fs.unlinkSync(abs);
  }
  dbApi.deletePost(post.id);
  eventBus.broadcast('post:deleted', { id: post.id });
  res.json({ ok: true });
});

export default router;
