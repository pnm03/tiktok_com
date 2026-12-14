import fs from 'node:fs';
import path from 'node:path';
import { dbApi } from '../db.js';
import { MUSIC_DIR, ensureDataDirs, safeFilename } from '../utils/paths.js';
import { extractAudioFromVideo, probeMedia } from './media.js';

async function fetchJsonWithTimeout(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'TikTokStudioPro/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchItunes(query, limit = 16) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&country=VN&limit=${limit}`;
  const data = await fetchJsonWithTimeout(url, 9000);
  return (data.results || [])
    .filter((item) => item.previewUrl)
    .map((item) => ({
      externalId: `itunes_${item.trackId}`,
      title: item.trackName || 'Không tên',
      artist: item.artistName || '',
      album: item.collectionName || '',
      artworkUrl: (item.artworkUrl100 || '').replace('100x100', '300x300'),
      previewUrl: item.previewUrl,
      durationSec: Math.round((item.trackTimeMillis || 30000) / 1000),
      previewDurationSec: 30,
      source: 'itunes',
    }));
}

async function searchDeezer(query, limit = 16) {
  const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  const data = await fetchJsonWithTimeout(url, 9000);
  return (data.data || [])
    .filter((item) => item.preview)
    .map((item) => ({
      externalId: `deezer_${item.id}`,
      title: item.title || 'Không tên',
      artist: item.artist?.name || '',
      album: item.album?.title || '',
      artworkUrl: item.album?.cover_medium || item.album?.cover || '',
      previewUrl: item.preview,
      durationSec: Number(item.duration || 30),
      previewDurationSec: 30,
      source: 'deezer',
    }));
}

export async function searchOnlineMusic(query, source = 'all') {
  const cleanQuery = (query || '').trim();
  if (!cleanQuery) return [];

  const tasks = [];
  if (source === 'all' || source === 'itunes') {
    tasks.push(searchItunes(cleanQuery).catch(() => []));
  }
  if (source === 'all' || source === 'deezer') {
    tasks.push(searchDeezer(cleanQuery).catch(() => []));
  }

  const resultsArrays = await Promise.all(tasks);
  const merged = [];
  const seenKeys = new Set();

  // Interleave results so both iTunes & Deezer top matches surface first
  const maxLen = Math.max(0, ...resultsArrays.map((a) => a.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const arr of resultsArrays) {
      const item = arr[i];
      if (!item) continue;
      const dedupeKey = `${item.title.toLowerCase().trim()}::${item.artist.toLowerCase().trim()}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        merged.push(item);
      }
    }
  }

  return merged.slice(0, 24);
}

export async function downloadOnlinePreview({
  previewUrl,
  title = 'music',
  artist = '',
  artworkUrl = '',
  source = 'itunes',
  tags = '',
  saveToLibrary = false,
}) {
  ensureDataDirs();
  if (!previewUrl) {
    throw new Error('Không có đường dẫn âm thanh để tải');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  let buffer;
  let ext = '.mp3';

  try {
    const res = await fetch(previewUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'TikTokStudioPro/1.0' },
    });
    if (!res.ok) throw new Error(`Không thể tải file nhạc (HTTP ${res.status})`);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('mp4') || contentType.includes('m4a') || previewUrl.includes('.m4a')) {
      ext = '.m4a';
    }
    const arrBuf = await res.arrayBuffer();
    buffer = Buffer.from(arrBuf);
  } finally {
    clearTimeout(timer);
  }

  const filename = safeFilename(`${title}_${artist}${ext}`);
  const absPath = path.join(MUSIC_DIR, filename);
  fs.writeFileSync(absPath, buffer);

  const info = await probeMedia(absPath);

  let trackRecord = null;
  if (saveToLibrary) {
    trackRecord = dbApi.createMusic({
      title,
      artist,
      source,
      file_path: filename,
      preview_url: previewUrl,
      artwork_url: artworkUrl,
      duration_sec: info.duration || 30,
      tags,
    });
  }

  return {
    filename,
    absPath,
    durationSec: info.duration || 30,
    track: trackRecord,
  };
}

export async function importExtractedVideoAudio({
  videoPath,
  title,
  artist = 'Tách từ video mẫu',
  tags = 'tách nhạc',
}) {
  ensureDataDirs();
  const filename = safeFilename(`${title || 'extracted'}.mp3`);
  const absPath = path.join(MUSIC_DIR, filename);
  const { duration } = await extractAudioFromVideo(videoPath, absPath);
  const track = dbApi.createMusic({
    title: title || 'Nhạc tách từ video',
    artist,
    source: 'extracted',
    file_path: filename,
    duration_sec: duration,
    tags,
  });
  return track;
}
