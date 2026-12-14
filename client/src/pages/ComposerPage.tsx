import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudUpload,
  Copy,
  Dices,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Flame,
  Heart,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageCircle,
  Music,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  FALLBACK_BUFF_SERVICES,
  formatVnd,
  randomBuffQty,
  serverDisplayLabel,
} from '../components/BuffModal';
import { MusicPickerModal } from '../components/MusicPickerModal';
import { PhonePreview } from '../components/PhonePreview';
import { api, formatDateTime } from '../lib/api';
import type {
  AccountItem,
  BuffServicesResult,
  CaptionTemplate,
  EngagementResponse,
  MusicConfig,
  MusicTrack,
  NavTab,
  PostBuffConfig,
  SlideshowConfig,
  UploadedMediaFile,
} from '../types';

interface ComposerPageProps {
  accounts: AccountItem[];
  tracks: MusicTrack[];
  templates: CaptionTemplate[];
  onCreated: () => void;
  onNavigate: (tab: NavTab) => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const SALES_HASHTAGS = [
  '#viral',
  '#xuhuong',
  '#fyp',
  '#trending',
  '#xuhuongtiktok',
  '#tiktokvietnam',
  '#meohay',
  '#hanoi',
  '#tiktokshop',
  '#review',
];

const RANDOM_TIKTOK_SONGS = [
  { title: 'PHÓNG ZÌN ZÌN', artist: 'tlinh x Low G' },
  { title: 'KHÔNG ĐAU NỮA RỒI', artist: '52Hz x Châu Bùi x Orange' },
  { title: 'Em Không Sai, Chúng Ta Sai', artist: 'ERIK' },
  { title: 'Bắt Cóc Con Tim', artist: 'Lou Hoàng' },
  { title: 'Ngáo Ngơ', artist: 'HIEUTHUHAI, Atus, Jsol, Erik' },
  { title: 'Hào Quang', artist: 'RHYDER, Dương Domic, Pháp Kiều' },
  { title: 'Đừng Làm Trái Tim Anh Đau', artist: 'Sơn Tùng M-TP' },
  { title: 'Chăm Hoa', artist: 'MONO' },
  { title: 'Cắt Đôi Nỗi Sầu', artist: 'Tăng Duy Tân' },
  { title: 'Mộng Yu', artist: 'AMEE x MCK' },
  { title: 'Thủy Triều', artist: 'Quang Hùng MasterD' },
  { title: 'Trói Em Lại', artist: 'Quang Hùng MasterD' },
  { title: 'Từng Quen', artist: 'Wren Evans' },
  { title: 'Sau Lời Từ Khước', artist: 'Phan Mạnh Quỳnh' },
  { title: 'Bầu Trời Mới', artist: 'Da LAB ft. Minh Tốc & Lam' },
  { title: 'Nâng Chén Tiêu Sầu', artist: 'Bích Phương' },
  { title: 'Không Thể Say', artist: 'HIEUTHUHAI' },
  { title: 'Exit Sign', artist: 'HIEUTHUHAI' },
];

const RANDOM_ONLINE_QUERIES = [
  'HIEUTHUHAI',
  'Quang Hùng MasterD',
  'Sơn Tùng M-TP',
  'Tăng Duy Tân',
  'Lou Hoàng',
  'tlinh',
  'ERIK',
  'Wren Evans',
  'MONO',
];

function toLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const ComposerPage: React.FC<ComposerPageProps> = ({
  accounts,
  tracks,
  templates,
  onCreated,
  onNavigate,
  onToast,
}) => {
  const [mediaType, setMediaType] = useState<'video' | 'images'>('video');
  const [mediaFiles, setMediaFiles] = useState<UploadedMediaFile[]>([]);
  const [uploading, setUploading] = useState(false);

  const [slideshowConfig, setSlideshowConfig] = useState<SlideshowConfig>({
    imageMode: 'photo_carousel',
    photoTitle: '',
    durationPerImage: 3,
    transition: 'fade',
    kenBurns: true,
  });

  // Music
  const [musicModalOpen, setMusicModalOpen] = useState(false);
  const [randomizingMusic, setRandomizingMusic] = useState(false);
  const [musicMode, setMusicMode] = useState<'none' | 'local_mix' | 'online_mix' | 'tiktok_sound'>('none');
  const [musicConfig, setMusicConfig] = useState<MusicConfig>({
    startSec: 0,
    originalVolume: 1.0,
    musicVolume: 0.4,
  });

  // Caption & Hashtags
  const [captionRaw, setCaptionRaw] = useState('');
  const [hashtags, setHashtags] = useState('#viral #xuhuong #fyp');
  const [spintaxSamples, setSpintaxSamples] = useState<string[]>([]);
  const [bulkTplOpen, setBulkTplOpen] = useState(false);
  const [bulkTplText, setBulkTplText] = useState('');
  const [bulkTplExtraTags, setBulkTplExtraTags] = useState('#viral #xuhuong #fyp #tiktokvietnam');
  const [savingBulkTpl, setSavingBulkTpl] = useState(false);

  // Accounts & Schedule
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [postMode, setPostMode] = useState<'now' | 'local_schedule' | 'tiktok_schedule' | 'draft'>('now');
  const [scheduledAt, setScheduledAt] = useState(() => toLocalDatetimeInput(new Date(Date.now() + 30 * 60000)));
  const [staggerMinutes, setStaggerMinutes] = useState(15);
  const [privacy, setPrivacy] = useState<'public' | 'friends' | 'private'>('public');
  const [antiDuplicate, setAntiDuplicate] = useState(true);

  // Auto-Buff sau khi đăng bài
  const [autoBuffEnabled, setAutoBuffEnabled] = useState(false);
  const [autoBuffPath, setAutoBuffPath] = useState('/services/dich-vu-tiktok/tiktok-views-xu-huong');
  const [autoBuffServices, setAutoBuffServices] = useState<BuffServicesResult | null>(null);
  const [autoBuffLoading, setAutoBuffLoading] = useState(false);
  const [autoBuffError, setAutoBuffError] = useState('');
  const [autoBuffMapId, setAutoBuffMapId] = useState<number | ''>('');
  const [autoBuffQty, setAutoBuffQty] = useState(500);
  const [autoBuffDelayMin, setAutoBuffDelayMin] = useState(60);
  const [autoBuffVerifyPublic, setAutoBuffVerifyPublic] = useState(true);

  const loadAutoBuffServices = useCallback(async (targetPath: string, refresh = false) => {
    setAutoBuffLoading(true);
    setAutoBuffError('');
    try {
      const data = await api.getBuffServices(refresh, targetPath);
      setAutoBuffServices(data);
      const firstActive = data.maps.find((m) => m.active) || data.maps[0];
      if (firstActive) {
        setAutoBuffMapId((prev) => {
          const exists = data.maps.some((m) => m.id === prev);
          return exists ? prev : firstActive.id;
        });
        setAutoBuffQty((prev) => {
          if (!prev || prev < firstActive.min || prev > firstActive.max) return firstActive.min;
          return prev;
        });
      }
    } catch (err: any) {
      setAutoBuffError(err?.message || 'Không tải được bảng giá buff.');
    } finally {
      setAutoBuffLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!autoBuffEnabled) return;
    loadAutoBuffServices(autoBuffPath, false);
  }, [autoBuffEnabled, autoBuffPath, loadAutoBuffServices]);

  const selectedAutoBuffMap = useMemo(
    () => autoBuffServices?.maps.find((m) => m.id === autoBuffMapId),
    [autoBuffServices, autoBuffMapId]
  );

  useEffect(() => {
    if (selectedAutoBuffMap) {
      setAutoBuffQty((prev) => {
        if (!prev || prev < selectedAutoBuffMap.min || prev > selectedAutoBuffMap.max) {
          return selectedAutoBuffMap.min;
        }
        return prev;
      });
    }
  }, [selectedAutoBuffMap?.id, selectedAutoBuffMap?.min, selectedAutoBuffMap?.max]);

  const autoBuffQuickQuantities = useMemo(() => {
    const min = selectedAutoBuffMap?.min || 500;
    const max = selectedAutoBuffMap?.max || 1000000;
    const candidates = min >= 500 ? [min, Math.max(1000, min * 2), 2000, 5000] : [min, 100, 500, 1000];
    return candidates.filter((v, i, arr) => arr.indexOf(v) === i && v >= min && v <= max).slice(0, 4);
  }, [selectedAutoBuffMap?.min, selectedAutoBuffMap?.max]);

  const autoBuffWarning = useMemo(() => {
    if (!autoBuffEnabled || postMode === 'draft') return '';
    if (!autoBuffPath.includes('views-xu-huong')) return '';
    const isPhoto = mediaType === 'images' && (slideshowConfig.imageMode || 'photo_carousel') === 'photo_carousel';
    if (isPhoto) {
      return 'Server Views Xu Hướng không hỗ trợ bài Ảnh cuộn ngang — nên đổi sang Like, Tim hoặc dựng thành Video Slideshow ≥ 20s.';
    }
    const vidDur = mediaType === 'video' ? Number(mediaFiles[0]?.duration || 0) : 0;
    if (vidDur > 0 && vidDur < 20) {
      return `Video hiện dài ${Math.round(vidDur)} giây (< 20s). Views Xu Hướng yêu cầu video ≥ 20s (Server 1) hoặc ≥ 25s (Server 2).`;
    }
    return '';
  }, [autoBuffEnabled, postMode, autoBuffPath, mediaType, slideshowConfig.imageMode, mediaFiles]);

  // Preview Render & Submit
  const [renderingPreview, setRenderingPreview] = useState(false);
  const [renderedPreviewUrl, setRenderedPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Live Engagement Tracker (Tym & Cmt)
  const [trackerOpen, setTrackerOpen] = useState(true);
  const [trackerAccountId, setTrackerAccountId] = useState<string>('all');
  const [engagement, setEngagement] = useState<EngagementResponse | null>(null);
  const [syncingStats, setSyncingStats] = useState(false);
  const [autoRefreshStats, setAutoRefreshStats] = useState(false);
  const [copiedVideoId, setCopiedVideoId] = useState<string | null>(null);

  const loadEngagement = useCallback(async (accFilter?: string) => {
    try {
      const data = await api.getEngagement(accFilter ?? trackerAccountId);
      setEngagement(data);
    } catch {
      // ignore
    }
  }, [trackerAccountId]);

  useEffect(() => {
    loadEngagement(trackerAccountId);
  }, [trackerAccountId, loadEngagement]);

  const handleSyncEngagement = useCallback(async (silent = false) => {
    setSyncingStats(true);
    try {
      const targetIds = trackerAccountId !== 'all' ? [trackerAccountId] : [];
      const res = await api.syncEngagement(targetIds);
      await loadEngagement(trackerAccountId);
      if (!silent) {
        if (res.errors && res.errors.length > 0 && (!res.synced || res.synced.length === 0)) {
          onToast('error', res.errors[0].error);
        } else {
          onToast('success', 'Đã cập nhật số lượng Tym, Bình luận & Lượt xem mới nhất từ TikTok!');
        }
      }
    } catch (err: any) {
      if (!silent) onToast('error', err.message);
    } finally {
      setSyncingStats(false);
    }
  }, [trackerAccountId, loadEngagement, onToast]);

  useEffect(() => {
    if (!autoRefreshStats) return;
    const id = setInterval(() => {
      handleSyncEngagement(true);
    }, 120000);
    return () => clearInterval(id);
  }, [autoRefreshStats, handleSyncEngagement]);

  const handleCopyTrackedUrl = async (url: string, itemId: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore
    }
    setCopiedVideoId(itemId);
    onToast('success', 'Đã copy link bài đăng!');
    setTimeout(() => setCopiedVideoId((prev) => (prev === itemId ? null : prev)), 2000);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const hasVideo = files.some((f) => f.type.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/i.test(f.name));
    const hasImage = files.some((f) => f.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(f.name));

    if (hasVideo && hasImage) {
      onToast('error', 'Vui lòng chọn riêng 1 video HOẶC chùm ảnh (không trộn lẫn video và ảnh cùng lúc).');
      return;
    }

    setUploading(true);
    setRenderedPreviewUrl(null);
    try {
      const targetFiles = hasVideo ? [files[0]] : files;
      const res = await api.uploadMedia(targetFiles);
      if (hasVideo) {
        setMediaType('video');
        setMediaFiles(res.files);
      } else {
        setMediaType('images');
        setMediaFiles((prev) => (mediaType === 'images' ? [...prev, ...res.files] : res.files));
      }
      onToast('success', hasVideo ? 'Đã tải video lên thành công!' : `Đã tải ${res.files.length} ảnh thành công!`);
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const moveImage = (index: number, delta: number) => {
    const next = [...mediaFiles];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setMediaFiles(next);
    setRenderedPreviewUrl(null);
  };

  const removeMedia = (index: number) => {
    setMediaFiles((prev) => prev.filter((_, i) => i !== index));
    setRenderedPreviewUrl(null);
  };

  const handleSpintaxPreview = async () => {
    if (!captionRaw.trim()) return;
    try {
      const res = await api.previewSpintax(captionRaw, 3);
      setSpintaxSamples(res.variants);
    } catch {
      // ignore
    }
  };

  const handleRandomMusic = async () => {
    if (randomizingMusic) return;
    setRandomizingMusic(true);
    setRenderedPreviewUrl(null);
    const isPhotoCarousel =
      mediaType === 'images' && (slideshowConfig.imageMode || 'photo_carousel') === 'photo_carousel';
    const currentTitle = (musicConfig.title || musicConfig.tiktokKeyword || '').toLowerCase();

    try {
      // Nếu có Kho nhạc cá nhân và đang đăng video/slideshow FFmpeg (hoặc 50% ngẫu nhiên), ưu tiên lấy từ Kho nhạc
      if (!isPhotoCarousel && tracks.length > 0 && Math.random() < 0.65) {
        const pool = tracks.filter((t) => t.title.toLowerCase() !== currentTitle);
        const picked = (pool.length > 0 ? pool : tracks)[Math.floor(Math.random() * (pool.length || tracks.length))];
        setMusicMode('local_mix');
        setMusicConfig({
          trackId: picked.id,
          title: picked.title,
          artist: picked.artist,
          artworkUrl: picked.artwork_url,
          filePath: picked.file_path,
          startSec: 0,
          originalVolume: 1.0,
          musicVolume: mediaType === 'images' ? 0.85 : 0.4,
        });
        onToast('success', `🎲 Đã chọn nhạc ngẫu nhiên từ kho: "${picked.title}"`);
        return;
      }

      // Tìm ngẫu nhiên bài hit V-Pop trực tuyến để có cả ảnh bìa + nghe thử 30s
      const q = RANDOM_ONLINE_QUERIES[Math.floor(Math.random() * RANDOM_ONLINE_QUERIES.length)];
      const results = await api.searchOnlineMusic(q, 'all').catch(() => []);
      const filtered = results.filter((r) => r.title.toLowerCase() !== currentTitle);
      if (filtered.length > 0) {
        const item = filtered[Math.floor(Math.random() * Math.min(8, filtered.length))];
        if (isPhotoCarousel) {
          setMusicMode('tiktok_sound');
          setMusicConfig({
            title: item.title,
            artist: item.artist,
            artworkUrl: item.artworkUrl,
            previewUrl: item.previewUrl,
            tiktokKeyword: `${item.title} ${item.artist}`.trim(),
          });
        } else {
          setMusicMode('online_mix');
          setMusicConfig({
            title: item.title,
            artist: item.artist,
            artworkUrl: item.artworkUrl,
            previewUrl: item.previewUrl,
            source: item.source,
            startSec: 0,
            originalVolume: 1.0,
            musicVolume: mediaType === 'images' ? 0.85 : 0.4,
          });
        }
        onToast('success', `🎲 Đã random nhạc: "${item.title} - ${item.artist}"`);
        return;
      }

      // Fallback tức thì từ danh sách bài hit TikTok Việt Nam
      const fallbackPool = RANDOM_TIKTOK_SONGS.filter((s) => s.title.toLowerCase() !== currentTitle);
      const song =
        (fallbackPool.length > 0 ? fallbackPool : RANDOM_TIKTOK_SONGS)[
          Math.floor(Math.random() * (fallbackPool.length || RANDOM_TIKTOK_SONGS.length))
        ];
      setMusicMode('tiktok_sound');
      setMusicConfig({
        title: song.title,
        artist: song.artist,
        tiktokKeyword: song.title,
      });
      onToast('success', `🎲 Đã random nhạc TikTok: "${song.title}"`);
    } finally {
      setRandomizingMusic(false);
    }
  };

  const applyViralTags = (baseTags: string) => {
    const viralExtras = ['#viral', '#xuhuong', '#fyp', '#trending'];
    const existing = new Set(
      (baseTags.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.toLowerCase())
    );
    const additions = viralExtras.filter((t) => !existing.has(t.toLowerCase()));
    return `${baseTags.trim()} ${additions.join(' ')}`.trim();
  };

  const handleRandomTemplate = () => {
    if (templates.length === 0) {
      onToast('info', 'Chưa có mẫu caption nào — bấm "+ Nhập nhanh nhiều mẫu" để dán danh sách mẫu vào.');
      setBulkTplOpen(true);
      return;
    }
    const pool = templates.filter((t) => t.caption.trim() !== captionRaw.trim());
    const chosen = (pool.length > 0 ? pool : templates)[Math.floor(Math.random() * (pool.length || templates.length))];
    setCaptionRaw(chosen.caption);
    if (chosen.hashtags) {
      setHashtags(applyViralTags(chosen.hashtags));
    }
    onToast('success', `🎲 Đã chọn mẫu ngẫu nhiên: "${chosen.name}"`);
  };

  const handleSaveBulkTemplates = async () => {
    if (!bulkTplText.trim()) {
      onToast('error', 'Vui lòng dán ít nhất 1 dòng mẫu kèm hashtag.');
      return;
    }
    setSavingBulkTpl(true);
    try {
      const res = await api.bulkCreateTemplates({
        text: bulkTplText,
        category: 'Mẫu nhanh',
        extraTags: bulkTplExtraTags,
      });
      onToast('success', `Đã lưu ${res.count} mẫu caption (kèm tag viral) vào Kho!`);
      setBulkTplText('');
      setBulkTplOpen(false);
      onCreated();
      if (res.templates?.[0]) {
        const picked = res.templates[Math.floor(Math.random() * res.templates.length)];
        setCaptionRaw(picked.caption);
        if (picked.hashtags) setHashtags(picked.hashtags);
      }
    } catch (err: any) {
      onToast('error', err?.message || 'Lưu mẫu thất bại.');
    } finally {
      setSavingBulkTpl(false);
    }
  };

  const handleRenderPreview = async () => {
    if (!mediaFiles.length) {
      onToast('error', 'Hãy tải ảnh hoặc video lên trước khi render bản xem trước.');
      return;
    }
    setRenderingPreview(true);
    try {
      const res = await api.previewRender({
        media_type: mediaType,
        media_files: mediaFiles,
        slideshow_config: slideshowConfig,
        music_mode: musicMode,
        music_config: musicConfig,
        anti_duplicate: false,
      });
      setRenderedPreviewUrl(res.url);
      onToast('success', 'Đã dựng xong video xem trước bằng FFmpeg! Bấm Play trên khung điện thoại để xem.');
    } catch (err: any) {
      onToast('error', `Lỗi render xem trước: ${err.message}`);
    } finally {
      setRenderingPreview(false);
    }
  };

  const toggleAccount = (id: string) => {
    setSelectedAccountIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllReady = () => {
    const readyIds = accounts.filter((a) => a.status === 'ready').map((a) => a.id);
    if (readyIds.length === 0) {
      setSelectedAccountIds(accounts.map((a) => a.id));
    } else {
      setSelectedAccountIds(readyIds);
    }
  };

  const setQuickTime = (minutesFromNow: number, presetHour?: { dayOffset: number; hour: number }) => {
    const d = new Date();
    if (presetHour) {
      d.setDate(d.getDate() + presetHour.dayOffset);
      d.setHours(presetHour.hour, 0, 0, 0);
    } else {
      d.setTime(Date.now() + minutesFromNow * 60000);
    }
    setScheduledAt(toLocalDatetimeInput(d));
  };

  const computedSchedulePreview = useMemo(() => {
    if (selectedAccountIds.length === 0) return [];
    const baseTime =
      postMode === 'local_schedule' || postMode === 'tiktok_schedule'
        ? new Date(scheduledAt).getTime()
        : Date.now();
    return selectedAccountIds.map((accId, idx) => {
      const acc = accounts.find((a) => a.id === accId);
      const t = new Date(baseTime + idx * staggerMinutes * 60000);
      return {
        acc,
        timeLabel:
          postMode === 'draft'
            ? 'Lưu bản nháp ngay'
            : postMode === 'now' && (idx === 0 || staggerMinutes === 0)
              ? 'Chạy ngay lập tức'
              : formatDateTime(t.toISOString()),
      };
    });
  }, [selectedAccountIds, accounts, postMode, scheduledAt, staggerMinutes]);

  const handleSubmit = async () => {
    if (mediaFiles.length === 0) {
      onToast('error', 'Vui lòng tải lên ít nhất 1 ảnh hoặc video.');
      return;
    }
    if (selectedAccountIds.length === 0) {
      onToast('error', 'Vui lòng chọn ít nhất 1 tài khoản TikTok để đăng.');
      return;
    }

    let buffConfigPayload: PostBuffConfig = { enabled: false };
    if (autoBuffEnabled && postMode !== 'draft') {
      if (!selectedAutoBuffMap) {
        onToast('error', 'Bạn đang bật Tự động buff — vui lòng chọn server buff trước khi đăng.');
        return;
      }
      const qty = Math.round(Number(autoBuffQty) || 0);
      if (!qty || qty < selectedAutoBuffMap.min || qty > selectedAutoBuffMap.max) {
        onToast(
          'error',
          `Số lượng tự động buff phải trong khoảng ${selectedAutoBuffMap.min} – ${selectedAutoBuffMap.max}.`
        );
        return;
      }
      buffConfigPayload = {
        enabled: true,
        servicePath: autoBuffServices?.servicePath || autoBuffPath,
        serviceTitle: autoBuffServices?.serviceName || 'Tiktok Views Xu Hướng',
        mapId: selectedAutoBuffMap.id,
        serviceName: selectedAutoBuffMap.name,
        unitPrice: selectedAutoBuffMap.unitPrice,
        quantity: qty,
        delayMinutes: Math.max(0, Math.min(10080, Number(autoBuffDelayMin) || 60)),
        verifyPublic: autoBuffVerifyPublic,
      };
    }

    setSubmitting(true);
    try {
      const payload = {
        account_ids: selectedAccountIds,
        media_type: mediaType,
        media_files: mediaFiles,
        slideshow_config: slideshowConfig,
        caption_raw: captionRaw,
        hashtags,
        music_mode: musicMode,
        music_config: musicConfig,
        buff_config: buffConfigPayload,
        post_mode: postMode,
        scheduled_at:
          postMode === 'local_schedule' || postMode === 'tiktok_schedule'
            ? new Date(scheduledAt).toISOString()
            : null,
        stagger_minutes: selectedAccountIds.length > 1 ? staggerMinutes : 0,
        privacy,
        anti_duplicate: selectedAccountIds.length > 1 ? antiDuplicate : false,
      };
      const res = await api.createPosts(payload);
      onToast('success', `Đã tạo ${res.count} tác vụ đăng bài thành công! Chuyển sang theo dõi hàng đợi.`);
      onCreated();
      onNavigate('queue');
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const previewAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountIds[0]) || accounts[0] || null,
    [accounts, selectedAccountIds]
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_340px] gap-5 xl:gap-6 items-start w-full max-w-full">
      {/* Left Editor Column */}
      <div className="space-y-5 min-w-0 w-full">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-white tracking-tight">Soạn & Đăng bài TikTok</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Tải ảnh hoặc video, tìm nhạc trực tiếp, nhập caption bán hàng và lên lịch đa kênh.
            </p>
          </div>
          {mediaFiles.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMediaFiles([]);
                setRenderedPreviewUrl(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-xs text-zinc-300 hover:text-rose-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xóa media
            </button>
          )}
        </div>

        {/* Live Engagement Tracker (Tym, Bình luận, Lượt xem) right inside Composer */}
        <section className="rounded-2xl bg-gradient-to-br from-[#14141c] via-[#111116] to-[#191118] border border-white/[0.09] p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setTrackerOpen((o) => !o)}
              className="flex items-center gap-2.5 text-left cursor-pointer"
            >
              <div className="w-8 h-8 rounded-xl bg-[#fe2c55]/15 border border-[#fe2c55]/30 flex items-center justify-center text-[#fe2c55]">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                  Theo dõi Số lượng Tym & Bình luận trực tiếp
                  {trackerOpen ? (
                    <ChevronUp className="w-4 h-4 text-zinc-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-zinc-400" />
                  )}
                </h3>
                <p className="text-[11px] text-zinc-400">
                  {engagement?.summary.lastSyncedAt
                    ? `Cập nhật lúc ${formatDateTime(engagement.summary.lastSyncedAt)} • ${engagement.summary.videosCount} bài trên kênh`
                    : 'Đồng bộ số Tym, Bình luận & View thực tế của các bài đã đăng trên TikTok Studio'}
                </p>
              </div>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {accounts.length > 0 && (
                <select
                  value={trackerAccountId}
                  onChange={(e) => setTrackerAccountId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-[#18181f] border border-white/10 text-xs text-zinc-200"
                >
                  <option value="all">Tất cả kênh ({accounts.length})</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} {a.username ? `(@${a.username})` : ''}
                    </option>
                  ))}
                </select>
              )}

              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRefreshStats}
                  onChange={(e) => setAutoRefreshStats(e.target.checked)}
                  className="accent-[#fe2c55]"
                />
                Tự quét 2p/lần
              </label>

              <button
                type="button"
                disabled={syncingStats}
                onClick={() => handleSyncEngagement(false)}
                className="px-3.5 py-1.5 rounded-xl bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 border border-[#25f4ee]/30 text-xs font-bold text-[#25f4ee] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {syncingStats ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang quét ngầm...
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" /> Cập nhật Tym & Cmt
                  </>
                )}
              </button>
            </div>
          </div>

          {trackerOpen && (
            <>
              {/* 3 KPI Summary Cards: Tym, Cmt, Views */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-[#fe2c55]/[0.08] border border-[#fe2c55]/25 flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-rose-200/80 truncate">Tổng Lượt Tym</p>
                    <p className="text-lg sm:text-xl font-extrabold text-white font-mono mt-0.5 truncate">
                      {(engagement?.summary.totalLikes ?? 0).toLocaleString('vi-VN')}
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-[#fe2c55]/20 text-[#fe2c55] flex items-center justify-center shrink-0">
                    <Heart className="w-4 h-4 fill-[#fe2c55]" />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[#25f4ee]/[0.07] border border-[#25f4ee]/25 flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-cyan-200/80 truncate">Tổng Bình luận</p>
                    <p className="text-lg sm:text-xl font-extrabold text-white font-mono mt-0.5 truncate">
                      {(engagement?.summary.totalComments ?? 0).toLocaleString('vi-VN')}
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-[#25f4ee]/20 text-[#25f4ee] flex items-center justify-center shrink-0">
                    <MessageCircle className="w-4 h-4" />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-white/[0.035] border border-white/10 flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-zinc-400 truncate">Tổng Lượt xem</p>
                    <p className="text-lg sm:text-xl font-extrabold text-white font-mono mt-0.5 truncate">
                      {(engagement?.summary.totalViews ?? 0).toLocaleString('vi-VN')}
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-white/[0.07] text-zinc-200 flex items-center justify-center shrink-0">
                    <Eye className="w-4 h-4" />
                  </div>
                </div>
              </div>

              {/* Per-post Engagement Rows */}
              {!engagement?.items?.length ? (
                <div className="py-5 px-4 rounded-xl bg-black/25 border border-dashed border-white/10 text-center">
                  <p className="text-xs text-zinc-300 font-medium">
                    Chưa có dữ liệu Tym & Bình luận — bấm <b>Cập nhật Tym & Cmt</b> ở góc phải để quét ngầm từ TikTok Studio (khoảng 4 giây)!
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {engagement.items.map((vid) => (
                    <div
                      key={vid.id}
                      className="flex flex-wrap 2xl:flex-nowrap items-center justify-between gap-2.5 p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.055] border border-white/[0.06] transition-all min-w-0"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1 basis-[220px]">
                        <div className="w-10 h-13 rounded-lg bg-zinc-900 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                          {vid.thumb_url ? (
                            <img src={vid.thumb_url} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                          ) : (
                            <Film className="w-4 h-4 text-zinc-500" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-white truncate">
                            {vid.title || `Bài đăng #${vid.item_id.slice(-6)}`}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400 mt-0.5">
                            <span className="font-semibold text-zinc-300 truncate max-w-full">
                              {vid.account_username ? `@${vid.account_username}` : vid.account_name}
                            </span>
                            {vid.published_label && <span>• {vid.published_label}</span>}
                            {vid.privacy_label && (
                              <span className="px-1.5 py-0.2 rounded bg-white/[0.06] text-[10px] text-zinc-300">
                                {vid.privacy_label}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Tym / Cmt / View Pills */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <span
                          title="Lượt xem"
                          className="px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-xs font-mono font-bold text-zinc-200 flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5 text-zinc-400" />
                          {vid.views_count.toLocaleString('vi-VN')}
                        </span>
                        <span
                          title="Số lượng Tym (Lượt thích)"
                          className="px-2.5 py-1 rounded-lg bg-[#fe2c55]/15 border border-[#fe2c55]/35 text-xs font-mono font-extrabold text-[#ff6080] flex items-center gap-1"
                        >
                          <Heart className="w-3.5 h-3.5 fill-[#fe2c55] text-[#fe2c55]" />
                          {vid.likes_count.toLocaleString('vi-VN')}
                        </span>
                        <span
                          title="Số lượng Bình luận"
                          className="px-2.5 py-1 rounded-lg bg-[#25f4ee]/12 border border-[#25f4ee]/30 text-xs font-mono font-extrabold text-[#25f4ee] flex items-center gap-1"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-[#25f4ee]" />
                          {vid.comments_count.toLocaleString('vi-VN')}
                        </span>

                        {vid.url && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCopyTrackedUrl(vid.url, vid.id)}
                              title="Copy link bài đăng"
                              className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-300 hover:text-white cursor-pointer"
                            >
                              {copiedVideoId === vid.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <a
                              href={vid.url}
                              target="_blank"
                              rel="noreferrer"
                              title="Mở xem trên TikTok"
                              className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-300 hover:text-white"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {/* 1. Media Upload Card */}
        <section className="rounded-2xl bg-[#111116] border border-white/[0.07] p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-[#fe2c55]/15 text-[#fe2c55] text-xs font-bold flex items-center justify-center shrink-0">
                1
              </span>
              Ảnh hoặc Video bán hàng
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
              <Film className="w-3.5 h-3.5 text-[#25f4ee]" /> Video MP4/MOV
              <span className="mx-1">•</span>
              <ImageIcon className="w-3.5 h-3.5 text-[#fe2c55]" /> 1–35 Ảnh (Cuộn ngang TikTok hoặc Slideshow)
            </div>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFilesSelected(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-white/12 hover:border-[#25f4ee]/60 rounded-2xl p-7 text-center bg-white/[0.02] hover:bg-white/[0.04] transition-all cursor-pointer group"
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/*,image/*"
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files)}
            />
            {uploading ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="w-8 h-8 animate-spin text-[#25f4ee]" />
                <p className="text-sm font-semibold text-white">Đang tải file lên máy chủ...</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <div className="w-12 h-12 rounded-2xl bg-white/[0.05] group-hover:bg-[#fe2c55]/15 border border-white/10 flex items-center justify-center transition-all">
                  <Upload className="w-5 h-5 text-zinc-300 group-hover:text-[#fe2c55]" />
                </div>
                <p className="text-sm font-bold text-white">Kéo thả Video hoặc chùm Ảnh vào đây</p>
                <p className="text-xs text-zinc-400">
                  Hỗ trợ MP4, MOV, WebM hoặc 1–35 ảnh JPG, PNG, WebP (đăng dạng <b>Ảnh cuộn ngang chuẩn TikTok</b> hoặc dựng Video Slideshow)
                </p>
              </div>
            )}
          </div>

          {/* Media List & Slideshow Settings */}
          {mediaFiles.length > 0 && (
            <div className="space-y-3">
              {mediaType === 'video' ? (
                <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-lg bg-[#25f4ee]/15 text-[#25f4ee] flex items-center justify-center shrink-0">
                      <Film className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{mediaFiles[0].originalName}</p>
                      <p className="text-xs text-zinc-400">
                        {(mediaFiles[0].size / (1024 * 1024)).toFixed(1)} MB
                        {mediaFiles[0].duration ? ` • ${Math.round(mediaFiles[0].duration)}s` : ''}
                        {mediaFiles[0].width ? ` • ${mediaFiles[0].width}×${mediaFiles[0].height}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeMedia(0)}
                    className="p-2 rounded-lg hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                    {mediaFiles.map((f, idx) => (
                      <div
                        key={f.filename}
                        className="relative aspect-[9/14] rounded-xl overflow-hidden border border-white/10 bg-black group"
                      >
                        <img src={f.url} alt="" className="w-full h-full object-cover" />
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold text-white">
                          #{idx + 1}
                        </span>
                        <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => moveImage(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 rounded bg-black/80 text-white disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowLeft className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveImage(idx, 1)}
                              disabled={idx === mediaFiles.length - 1}
                              className="p-1 rounded bg-black/80 text-white disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeMedia(idx)}
                            className="p-1 rounded bg-rose-600 text-white cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Mode Switcher: Native Swipeable Photo Carousel vs FFmpeg Video Slideshow */}
                  <div className="space-y-3 p-4 rounded-xl bg-white/[0.03] border border-white/[0.07]">
                    <label className="block text-xs font-bold text-white">Kiểu đăng bài Ảnh lên TikTok:</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSlideshowConfig((s) => ({ ...s, imageMode: 'photo_carousel' }));
                          setRenderedPreviewUrl(null);
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          (slideshowConfig.imageMode || 'photo_carousel') === 'photo_carousel'
                            ? 'bg-[#fe2c55]/15 border-[#fe2c55]/60 text-white'
                            : 'bg-white/[0.02] border-white/[0.08] text-zinc-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white">📸 Ảnh cuộn ngang (Photo Carousel)</span>
                          <span className="px-1.5 py-0.5 rounded bg-[#25f4ee]/20 text-[#25f4ee] text-[10px] font-bold">
                            Chuẩn TikTok
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-1 leading-snug">
                          Người xem tự lướt ngang qua lại từng ảnh (1/{mediaFiles.length}), giữ nét ảnh gốc 100%, tự gắn nhạc trên TikTok.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSlideshowConfig((s) => ({ ...s, imageMode: 'video_slideshow' }));
                          setRenderedPreviewUrl(null);
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          slideshowConfig.imageMode === 'video_slideshow'
                            ? 'bg-[#25f4ee]/12 border-[#25f4ee]/60 text-white'
                            : 'bg-white/[0.02] border-white/[0.08] text-zinc-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <span className="text-xs font-bold text-white">🎬 Dựng thành Video 9:16 (FFmpeg)</span>
                        <p className="text-[11px] text-zinc-400 mt-1 leading-snug">
                          Ghép chùm ảnh + file nhạc MP3 trên máy thành 1 video tự động chuyển cảnh mượt.
                        </p>
                      </button>
                    </div>

                    {(slideshowConfig.imageMode || 'photo_carousel') === 'photo_carousel' ? (
                      <div className="pt-1">
                        <label className="flex items-center justify-between text-xs font-semibold text-zinc-300 mb-1.5">
                          <span>Tiêu đề bài ảnh (tùy chọn, hiện chữ đậm trên Caption)</span>
                          <span className="font-mono text-[11px] text-zinc-500">
                            {(slideshowConfig.photoTitle || '').length}/90
                          </span>
                        </label>
                        <input
                          type="text"
                          maxLength={90}
                          value={slideshowConfig.photoTitle || ''}
                          onChange={(e) => setSlideshowConfig((s) => ({ ...s, photoTitle: e.target.value }))}
                          placeholder="VD: Top 3 mẫu hot nhất tuần này 🔥"
                          className="w-full px-3.5 py-2 rounded-xl bg-[#18181f] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#25f4ee]"
                        />
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/[0.06]">
                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                            Thời lượng mỗi ảnh ({slideshowConfig.durationPerImage}s)
                          </label>
                          <input
                            type="range"
                            min={1.5}
                            max={8}
                            step={0.5}
                            value={slideshowConfig.durationPerImage}
                            onChange={(e) => {
                              setSlideshowConfig((s) => ({ ...s, durationPerImage: Number(e.target.value) }));
                              setRenderedPreviewUrl(null);
                            }}
                            className="w-full"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Hiệu ứng chuyển ảnh</label>
                          <select
                            value={slideshowConfig.transition}
                            onChange={(e) => {
                              setSlideshowConfig((s) => ({ ...s, transition: e.target.value as any }));
                              setRenderedPreviewUrl(null);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#18181f] border border-white/10 text-xs text-white"
                          >
                            <option value="fade">Mờ dần (Fade mượt)</option>
                            <option value="slideleft">Trượt sang trái</option>
                            <option value="slideright">Trượt sang phải</option>
                            <option value="zoomin">Thu phóng (Zoom)</option>
                            <option value="none">Cắt nhanh (Không hiệu ứng)</option>
                          </select>
                        </div>
                        <div className="flex items-center">
                          <label className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slideshowConfig.kenBurns}
                              onChange={(e) => {
                                setSlideshowConfig((s) => ({ ...s, kenBurns: e.target.checked }));
                                setRenderedPreviewUrl(null);
                              }}
                              className="rounded accent-[#fe2c55]"
                            />
                            Hiệu ứng zoom nhẹ (Ken Burns)
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        {/* 2. Music Search & Mixer Card */}
        <section className="rounded-2xl bg-[#111116] border border-white/[0.07] p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-[#25f4ee]/15 text-[#25f4ee] text-xs font-bold flex items-center justify-center">
                2
              </span>
              Nhạc nền & Âm thanh
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={randomizingMusic}
                onClick={handleRandomMusic}
                className="px-3.5 py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/35 text-purple-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {randomizingMusic ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Dices className="w-3.5 h-3.5" />}
                Random nhạc
              </button>
              <button
                type="button"
                onClick={() => setMusicModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#fe2c55] to-[#ff4d79] text-white text-xs font-bold flex items-center gap-1.5 hover:opacity-95 shadow-md shadow-[#fe2c55]/20 cursor-pointer"
              >
                <Music className="w-3.5 h-3.5" />
                {musicMode === 'none' ? 'Tìm & Chọn Nhạc ngay' : 'Đổi bài nhạc khác'}
              </button>
            </div>
          </div>

          {musicMode === 'none' ? (
            <div
              onClick={() => setMusicModalOpen(true)}
              className="p-4 rounded-xl bg-white/[0.025] hover:bg-white/[0.05] border border-dashed border-white/10 flex items-center justify-between cursor-pointer transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/[0.05] flex items-center justify-center text-zinc-400">
                  <Music className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-zinc-200">Chưa chọn nhạc (Giữ âm thanh gốc của video)</p>
                  <p className="text-xs text-zinc-500">
                    Bấm vào đây để tìm kiếm bài hát online, nghe thử 30s hoặc lấy nhạc từ Kho cá nhân
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-[#25f4ee]">Tìm nhạc →</span>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-zinc-800 shrink-0 flex items-center justify-center">
                    {musicConfig.artworkUrl ? (
                      <img src={musicConfig.artworkUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Music className="w-5 h-5 text-[#25f4ee]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-white truncate">{musicConfig.title || musicConfig.tiktokKeyword}</p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          musicMode === 'tiktok_sound' ||
                          (mediaType === 'images' && (slideshowConfig.imageMode || 'photo_carousel') === 'photo_carousel')
                            ? 'bg-[#25f4ee]/20 text-[#25f4ee]'
                            : 'bg-[#fe2c55]/20 text-[#ff6080]'
                        }`}
                      >
                        {musicMode === 'tiktok_sound' ||
                        (mediaType === 'images' && (slideshowConfig.imageMode || 'photo_carousel') === 'photo_carousel')
                          ? 'Gắn nhạc trên TikTok Studio'
                          : 'Ghép trực tiếp (FFmpeg)'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {musicConfig.artist ||
                        (musicMode === 'tiktok_sound'
                          ? 'Tự động tìm & gắn khi upload lên TikTok'
                          : 'Kho nhạc cá nhân')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMusicMode('none');
                    setMusicConfig({ startSec: 0, originalVolume: 1.0, musicVolume: 0.4 });
                    setRenderedPreviewUrl(null);
                  }}
                  className="p-2 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {mediaType === 'images' && (slideshowConfig.imageMode || 'photo_carousel') === 'photo_carousel' ? (
                <p className="text-[11px] text-cyan-200/80 pt-2 border-t border-white/[0.06]">
                  ✨ Với chế độ <b>Ảnh cuộn ngang</b>, tool sẽ tự bấm <b>+ Thêm âm thanh</b> trên TikTok Studio để tìm và gắn bài hát này vào chùm ảnh của bạn!
                </p>
              ) : (musicMode === 'local_mix' || musicMode === 'online_mix') && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-white/[0.06]">
                  {mediaType === 'video' && (
                    <div>
                      <label className="flex items-center justify-between text-[11px] font-semibold text-zinc-400 mb-1.5">
                        <span className="flex items-center gap-1">
                          <Volume2 className="w-3.5 h-3.5" /> Tiếng gốc video
                        </span>
                        <span className="text-white font-mono">{Math.round((musicConfig.originalVolume ?? 1) * 100)}%</span>
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.05}
                        value={musicConfig.originalVolume ?? 1}
                        onChange={(e) => {
                          setMusicConfig((c) => ({ ...c, originalVolume: Number(e.target.value) }));
                          setRenderedPreviewUrl(null);
                        }}
                        className="w-full"
                      />
                    </div>
                  )}
                  <div>
                    <label className="flex items-center justify-between text-[11px] font-semibold text-zinc-400 mb-1.5">
                      <span className="flex items-center gap-1">
                        <Sliders className="w-3.5 h-3.5 text-[#fe2c55]" /> Âm lượng nhạc nền
                      </span>
                      <span className="text-white font-mono">{Math.round((musicConfig.musicVolume ?? 0.4) * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0.05}
                      max={1.5}
                      step={0.05}
                      value={musicConfig.musicVolume ?? 0.4}
                      onChange={(e) => {
                        setMusicConfig((c) => ({ ...c, musicVolume: Number(e.target.value) }));
                        setRenderedPreviewUrl(null);
                      }}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="flex items-center justify-between text-[11px] font-semibold text-zinc-400 mb-1.5">
                      <span>Cắt bắt đầu từ giây</span>
                      <span className="text-white font-mono">{musicConfig.startSec || 0}s</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      value={musicConfig.startSec || 0}
                      onChange={(e) => {
                        setMusicConfig((c) => ({ ...c, startSec: Math.max(0, Number(e.target.value)) }));
                        setRenderedPreviewUrl(null);
                      }}
                      className="w-full px-3 py-1 rounded-lg bg-[#18181f] border border-white/10 text-xs text-white font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 3. Caption & Hashtags Card */}
        <section className="rounded-2xl bg-[#111116] border border-white/[0.07] p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-purple-500/15 text-purple-400 text-xs font-bold flex items-center justify-center">
                3
              </span>
              Caption bán hàng & Hashtag
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRandomTemplate}
                className="px-3 py-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/35 text-purple-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Dices className="w-3.5 h-3.5" /> Random mẫu
              </button>
              <button
                type="button"
                onClick={() => setBulkTplOpen((o) => !o)}
                className="px-3 py-1.5 rounded-lg bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 border border-[#25f4ee]/30 text-[#25f4ee] text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Nhập nhanh nhiều mẫu
              </button>
              {templates.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const tpl = templates.find((t) => t.id === e.target.value);
                    if (tpl) {
                      setCaptionRaw(tpl.caption);
                      if (tpl.hashtags) setHashtags(applyViralTags(tpl.hashtags));
                    }
                    e.target.value = '';
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-zinc-200 cursor-pointer max-w-[240px]"
                >
                  <option value="">✨ Chọn từ {templates.length} mẫu có sẵn...</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id} className="bg-zinc-900">
                      [{t.category}] {t.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {bulkTplOpen && (
            <div className="rounded-xl bg-white/[0.03] border border-[#25f4ee]/30 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#25f4ee]">
                  Dán danh sách mẫu Caption (mỗi dòng 1 mẫu, tự động tách #hashtag cuối dòng)
                </p>
                <button
                  type="button"
                  onClick={() => setBulkTplOpen(false)}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <textarea
                rows={5}
                value={bulkTplText}
                onChange={(e) => setBulkTplText(e.target.value)}
                placeholder={'Mỗi dòng 1 mẫu kèm tag, ví dụ:\nTIÊU ĐỀ MẪU 1 #tag1 #tag2 #xuhuong\nTIÊU ĐỀ MẪU 2 #tag1 #meohay'}
                className="w-full px-3 py-2 rounded-xl bg-[#0b0b0e] border border-white/10 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#25f4ee] resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <span className="text-[11px] text-zinc-400 shrink-0">Tự nối thêm tag:</span>
                  <input
                    type="text"
                    value={bulkTplExtraTags}
                    onChange={(e) => setBulkTplExtraTags(e.target.value)}
                    className="flex-1 px-2.5 py-1 rounded-lg bg-[#0b0b0e] border border-white/10 text-xs text-[#25f4ee]"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingBulkTpl}
                  onClick={handleSaveBulkTemplates}
                  className="px-3.5 py-1.5 rounded-lg bg-[#25f4ee] text-black text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {savingBulkTpl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Lưu tất cả mẫu vào Kho
                </button>
              </div>
            </div>
          )}

          <div>
            <textarea
              rows={4}
              value={captionRaw}
              onChange={(e) => setCaptionRaw(e.target.value)}
              placeholder="Nhập nội dung bài đăng... Hỗ trợ Spintax đa kênh: {Siêu sale hôm nay|Deal hời cuối tuần} chỉ còn {99k|119k} 🔥"
              className="w-full px-4 py-3 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#25f4ee] resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSpintaxPreview}
                  className="text-[11px] font-semibold text-[#25f4ee] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  Xem thử biến thể Spintax
                </button>
                <span className="text-[11px] text-zinc-500">Dùng {'{A|B}'} để mỗi acc có cap khác nhau</span>
              </div>
              <span className="text-[11px] font-mono text-zinc-500">{captionRaw.length} / 2200</span>
            </div>

            {spintaxSamples.length > 0 && (
              <div className="mt-2 p-3 rounded-xl bg-[#25f4ee]/5 border border-[#25f4ee]/20 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#25f4ee]">Biến thể ngẫu nhiên cho các acc:</span>
                  <button
                    type="button"
                    onClick={() => setSpintaxSamples([])}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {spintaxSamples.map((s, i) => (
                  <p key={i} className="text-xs text-zinc-200 bg-black/30 px-2.5 py-1.5 rounded-lg whitespace-pre-line">
                    #{i + 1}: {s}
                  </p>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Hashtag</label>
            <input
              type="text"
              value={hashtags}
              onChange={(e) => setHashtags(e.target.value)}
              placeholder="#xuhuong #tiktokshop #review"
              className="w-full px-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-[#25f4ee] placeholder-zinc-500 focus:outline-none focus:border-[#25f4ee]"
            />
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <button
                type="button"
                onClick={() => setHashtags((prev) => applyViralTags(prev))}
                className="px-2.5 py-0.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] font-bold text-emerald-300 border border-emerald-500/30 cursor-pointer"
              >
                + Bộ tag Viral
              </button>
              {SALES_HASHTAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    setHashtags((prev) => (prev.includes(tag) ? prev : `${prev.trim()} ${tag}`.trim()))
                  }
                  className="px-2 py-0.5 rounded-md bg-white/[0.04] hover:bg-[#25f4ee]/15 text-[11px] text-zinc-300 hover:text-[#25f4ee] border border-white/[0.06] cursor-pointer"
                >
                  + {tag}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 4. Multi-Account Target Selection */}
        <section className="rounded-2xl bg-[#111116] border border-white/[0.07] p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-bold flex items-center justify-center">
                4
              </span>
              Chọn Tài khoản TikTok đăng bài ({selectedAccountIds.length} đã chọn)
            </h3>
            <div className="flex items-center gap-2">
              {accounts.length > 0 && (
                <button
                  type="button"
                  onClick={selectAllReady}
                  className="text-xs font-semibold text-[#25f4ee] hover:underline cursor-pointer"
                >
                  Chọn tất cả sẵn sàng
                </button>
              )}
              {selectedAccountIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedAccountIds([])}
                  className="text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
                >
                  Bỏ chọn
                </button>
              )}
            </div>
          </div>

          {accounts.length === 0 ? (
            <div className="p-5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-amber-200">Chưa có tài khoản TikTok nào!</p>
                <p className="text-xs text-amber-200/75 mt-0.5">
                  Hãy thêm tài khoản, gắn proxy riêng và đăng nhập TikTok 1 lần trước khi đăng bài.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('accounts')}
                className="px-4 py-2 rounded-xl bg-amber-500 text-black text-xs font-bold shrink-0 cursor-pointer"
              >
                Thêm tài khoản ngay
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {accounts.map((acc) => {
                const selected = selectedAccountIds.includes(acc.id);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => toggleAccount(acc.id)}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center gap-3 cursor-pointer ${
                      selected
                        ? 'bg-[#fe2c55]/12 border-[#fe2c55]/60 shadow-md shadow-[#fe2c55]/10'
                        : 'bg-white/[0.025] border-white/[0.07] hover:bg-white/[0.05]'
                    }`}
                  >
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-extrabold text-white shrink-0 relative"
                      style={{ backgroundColor: acc.avatar_color || '#fe2c55' }}
                    >
                      {acc.name.slice(0, 1).toUpperCase()}
                      {selected && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#fe2c55] border-2 border-[#111116] flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 text-white" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{acc.name}</p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {acc.username ? `@${acc.username}` : acc.group_name}
                        {acc.proxy_host ? ` • ${acc.proxy_type === 'rotating' ? 'Xoay' : 'Tĩnh'}` : ' • IP máy'}
                      </p>
                    </div>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        acc.status === 'ready' ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                      title={acc.status === 'ready' ? 'Đã đăng nhập' : 'Chưa đăng nhập'}
                    />
                  </button>
                );
              })}
            </div>
          )}

          {/* Multi-account stagger & anti-duplicate */}
          {selectedAccountIds.length > 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-white/[0.03] border border-white/[0.07]">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#25f4ee]" />
                  Giãn cách đăng giữa các acc (phút)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={staggerMinutes}
                  onChange={(e) => setStaggerMinutes(Math.max(0, Number(e.target.value)))}
                  className="w-full px-3 py-2 rounded-lg bg-[#18181f] border border-white/10 text-sm text-white font-mono"
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Đặt 15–30 phút để tránh đăng đồng loạt cùng lúc trên nhiều acc.
                </p>
              </div>
              <div className="flex flex-col justify-center">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={antiDuplicate}
                    onChange={(e) => setAntiDuplicate(e.target.checked)}
                    className="mt-1 accent-[#fe2c55]"
                  />
                  <div>
                    <span className="text-xs font-bold text-white flex items-center gap-1">
                      <Shield className="w-3.5 h-3.5 text-emerald-400" />
                      Chống trùng lặp Video đa kênh (Anti-Duplicate)
                    </span>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      Xóa metadata cũ và tạo biến thể nhẹ (mã hash khác nhau) cho từng tài khoản khi đăng.
                    </p>
                  </div>
                </label>
              </div>
            </div>
          )}
        </section>

        {/* 5. Post Mode & Scheduling */}
        <section className="rounded-2xl bg-[#111116] border border-white/[0.07] p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-sky-500/15 text-sky-400 text-xs font-bold flex items-center justify-center">
              5
            </span>
            Chế độ đăng bài & Hẹn giờ
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {[
              {
                id: 'now',
                title: 'Đăng ngay',
                desc: 'Chạy ngay lập tức vào hàng đợi',
                icon: Send,
              },
              {
                id: 'local_schedule',
                title: 'Hẹn giờ trên máy',
                desc: 'Đặt lịch không giới hạn ngày (mở máy tới giờ tự đăng)',
                icon: Clock,
              },
              {
                id: 'tiktok_schedule',
                title: 'Lên lịch TikTok Studio',
                desc: 'Hẹn trên máy chủ TikTok (tắt máy vẫn đăng • 15p–10 ngày)',
                icon: CloudUpload,
              },
              {
                id: 'draft',
                title: 'Lưu Bản nháp (Draft)',
                desc: 'Đẩy nháp để vào ĐT gắn giỏ hàng rồi bấm đăng',
                icon: FileText,
              },
            ].map((m) => {
              const Icon = m.icon;
              const active = postMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPostMode(m.id as any)}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-[#25f4ee]/10 border-[#25f4ee]/60 text-white'
                      : 'bg-white/[0.025] border-white/[0.07] text-zinc-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <Icon className={`w-4 h-4 mb-2 ${active ? 'text-[#25f4ee]' : 'text-zinc-400'}`} />
                  <p className="text-xs font-bold text-white">{m.title}</p>
                  <p className="text-[11px] text-zinc-400 mt-1 leading-snug">{m.desc}</p>
                </button>
              );
            })}
          </div>

          {(postMode === 'local_schedule' || postMode === 'tiktok_schedule') && (
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#25f4ee]" />
                  Chọn ngày & giờ đăng {selectedAccountIds.length > 1 ? '(cho tài khoản đầu tiên)' : ''}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setQuickTime(30)}
                    className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-[11px] text-zinc-200 cursor-pointer"
                  >
                    +30 phút
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickTime(60)}
                    className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-[11px] text-zinc-200 cursor-pointer"
                  >
                    +1 tiếng
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickTime(0, { dayOffset: 0, hour: 20 })}
                    className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-[11px] text-zinc-200 cursor-pointer"
                  >
                    20:00 hôm nay
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickTime(0, { dayOffset: 1, hour: 9 })}
                    className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-[11px] text-zinc-200 cursor-pointer"
                  >
                    09:00 ngày mai
                  </button>
                </div>
              </div>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#18181f] border border-white/15 text-sm text-white font-mono"
              />
            </div>
          )}

          {/* Schedule preview for multi-account */}
          {computedSchedulePreview.length > 1 && (
            <div className="p-3.5 rounded-xl bg-black/30 border border-white/[0.06] space-y-1.5">
              <p className="text-[11px] font-bold text-zinc-300">Lịch dự kiến rải bài theo từng tài khoản:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {computedSchedulePreview.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-white/[0.03]">
                    <span className="text-zinc-200 truncate">{item.acc?.name}</span>
                    <span className="text-[#25f4ee] font-mono text-[11px] shrink-0">{item.timeLabel}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Auto-Buff sau khi đăng bài */}
          {postMode !== 'draft' && (
            <div className="rounded-xl bg-gradient-to-br from-emerald-500/[0.06] via-white/[0.02] to-[#25f4ee]/[0.05] border border-white/[0.09] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoBuffEnabled}
                    onChange={(e) => setAutoBuffEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-400 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-emerald-400" />
                      Tự động lập lịch Buff sau khi đăng bài
                    </span>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      Đăng xong tự lưu lịch chờ (VD: sau 1 tiếng), tới giờ tự kiểm tra video công khai rồi đặt đơn buff ngầm.
                    </p>
                  </div>
                </label>
                {autoBuffEnabled && autoBuffServices?.balance !== null && typeof autoBuffServices?.balance !== 'undefined' && (
                  <span className="px-2.5 py-1 rounded-lg bg-[#25f4ee]/10 border border-[#25f4ee]/25 text-[11px] font-bold text-[#25f4ee]">
                    Số dư: {formatVnd(autoBuffServices.balance)}
                  </span>
                )}
              </div>

              {autoBuffEnabled && (
                <div className="space-y-3 pt-2 border-t border-white/[0.07]">
                  {/* Chọn dịch vụ buff */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(autoBuffServices?.availableServices?.length
                      ? autoBuffServices.availableServices
                      : FALLBACK_BUFF_SERVICES
                    )
                      .slice(0, 6)
                      .map((sv) => {
                        const isActive = autoBuffPath === sv.path;
                        const isTrending = sv.slug === 'tiktok-views-xu-huong';
                        return (
                          <button
                            key={sv.path}
                            type="button"
                            disabled={autoBuffLoading}
                            onClick={() => setAutoBuffPath(sv.path)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                              isActive
                                ? isTrending
                                  ? 'bg-emerald-500 text-black'
                                  : 'bg-[#fe2c55] text-white'
                                : 'bg-white/[0.05] hover:bg-white/10 text-zinc-300 border border-white/[0.08]'
                            }`}
                          >
                            {isTrending && <Flame className="w-3 h-3" />}
                            {sv.shortLabel}
                          </button>
                        );
                      })}
                    <button
                      type="button"
                      onClick={() => loadAutoBuffServices(autoBuffPath, true)}
                      disabled={autoBuffLoading}
                      className="px-2 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-400 hover:text-white text-[11px] flex items-center gap-1 cursor-pointer ml-auto"
                    >
                      <RefreshCw className={`w-3 h-3 ${autoBuffLoading ? 'animate-spin' : ''}`} /> Tải giá
                    </button>
                  </div>

                  {autoBuffError && (
                    <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-[11.5px] text-rose-300 flex items-center justify-between gap-2">
                      <span>{autoBuffError}</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('buff')}
                        className="px-2 py-1 rounded bg-white/10 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        Mở tab Buff
                      </button>
                    </div>
                  )}

                  {autoBuffServices && !autoBuffServices.loggedIn && (
                    <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11.5px] text-amber-200 flex items-center justify-between gap-2">
                      <span>Chưa đăng nhập web buff. Hãy vào tab Buff tương tác đăng nhập 1 lần để lịch chạy tự động.</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('buff')}
                        className="px-2.5 py-1 rounded-lg bg-amber-400 text-black text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        Đăng nhập
                      </button>
                    </div>
                  )}

                  {autoBuffWarning && (
                    <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11.5px] text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                      <span>{autoBuffWarning}</span>
                    </div>
                  )}

                  {autoBuffServices && autoBuffServices.maps.length > 0 && (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Chọn server buff</label>
                        <select
                          value={autoBuffMapId}
                          onChange={(e) => setAutoBuffMapId(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-xl bg-[#18181f] border border-white/10 text-xs text-white cursor-pointer"
                        >
                          {autoBuffServices.maps.map((m) => (
                            <option key={m.id} value={m.id} disabled={!m.active}>
                              {serverDisplayLabel(m.name)} — {formatVnd(m.unitPrice)}/cái · SL {m.min}–{m.max}
                              {!m.active ? ' (bảo trì)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                            Số lượng (mỗi bài)
                          </label>
                          <input
                            type="number"
                            value={autoBuffQty}
                            min={selectedAutoBuffMap?.min || 1}
                            max={selectedAutoBuffMap?.max || 1000000}
                            onChange={(e) => setAutoBuffQty(Number(e.target.value))}
                            className="w-full px-3 py-2 rounded-xl bg-[#18181f] border border-white/10 text-xs text-white font-mono"
                          />
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {autoBuffQuickQuantities.map((v) => (
                              <button
                                key={v}
                                type="button"
                                onClick={() => setAutoBuffQty(v)}
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer ${
                                  Number(autoBuffQty) === v
                                    ? 'bg-[#25f4ee]/20 text-[#25f4ee]'
                                    : 'bg-white/[0.06] text-zinc-300 hover:bg-white/10'
                                }`}
                              >
                                {v.toLocaleString('vi-VN')}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() =>
                                setAutoBuffQty(
                                  randomBuffQty(selectedAutoBuffMap?.min || 1, selectedAutoBuffMap?.max || 1000000)
                                )
                              }
                              className="px-2 py-0.5 rounded-md bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/35 text-purple-200 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Dices className="w-3 h-3" /> Random (3.5k–4.2k)
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                            Chờ sau khi đăng xong (phút)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={10080}
                            value={autoBuffDelayMin}
                            onChange={(e) => setAutoBuffDelayMin(Math.max(0, Number(e.target.value)))}
                            className="w-full px-3 py-2 rounded-xl bg-[#18181f] border border-white/10 text-xs text-white font-mono"
                          />
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {[
                              { label: '15 phút', v: 15 },
                              { label: '30 phút', v: 30 },
                              { label: '1 tiếng', v: 60 },
                              { label: '2 tiếng', v: 120 },
                            ].map((opt) => (
                              <button
                                key={opt.v}
                                type="button"
                                onClick={() => setAutoBuffDelayMin(opt.v)}
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer ${
                                  Number(autoBuffDelayMin) === opt.v
                                    ? 'bg-emerald-500 text-black'
                                    : 'bg-white/[0.06] text-zinc-300 hover:bg-white/10'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <label className="flex items-center gap-2 text-[11.5px] text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={autoBuffVerifyPublic}
                            onChange={(e) => setAutoBuffVerifyPublic(e.target.checked)}
                            className="accent-emerald-400"
                          />
                          Tự kiểm tra video đã công khai (hết chờ duyệt) trước khi đặt đơn
                        </label>
                        {selectedAutoBuffMap && (
                          <span className="text-xs font-extrabold text-emerald-300">
                            Tạm tính:{' '}
                            {formatVnd(
                              Math.ceil(selectedAutoBuffMap.unitPrice * (Number(autoBuffQty) || 0) * 100) /
                                100 *
                                Math.max(1, selectedAccountIds.length)
                            )}
                            {selectedAccountIds.length > 1 ? ` (${selectedAccountIds.length} acc)` : ''}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/[0.06]">
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-zinc-400">Hiển thị:</label>
              <select
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value as any)}
                className="px-3 py-2 rounded-xl bg-[#18181f] border border-white/10 text-xs text-white"
              >
                <option value="public">Công khai (Mọi người)</option>
                <option value="friends">Bạn bè</option>
                <option value="private">Chỉ mình tôi</option>
              </select>
            </div>

            <button
              type="button"
              disabled={submitting || mediaFiles.length === 0 || selectedAccountIds.length === 0}
              onClick={handleSubmit}
              className="px-7 py-3 rounded-xl tiktok-gradient text-white text-sm font-extrabold shadow-xl shadow-[#fe2c55]/25 hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {postMode === 'draft'
                ? `Lưu Bản nháp (${selectedAccountIds.length} acc)`
                : postMode === 'now'
                  ? `Bắt đầu Đăng ngay (${selectedAccountIds.length} acc)`
                  : `Tạo Lịch đăng (${selectedAccountIds.length} acc)`}
            </button>
          </div>
        </section>
      </div>

      {/* Right Sticky 9:16 Live Preview */}
      <div className="xl:sticky xl:top-6 space-y-4 min-w-0 w-full">
        <div className="rounded-2xl bg-[#111116] border border-white/[0.07] p-4 sm:p-5 flex flex-col items-center overflow-hidden">
          <div className="w-full flex items-center justify-between mb-4">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#25f4ee]" />
              Xem trước trực tiếp
            </span>
            {renderedPreviewUrl && (
              <button
                type="button"
                onClick={() => setRenderedPreviewUrl(null)}
                className="text-[11px] font-semibold text-[#25f4ee] hover:underline cursor-pointer"
              >
                Quay lại UI giả lập
              </button>
            )}
          </div>

          <PhonePreview
            mediaType={mediaType}
            imageMode={slideshowConfig.imageMode || 'photo_carousel'}
            photoTitle={slideshowConfig.photoTitle || ''}
            mediaFiles={mediaFiles}
            renderedPreviewUrl={renderedPreviewUrl}
            durationPerImage={slideshowConfig.durationPerImage}
            caption={captionRaw}
            hashtags={hashtags}
            musicMode={musicMode}
            musicConfig={musicConfig}
            account={previewAccount}
          />

          {/* Render actual FFmpeg preview button (only needed for video or video_slideshow) */}
          {mediaFiles.length > 0 && !(mediaType === 'images' && (slideshowConfig.imageMode || 'photo_carousel') === 'photo_carousel') && (
            <button
              type="button"
              disabled={renderingPreview}
              onClick={handleRenderPreview}
              className="w-full mt-4 px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              {renderingPreview ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25f4ee]" />
                  Đang dựng thử video FFmpeg...
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5 text-[#25f4ee]" />
                  Render xem thử video + nhạc thật
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <MusicPickerModal
        open={musicModalOpen}
        onClose={() => setMusicModalOpen(false)}
        onToast={onToast}
        onSelect={(mode, cfg) => {
          setMusicMode(mode);
          setMusicConfig({
            ...cfg,
            startSec: cfg.startSec ?? 0,
            originalVolume: cfg.originalVolume ?? 1.0,
            musicVolume: cfg.musicVolume ?? (mediaType === 'images' ? 0.85 : 0.4),
          });
          setRenderedPreviewUrl(null);
          onToast('success', `Đã chọn nhạc: ${cfg.title || cfg.tiktokKeyword}`);
        }}
      />
    </div>
  );
};
