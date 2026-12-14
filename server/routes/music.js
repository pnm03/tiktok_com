import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { dbApi } from '../db.js';
import { MUSIC_DIR, UPLOADS_DIR, ensureDataDirs, safeFilename } from '../utils/paths.js';
import { probeMedia } from '../services/media.js';
import {
  downloadOnlinePreview,
  importExtractedVideoAudio,
  searchOnlineMusic,
} from '../services/music.js';

ensureDataDirs();

const audioUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, MUSIC_DIR),
    filename: (_req, file, cb) => cb(null, safeFilename(file.originalname)),
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const videoExtractUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => cb(null, safeFilename(file.originalname)),
  }),
  limits: { fileSize: 300 * 1024 * 1024 },
});

const router = Router();

router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const source = String(req.query.source || 'all');
    if (!q) return res.json([]);
    const results = await searchOnlineMusic(q, source);
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: `Không thể tìm nhạc online: ${err.message}` });
  }
});

router.get('/library', (_req, res) => {
  res.json(dbApi.listMusic());
});

router.post('/upload', audioUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Vui lòng chọn file âm thanh (.mp3, .wav, .m4a).' });
    const absPath = path.join(MUSIC_DIR, req.file.filename);
    const info = await probeMedia(absPath);
    const defaultTitle = path.basename(req.file.originalname, path.extname(req.file.originalname));
    const track = dbApi.createMusic({
      title: req.body?.title?.trim() || defaultTitle,
      artist: req.body?.artist?.trim() || 'Kho cá nhân',
      source: 'local',
      file_path: req.file.filename,
      duration_sec: info.duration || 0,
      tags: req.body?.tags || '',
    });
    res.status(201).json(track);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/extract-video', videoExtractUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Vui lòng chọn file video mẫu để tách nhạc.' });
    const absVideo = path.join(UPLOADS_DIR, req.file.filename);
    const defaultTitle = path.basename(req.file.originalname, path.extname(req.file.originalname));
    try {
      const track = await importExtractedVideoAudio({
        videoPath: absVideo,
        title: req.body?.title?.trim() || defaultTitle,
        artist: req.body?.artist?.trim() || 'Tách từ video mẫu',
        tags: req.body?.tags || 'tách nhạc',
      });
      res.status(201).json(track);
    } finally {
      // Remove temporary video file after audio extraction
      if (fs.existsSync(absVideo)) fs.unlinkSync(absVideo);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/save-online', async (req, res) => {
  try {
    const { previewUrl, title, artist, artworkUrl, source, tags } = req.body || {};
    if (!previewUrl) return res.status(400).json({ error: 'Thiếu đường dẫn nghe thử của bài nhạc.' });
    const result = await downloadOnlinePreview({
      previewUrl,
      title,
      artist,
      artworkUrl,
      source: source || 'itunes',
      tags: tags || 'online',
      saveToLibrary: true,
    });
    res.status(201).json(result.track);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  const track = dbApi.getMusic(req.params.id);
  if (!track) return res.status(404).json({ error: 'Không tìm thấy bài nhạc.' });
  dbApi.deleteMusic(track.id);
  const absPath = path.join(MUSIC_DIR, track.file_path);
  if (fs.existsSync(absPath)) {
    fs.unlinkSync(absPath);
  }
  res.json({ ok: true });
});

export default router;
