import fs from 'node:fs';
import path from 'node:path';
import { dbApi } from '../db.js';
import { MUSIC_DIR, UPLOADS_DIR } from '../utils/paths.js';
import { buildFinalCaption } from '../utils/spintax.js';
import { eventBus } from './events.js';
import { preparePostVideo } from './media.js';
import { downloadOnlinePreview } from './music.js';
import { rotateProxy } from './proxy.js';
import { checkTikTokUrlPublic, placeOrder, scheduleAutoClose } from './buff.js';
import { isAccountBrowserOpen, publishPostOnTikTok, resumeCaptchaWait, syncAccountEngagement } from './tiktok.js';

const runningPostIds = new Set();
const busyAccountIds = new Set();
const runningBuffScheduleIds = new Set();
let tickTimer = null;

function broadcastPost(post) {
  if (post) eventBus.broadcast('post:updated', post);
}

function broadcastBuffSchedule(schedule) {
  if (schedule) eventBus.broadcast('buff:schedule', schedule);
}

async function executePostJob(postId) {
  const post = dbApi.getPost(postId);
  if (!post) return;
  if (post.status === 'cancelled') return;

  const account = dbApi.getAccount(post.account_id);
  if (!account) {
    const failed = dbApi.appendPostLog(post.id, 'Không tìm thấy tài khoản TikTok gắn với tác vụ này.', 'error', {
      status: 'failed',
      step: 'Lỗi tài khoản',
      error_message: 'Tài khoản không tồn tại hoặc đã bị xóa.',
    });
    broadcastPost(failed);
    return;
  }

  runningPostIds.add(post.id);
  busyAccountIds.add(account.id);

  const logStep = async (progress, message, level = 'info') => {
    const updated = dbApi.appendPostLog(post.id, message, level, {
      status: 'processing',
      step: message,
      progress,
    });
    broadcastPost(updated);
  };

  try {
    const settings = dbApi.getSettings();
    let proxy = account.proxy_id ? dbApi.getProxy(account.proxy_id) : null;

    await logStep(5, `Bắt đầu xử lý bài đăng cho tài khoản "${account.name}"...`);

    // 1. Rotate proxy if rotating type is configured
    if (proxy && proxy.type === 'rotating' && proxy.rotate_url && settings.auto_rotate_before_post !== 'false') {
      await logStep(10, `Đang xoay IP cho proxy "${proxy.name}"...`);
      const rotRes = await rotateProxy(proxy, (msg) => {
        const u = dbApi.appendPostLog(post.id, msg, 'info');
        broadcastPost(u);
      });
      proxy = rotRes.proxy || proxy;
    } else if (proxy) {
      await logStep(12, `Sử dụng proxy cố định ${proxy.protocol}://${proxy.host}:${proxy.port}${proxy.last_ip ? ` (IP: ${proxy.last_ip})` : ''}`);
    }

    // 2. Build final caption (resolving spintax if not finalized)
    const captionFinal = post.caption_final || buildFinalCaption(post.caption_raw, post.hashtags);
    dbApi.updatePost(post.id, { caption_final: captionFinal });

    const isPhotoCarousel =
      post.media_type === 'images' && post.slideshow_config?.imageMode !== 'video_slideshow';

    let outputPath = null;
    let imagePaths = [];

    if (isPhotoCarousel) {
      // Native Swipeable Photo Carousel mode — upload raw JPG/PNG/WebP directly to TikTok Studio's Photos tab!
      imagePaths = post.media_files.map((f) =>
        path.isAbsolute(f.filename) ? f.filename : path.join(UPLOADS_DIR, f.filename)
      );
      for (const p of imagePaths) {
        if (!fs.existsSync(p)) {
          throw new Error(`Không tìm thấy file ảnh: ${path.basename(p)}`);
        }
      }
      await logStep(
        45,
        `Chế độ Ảnh cuộn ngang (Photo Carousel): sẵn sàng tải trực tiếp ${imagePaths.length} ảnh gốc lên TikTok!`
      );
    } else {
      // 3. Resolve audio file if needed for FFmpeg video/slideshow
      let musicFilePath = null;
      if (post.music_mode === 'local_mix') {
        const trackId = post.music_config?.trackId;
        const track = trackId ? dbApi.getMusic(trackId) : null;
        if (track) {
          musicFilePath = path.join(MUSIC_DIR, track.file_path);
          await logStep(18, `Đã chọn nhạc từ kho cá nhân: "${track.title}"`);
        } else if (post.music_config?.filePath) {
          musicFilePath = path.isAbsolute(post.music_config.filePath)
            ? post.music_config.filePath
            : path.join(MUSIC_DIR, post.music_config.filePath);
        }
      } else if (post.music_mode === 'online_mix') {
        if (post.music_config?.filePath) {
          musicFilePath = path.join(MUSIC_DIR, post.music_config.filePath);
        } else if (post.music_config?.previewUrl) {
          await logStep(18, `Đang tải đoạn nhạc "${post.music_config.title || 'Online'}" để ghép vào video...`);
          const dl = await downloadOnlinePreview({
            previewUrl: post.music_config.previewUrl,
            title: post.music_config.title || 'online_track',
            artist: post.music_config.artist || '',
            artworkUrl: post.music_config.artworkUrl || '',
            source: post.music_config.source || 'itunes',
            saveToLibrary: false,
          });
          musicFilePath = dl.absPath;
        }
      }

      // 4. Prepare media via FFmpeg (slideshow from images / audio mix / anti-duplicate)
      await logStep(
        24,
        post.media_type === 'images'
          ? `Đang dựng video Slideshow 9:16 từ ${post.media_files.length} ảnh bằng FFmpeg...`
          : musicFilePath || post.anti_duplicate
            ? 'Đang xử lý video & ghép nhạc bằng FFmpeg...'
            : 'Đang kiểm tra định dạng video...'
      );

      const rendered = await preparePostVideo({
        postId: post.id,
        mediaType: post.media_type,
        mediaFiles: post.media_files,
        slideshowConfig: post.slideshow_config,
        musicMode: post.music_mode,
        musicFilePath,
        musicConfig: post.music_config,
        antiDuplicate: post.anti_duplicate,
        onProgress: (pct) => {
          const mapped = 24 + Math.round((pct / 100) * 26);
          const u = dbApi.updatePost(post.id, {
            progress: mapped,
            step: `Đang render video/nhạc (${pct}%)...`,
          });
          broadcastPost(u);
        },
      });

      outputPath = rendered.outputPath;
      dbApi.updatePost(post.id, { rendered_file: rendered.outputFilename });
      await logStep(50, 'Hoàn tất xử lý video sẵn sàng đăng!');
    }

    // 5. Publish via Playwright TikTok Studio
    const result = await publishPostOnTikTok({
      post: dbApi.getPost(post.id),
      account,
      proxy,
      videoPath: outputPath,
      imagePaths,
      isPhotoCarousel,
      captionFinal,
      settings,
      onStep: async (pct, msg) => {
        await logStep(pct, msg);
      },
      onCaptchaWait: async (shotFile) => {
        const waiting = dbApi.appendPostLog(
          post.id,
          'TikTok yêu cầu xác minh CAPTCHA! Hãy tự hoàn thành trên cửa sổ Chrome đang mở rồi bấm "Tiếp tục".',
          'warn',
          {
            status: 'waiting_captcha',
            step: 'Chờ bạn xác minh CAPTCHA thủ công trên Chrome...',
            screenshot_file: shotFile,
          }
        );
        broadcastPost(waiting);
      },
    });

    const now = new Date().toISOString();
    const doneMessage =
      post.post_mode === 'draft'
        ? 'Đã lưu bài vào Bản nháp (Draft) trên TikTok Studio!'
        : post.post_mode === 'tiktok_schedule'
          ? 'Đã lên lịch đăng thành công trên máy chủ TikTok Studio!'
          : 'Đăng bài lên TikTok thành công!';

    const completed = dbApi.appendPostLog(post.id, doneMessage, 'success', {
      status: 'completed',
      step: doneMessage,
      progress: 100,
      error_message: null,
      screenshot_file: result.screenshotFile || null,
      tiktok_url: result.tiktokUrl || null,
      published_at: now,
    });
    broadcastPost(completed);

    const updatedAcc = dbApi.updateAccount(account.id, {
      status: 'ready',
      username: result.detectedHandle || account.username,
      posts_count: Number(account.posts_count || 0) + 1,
      last_post_at: now,
    });
    eventBus.broadcast('account:updated', updatedAcc);

    // 6. Auto-schedule Buff after post completes if configured on this post
    const buffCfg = post.buff_config || {};
    if (
      buffCfg.enabled &&
      Number(buffCfg.mapId) > 0 &&
      Number(buffCfg.quantity) > 0 &&
      post.post_mode !== 'draft'
    ) {
      try {
        const delayMin = Math.max(0, Math.min(10080, Number(buffCfg.delayMinutes ?? 60)));
        const hasDirectLink =
          Boolean(result.tiktokUrl) &&
          (result.tiktokUrl.includes('/video/') || result.tiktokUrl.includes('/photo/'));

        let scheduledAtIso = null;
        let targetUrl = '';
        if (hasDirectLink) {
          targetUrl = result.tiktokUrl;
          scheduledAtIso = new Date(Date.now() + delayMin * 60000).toISOString();
        } else if (post.post_mode === 'tiktok_schedule' && post.scheduled_at) {
          const pubTime = new Date(post.scheduled_at).getTime();
          if (!Number.isNaN(pubTime)) {
            scheduledAtIso = new Date(pubTime + delayMin * 60000).toISOString();
          }
        } else {
          // TikTok xử lý chậm chưa hiện link ngay sau 30s -> vẫn lập lịch buff, tới giờ sẽ tự đồng bộ kênh lấy đúng link mới
          scheduledAtIso = new Date(Date.now() + delayMin * 60000).toISOString();
        }

        if (scheduledAtIso) {
          const unitPrice = Number(buffCfg.unitPrice) || 0;
          const qty = Math.round(Number(buffCfg.quantity));
          const createdSched = dbApi.createBuffSchedule({
            post_id: post.id,
            account_id: account.id,
            target_url: targetUrl,
            caption_hint: (post.slideshow_config?.photoTitle || captionFinal || post.caption_raw || '').slice(0, 80),
            service_path: buffCfg.servicePath || '/services/dich-vu-tiktok/tiktok-views-xu-huong',
            service_title: buffCfg.serviceTitle || 'Tiktok Views Xu Hướng',
            service_map_id: Number(buffCfg.mapId),
            service_name: buffCfg.serviceName || `Server #${buffCfg.mapId}`,
            quantity: qty,
            unit_price: unitPrice,
            total_price: Math.ceil(unitPrice * qty * 100) / 100,
            scheduled_at: scheduledAtIso,
            verify_public: buffCfg.verifyPublic !== false,
            max_retries: 4,
          });
          broadcastBuffSchedule(createdSched);
          const timeLabel = new Date(scheduledAtIso).toLocaleString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            day: '2-digit',
            month: '2-digit',
          });
          const logged = dbApi.appendPostLog(
            post.id,
            `Đã lập lịch tự động buff ${qty.toLocaleString('vi-VN')} ${createdSched.service_title || 'buff'} lúc ${timeLabel} (sau ${delayMin} phút).`,
            'info'
          );
          broadcastPost(logged);
        } else {
          const logged = dbApi.appendPostLog(
            post.id,
            'Không lấy được link bài đăng trực tiếp nên bỏ qua tự động buff (bạn có thể bấm nút ⚡ Buff thủ công).',
            'warn'
          );
          broadcastPost(logged);
        }
      } catch (buffErr) {
        const logged = dbApi.appendPostLog(post.id, `Lỗi lập lịch tự động buff: ${buffErr.message}`, 'warn');
        broadcastPost(logged);
      }
    }
  } catch (err) {
    const failed = dbApi.appendPostLog(post.id, `Lỗi: ${err.message}`, 'error', {
      status: 'failed',
      step: 'Đăng bài thất bại',
      error_message: err.message,
      screenshot_file: err.screenshotFile || null,
    });
    broadcastPost(failed);
  } finally {
    runningPostIds.delete(post.id);
    busyAccountIds.delete(account.id);
    // Immediately check for next queued job
    setImmediate(scanQueue);
  }
}

async function resolveMissingScheduleUrl(sched) {
  if (sched.target_url) return sched.target_url;
  if (!sched.account_id) return '';
  try {
    await syncAccountEngagement(sched.account_id);
    // Nếu upsertChannelVideos vừa tự khớp đúng link cho post_id rồi thì dùng luôn
    if (sched.post_id) {
      const linkedPost = dbApi.getPost(sched.post_id);
      if (linkedPost?.tiktok_url && (linkedPost.tiktok_url.includes('/video/') || linkedPost.tiktok_url.includes('/photo/'))) {
        return linkedPost.tiktok_url;
      }
    }

    const summary = dbApi.getEngagementSummary({ accountId: sched.account_id });
    const items = summary?.items || [];
    const norm = (s) =>
      String(s || '')
        .replace(/#\S+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

    // Thu thập các item_id đã gán cho những bài đăng khác để không bao giờ lấy nhầm link bài cũ
    const otherPosts = dbApi.listPosts({ accountId: sched.account_id, limit: 100 });
    const takenIds = new Set();
    for (const op of otherPosts) {
      if (sched.post_id && op.id === sched.post_id) continue;
      const m = String(op.tiktok_url || '').match(/\/(?:video|photo)\/(\d+)/);
      if (m) takenIds.add(m[1]);
    }

    const hint = norm(sched.caption_hint || '').slice(0, 22).trim();
    if (hint.length >= 8) {
      const matches = items.filter((v) => v.url && norm(v.title).includes(hint));
      const freshMatch = matches.find((v) => !takenIds.has(String(v.item_id)));
      const chosen = freshMatch || (matches.length === 1 ? matches[0] : null);
      if (chosen?.url) {
        if (sched.post_id) {
          const updatedPost = dbApi.updatePost(sched.post_id, { tiktok_url: chosen.url });
          broadcastPost(updatedPost);
        }
        return chosen.url;
      }
    }
  } catch {
    // ignore sync errors here, caller will retry
  }
  return '';
}

export async function executeBuffScheduleJob(scheduleId, options = {}) {
  if (runningBuffScheduleIds.has(scheduleId)) return null;
  const sched = dbApi.getBuffSchedule(scheduleId);
  if (!sched) return null;
  if (!options.force && sched.status !== 'scheduled') return sched;

  runningBuffScheduleIds.add(scheduleId);
  try {
    let current = dbApi.updateBuffSchedule(scheduleId, {
      status: 'running',
      last_error: 'Đang kiểm tra trạng thái video...',
    });
    broadcastBuffSchedule(current);

    let targetUrl = sched.target_url || '';
    if (!targetUrl) {
      targetUrl = await resolveMissingScheduleUrl(sched);
      if (targetUrl) {
        current = dbApi.updateBuffSchedule(scheduleId, { target_url: targetUrl });
        broadcastBuffSchedule(current);
      } else {
        const nextRetry = Number(sched.retry_count || 0) + 1;
        const maxRetries = Number(sched.max_retries ?? 4);
        if (!options.force && nextRetry <= maxRetries) {
          const nextTime = new Date(Date.now() + 5 * 60000).toISOString();
          const postponed = dbApi.updateBuffSchedule(scheduleId, {
            status: 'scheduled',
            retry_count: nextRetry,
            scheduled_at: nextTime,
            last_error: `Chưa tìm thấy link video lên sóng trên kênh — sẽ kiểm tra lại sau 5 phút (${nextRetry}/${maxRetries}).`,
          });
          broadcastBuffSchedule(postponed);
          return postponed;
        }
        const failed = dbApi.updateBuffSchedule(scheduleId, {
          status: 'failed',
          last_error: 'Không tìm thấy link video công khai trên kênh để buff.',
        });
        broadcastBuffSchedule(failed);
        return failed;
      }
    }

    // Kiểm tra video đã công khai (hết chờ duyệt) trước khi đặt đơn để không mất tiền oan
    if (sched.verify_public && !options.skipVerify) {
      const check = await checkTikTokUrlPublic(targetUrl);
      if (check.status === 'not_public') {
        const nextRetry = Number(sched.retry_count || 0) + 1;
        const maxRetries = Number(sched.max_retries ?? 4);
        if (!options.force && nextRetry <= maxRetries) {
          const nextTime = new Date(Date.now() + 5 * 60000).toISOString();
          const postponed = dbApi.updateBuffSchedule(scheduleId, {
            status: 'scheduled',
            retry_count: nextRetry,
            scheduled_at: nextTime,
            last_error: `Video đang chờ duyệt / chưa công khai — tự kiểm tra lại sau 5 phút (${nextRetry}/${maxRetries}).`,
          });
          broadcastBuffSchedule(postponed);
          return postponed;
        }
        const failed = dbApi.updateBuffSchedule(scheduleId, {
          status: 'failed',
          last_error: `${check.reason || 'Video vẫn chưa công khai'} — đã dừng buff để tránh mất tiền.`,
        });
        broadcastBuffSchedule(failed);
        return failed;
      }
    }

    current = dbApi.updateBuffSchedule(scheduleId, {
      last_error: 'Đang gửi đơn buff...',
    });
    broadcastBuffSchedule(current);

    const order = await placeOrder({
      url: targetUrl,
      mapId: sched.service_map_id,
      quantity: sched.quantity,
      postId: sched.post_id || null,
      servicePath: sched.service_path || '',
      note: 'Tự động buff theo lịch',
    });

    const now = new Date().toISOString();
    if (order && order.status === 'success') {
      const done = dbApi.updateBuffSchedule(scheduleId, {
        status: 'completed',
        order_id: order.id,
        executed_at: now,
        last_error: order.message || 'Đã đặt đơn buff thành công',
      });
      broadcastBuffSchedule(done);
      scheduleAutoClose();
      if (sched.post_id) {
        const logged = dbApi.appendPostLog(
          sched.post_id,
          `Tự động buff thành công ${sched.quantity.toLocaleString('vi-VN')} ${sched.service_title || 'buff'}${order.remote_order_id ? ` (#${order.remote_order_id})` : ''}!`,
          'success'
        );
        broadcastPost(logged);
      }
      return done;
    }

    const failed = dbApi.updateBuffSchedule(scheduleId, {
      status: 'failed',
      order_id: order?.id || null,
      executed_at: now,
      last_error: (order && order.message) || 'Đặt đơn buff thất bại.',
    });
    broadcastBuffSchedule(failed);
    return failed;
  } catch (err) {
    const failed = dbApi.updateBuffSchedule(scheduleId, {
      status: 'failed',
      last_error: err?.message || String(err),
    });
    broadcastBuffSchedule(failed);
    return failed;
  } finally {
    runningBuffScheduleIds.delete(scheduleId);
  }
}

export function scanBuffSchedules() {
  try {
    const due = dbApi.getDueBuffSchedules(5);
    for (const s of due) {
      if (runningBuffScheduleIds.has(s.id)) continue;
      executeBuffScheduleJob(s.id).catch((err) => {
        console.error('[BuffScheduler] Unhandled error:', err);
      });
    }
  } catch (err) {
    console.error('[BuffScheduler] Scan error:', err);
  }
}

export function scanQueue() {
  try {
    // 1. Promote due local_schedule posts to 'queued'
    const duePosts = dbApi.getDueScheduledPosts();
    for (const p of duePosts) {
      const promoted = dbApi.appendPostLog(p.id, 'Đã đến giờ hẹn — chuyển vào hàng đợi chạy ngay!', 'info', {
        status: 'queued',
        step: 'Đã tới giờ hẹn, chuẩn bị chạy...',
      });
      broadcastPost(promoted);
    }

    // 2. Dispatch queued posts respecting concurrency & per-account exclusivity
    const settings = dbApi.getSettings();
    const maxConc = Math.max(1, Math.min(5, Number(settings.max_concurrency || 1)));
    if (runningPostIds.size < maxConc) {
      const queued = dbApi.getQueuedPosts(20);
      for (const p of queued) {
        if (runningPostIds.size >= maxConc) break;
        if (runningPostIds.has(p.id)) continue;
        if (busyAccountIds.has(p.account_id)) continue;
        if (isAccountBrowserOpen(p.account_id)) continue;

        executePostJob(p.id).catch((err) => {
          console.error('[Scheduler] Unhandled job error:', err);
        });
      }
    }

    // 3. Dispatch due scheduled buff jobs (kể cả các lịch bị trễ do tắt máy sẽ chạy ngay khi bật lại app)
    scanBuffSchedules();
  } catch (err) {
    console.error('[Scheduler] Tick error:', err);
  }
}

export function startScheduler() {
  if (tickTimer) return;
  tickTimer = setInterval(scanQueue, 5000);
  setTimeout(scanQueue, 1500);
}

export function stopScheduler() {
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

export function resumePostAfterCaptcha(postId) {
  const resumed = resumeCaptchaWait(postId);
  if (resumed) {
    const u = dbApi.appendPostLog(postId, 'Người dùng đã xác nhận hoàn tất CAPTCHA — đang tiếp tục...', 'info', {
      status: 'processing',
      step: 'Đang tiếp tục sau khi xác minh...',
    });
    broadcastPost(u);
  }
  return resumed;
}

export function getSchedulerStatus() {
  return {
    runningCount: runningPostIds.size,
    runningPostIds: Array.from(runningPostIds),
    busyAccountIds: Array.from(busyAccountIds),
  };
}
