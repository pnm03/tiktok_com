import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import { RENDERED_DIR, UPLOADS_DIR, ensureDataDirs } from '../utils/paths.js';

const execFileAsync = promisify(execFile);

const FFMPEG_BIN = ffmpegStatic;
const FFPROBE_BIN = ffprobeStatic.path;

function runFfmpeg(args, totalDurationSec = 0, onProgress = null) {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG_BIN, args, { windowsHide: true });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      if (onProgress && totalDurationSec > 0) {
        const match = text.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
        if (match) {
          const secs = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
          const pct = Math.min(99, Math.max(0, Math.round((secs / totalDurationSec) * 100)));
          onProgress(pct);
        }
      }
    });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) {
        if (onProgress) onProgress(100);
        resolve();
      } else {
        const tail = stderr.split('\n').slice(-12).join('\n');
        reject(new Error(`FFmpeg lỗi (mã ${code}): ${tail}`));
      }
    });
  });
}

export async function probeMedia(filePath) {
  try {
    const { stdout } = await execFileAsync(
      FFPROBE_BIN,
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { windowsHide: true }
    );
    const info = JSON.parse(stdout);
    const streams = info.streams || [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    return {
      duration: Number(info.format?.duration || videoStream?.duration || audioStream?.duration || 0),
      width: Number(videoStream?.width || 0),
      height: Number(videoStream?.height || 0),
      videoCodec: videoStream?.codec_name || '',
      audioCodec: audioStream?.codec_name || '',
      hasVideo: Boolean(videoStream),
      hasAudio: Boolean(audioStream),
    };
  } catch {
    return {
      duration: 0,
      width: 0,
      height: 0,
      videoCodec: '',
      audioCodec: '',
      hasVideo: false,
      hasAudio: false,
    };
  }
}

export async function extractAudioFromVideo(inputVideoPath, outputMp3Path) {
  await runFfmpeg([
    '-y',
    '-i',
    inputVideoPath,
    '-vn',
    '-acodec',
    'libmp3lame',
    '-q:a',
    '2',
    outputMp3Path,
  ]);
  const info = await probeMedia(outputMp3Path);
  return { duration: info.duration };
}

/**
 * Renders an image or multiple images into a vertical 1080x1920 9:16 TikTok MP4
 * with blurred background fill, optional gentle Ken Burns zoom, crossfades, and music.
 */
async function renderSlideshow({
  imagePaths,
  slideshowConfig = {},
  musicFilePath = null,
  musicConfig = {},
  outputPath,
  onProgress,
}) {
  const durationPerImage = Math.max(1.5, Math.min(15, Number(slideshowConfig.durationPerImage || 3)));
  const kenBurns = slideshowConfig.kenBurns !== false;
  const transitionType = slideshowConfig.transition || 'fade';
  const fadeDur = imagePaths.length > 1 && transitionType !== 'none' ? Math.min(0.45, durationPerImage / 3) : 0;
  const fps = 30;
  const framesPerImage = Math.round(durationPerImage * fps);
  const totalDuration =
    imagePaths.length === 1
      ? durationPerImage
      : imagePaths.length * durationPerImage - (imagePaths.length - 1) * fadeDur;

  const args = ['-y'];
  for (const imgPath of imagePaths) {
    if (kenBurns) {
      args.push('-i', imgPath);
    } else {
      args.push('-loop', '1', '-t', String(durationPerImage), '-i', imgPath);
    }
  }

  let audioInputIndex = -1;
  const startSec = Math.max(0, Number(musicConfig.startSec || 0));
  const musicVol = Math.max(0, Math.min(2, Number(musicConfig.musicVolume ?? 0.85)));

  if (musicFilePath && fs.existsSync(musicFilePath)) {
    audioInputIndex = imagePaths.length;
    args.push('-stream_loop', '-1', '-ss', String(startSec), '-i', musicFilePath);
  } else {
    audioInputIndex = imagePaths.length;
    args.push('-f', 'lavfi', '-t', String(totalDuration), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  }

  const filters = [];
  for (let i = 0; i < imagePaths.length; i += 1) {
    const baseFilter = `[${i}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:5,eq=brightness=-0.10[bg${i}];[${i}:v]scale=1080:1920:force_original_aspect_ratio=decrease[fg${i}];[bg${i}][fg${i}]overlay=(W-w)/2:(H-h)/2,setsar=1`;
    if (kenBurns) {
      // Smooth slight zoom on pre-sized 1080x1920 frame
      const direction = i % 2 === 0 ? `min(zoom+0.0007,1.10)` : `if(eq(on,1),1.10,max(1.0,zoom-0.0007))`;
      filters.push(
        `${baseFilter},zoompan=z='${direction}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${framesPerImage}:s=1080x1920:fps=${fps},format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v${i}]`
      );
    } else {
      filters.push(`${baseFilter},fps=${fps},format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v${i}]`);
    }
  }

  let videoOutLabel = '[v0]';
  if (imagePaths.length > 1) {
    if (transitionType !== 'none' && fadeDur > 0) {
      let prev = '[v0]';
      let offset = durationPerImage - fadeDur;
      const validTransitions = new Set(['fade', 'slideleft', 'slideright', 'wipeleft', 'smoothleft', 'zoomin']);
      const xfadeName = validTransitions.has(transitionType) ? transitionType : 'fade';
      for (let i = 1; i < imagePaths.length; i += 1) {
        const out = i === imagePaths.length - 1 ? '[vout]' : `[vx${i}]`;
        filters.push(
          `${prev}[v${i}]xfade=transition=${xfadeName}:duration=${fadeDur.toFixed(2)}:offset=${offset.toFixed(2)}${out}`
        );
        prev = out;
        offset += durationPerImage - fadeDur;
      }
      videoOutLabel = '[vout]';
    } else {
      const concatInputs = imagePaths.map((_, i) => `[v${i}]`).join('');
      filters.push(`${concatInputs}concat=n=${imagePaths.length}:v=1:a=0[vout]`);
      videoOutLabel = '[vout]';
    }
  }

  // Audio processing
  const fadeOutStart = Math.max(0, totalDuration - 1.2);
  if (musicFilePath && fs.existsSync(musicFilePath)) {
    filters.push(
      `[${audioInputIndex}:a]atrim=0:${totalDuration.toFixed(2)},asetpts=PTS-STARTPTS,volume=${musicVol.toFixed(2)},afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutStart.toFixed(2)}:d=1.0[aout]`
    );
  } else {
    filters.push(`[${audioInputIndex}:a]atrim=0:${totalDuration.toFixed(2)},asetpts=PTS-STARTPTS[aout]`);
  }

  args.push(
    '-filter_complex',
    filters.join(';'),
    '-map',
    videoOutLabel,
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '22',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    '-t',
    totalDuration.toFixed(2),
    outputPath
  );

  await runFfmpeg(args, totalDuration, onProgress);
  return outputPath;
}

/**
 * Processes an input video: mixes background music (optional), trims music start,
 * adjusts original vs music volume, and applies subtle anti-duplicate variation if enabled.
 */
async function renderVideo({
  videoPath,
  musicFilePath = null,
  musicConfig = {},
  antiDuplicate = false,
  outputPath,
  onProgress,
}) {
  const probe = await probeMedia(videoPath);
  const ext = path.extname(videoPath).toLowerCase();
  const wantsMusicMix = Boolean(musicFilePath && fs.existsSync(musicFilePath));
  const isCleanMp4 = ext === '.mp4' && probe.videoCodec === 'h264';

  // Fast path: no music mix, no anti-duplicate, already standard H.264 MP4
  if (!wantsMusicMix && !antiDuplicate && isCleanMp4) {
    fs.copyFileSync(videoPath, outputPath);
    if (onProgress) onProgress(100);
    return outputPath;
  }

  const duration = Math.max(1, probe.duration || 15);
  const startSec = Math.max(0, Number(musicConfig.startSec || 0));
  const origVol = Math.max(0, Math.min(2, Number(musicConfig.originalVolume ?? 1.0)));
  const musicVol = Math.max(0, Math.min(2, Number(musicConfig.musicVolume ?? 0.35)));

  const args = ['-y', '-i', videoPath];
  if (wantsMusicMix) {
    args.push('-stream_loop', '-1', '-ss', String(startSec), '-i', musicFilePath);
  }

  const filters = [];
  let videoMap = '0:v:0';
  let needVideoEncode = !isCleanMp4 || antiDuplicate;

  if (antiDuplicate) {
    // Subtle unique variation without changing playback speed (preserves exact voice/lip-sync)
    const brightness = (Math.random() * 0.016 - 0.008).toFixed(3);
    const contrast = (1.005 + Math.random() * 0.015).toFixed(3);
    const saturation = (1.005 + Math.random() * 0.02).toFixed(3);
    filters.push(
      `[0:v]crop=iw-2:ih-2:1:1,scale=trunc((iw+2)/2)*2:trunc((ih+2)/2)*2,eq=brightness=${brightness}:contrast=${contrast}:saturation=${saturation},format=yuv420p[vout]`
    );
    videoMap = '[vout]';
  } else if (needVideoEncode) {
    filters.push(`[0:v]scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p[vout]`);
    videoMap = '[vout]';
  }

  let audioMap = null;
  const fadeOutStart = Math.max(0, duration - 1.0);

  if (wantsMusicMix) {
    if (probe.hasAudio && origVol > 0.01) {
      filters.push(
        `[0:a]volume=${origVol.toFixed(2)}[aorig]`,
        `[1:a]atrim=0:${duration.toFixed(2)},asetpts=PTS-STARTPTS,volume=${musicVol.toFixed(2)},afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.8[amusic]`,
        `[aorig][amusic]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`
      );
      audioMap = '[aout]';
    } else {
      filters.push(
        `[1:a]atrim=0:${duration.toFixed(2)},asetpts=PTS-STARTPTS,volume=${musicVol.toFixed(2)},afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutStart.toFixed(2)}:d=0.8[aout]`
      );
      audioMap = '[aout]';
    }
  } else if (probe.hasAudio) {
    audioMap = '0:a:0';
  }

  if (filters.length > 0) {
    args.push('-filter_complex', filters.join(';'));
  }

  args.push('-map', videoMap);
  if (audioMap) {
    args.push('-map', audioMap);
  }

  args.push('-map_metadata', '-1');

  if (needVideoEncode) {
    args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p');
  } else {
    args.push('-c:v', 'copy');
  }

  if (audioMap) {
    if (wantsMusicMix || !isCleanMp4) {
      args.push('-c:a', 'aac', '-b:a', '192k');
    } else {
      args.push('-c:a', 'copy');
    }
  }

  args.push('-shortest', '-movflags', '+faststart', outputPath);

  await runFfmpeg(args, duration, onProgress);
  return outputPath;
}

export async function preparePostVideo({
  postId,
  mediaType,
  mediaFiles,
  slideshowConfig,
  musicMode,
  musicFilePath,
  musicConfig,
  antiDuplicate,
  onProgress,
}) {
  ensureDataDirs();
  const outputFilename = `render_${postId}_${Date.now()}.mp4`;
  const outputPath = path.join(RENDERED_DIR, outputFilename);

  const absoluteMediaPaths = mediaFiles.map((f) =>
    path.isAbsolute(f.filename) ? f.filename : path.join(UPLOADS_DIR, f.filename)
  );
  for (const p of absoluteMediaPaths) {
    if (!fs.existsSync(p)) {
      throw new Error(`Không tìm thấy file media: ${path.basename(p)}`);
    }
  }

  const effectiveMusicPath =
    musicMode === 'local_mix' || musicMode === 'online_mix' ? musicFilePath : null;

  if (mediaType === 'images') {
    await renderSlideshow({
      imagePaths: absoluteMediaPaths,
      slideshowConfig,
      musicFilePath: effectiveMusicPath,
      musicConfig,
      outputPath,
      onProgress,
    });
  } else {
    await renderVideo({
      videoPath: absoluteMediaPaths[0],
      musicFilePath: effectiveMusicPath,
      musicConfig,
      antiDuplicate,
      outputPath,
      onProgress,
    });
  }

  return { outputFilename, outputPath };
}
