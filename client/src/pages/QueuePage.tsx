import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  Film,
  Heart,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageCircle,
  Music,
  Play,
  RefreshCw,
  Square,
  Terminal,
  Trash2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import BuffModal from '../components/BuffModal';
import { StatusBadge } from '../components/StatusBadge';
import { api, formatDateTime } from '../lib/api';
import type { PostItem } from '../types';

interface QueuePageProps {
  posts: PostItem[];
  onRefresh: () => void | Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const FILTERS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'completed', label: 'Danh sách video đã đăng' },
  { id: 'active', label: 'Đang chạy / Chờ lịch' },
  { id: 'waiting_captcha', label: 'Cần xác minh CAPTCHA' },
  { id: 'failed', label: 'Thất bại' },
];

export const QueuePage: React.FC<QueuePageProps> = ({ posts, onRefresh, onToast }) => {
  const [filter, setFilter] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [previewVideo, setPreviewVideo] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null);
  const [deleteOnTikTok, setDeleteOnTikTok] = useState(true);
  const [deletingMode, setDeletingMode] = useState<'video' | 'schedule' | null>(null);
  const [buffTarget, setBuffTarget] = useState<{ url: string; postId: string | null; title?: string } | null>(null);

  const isValidVideoLink = (url?: string | null) =>
    Boolean(url && (url.includes('/video/') || url.includes('/photo/')));

  // Keep selectedIds synced with existing posts
  useEffect(() => {
    const existing = new Set(posts.map((p) => p.id));
    setSelectedIds((prev) => prev.filter((id) => existing.has(id)));
  }, [posts]);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([Promise.resolve(onRefresh()), new Promise((r) => setTimeout(r, 550))]);
    } finally {
      setRefreshing(false);
    }
  };

  const copyText = async (text: string, idKey: string, toastMsg = 'Đã sao chép link bài đăng TikTok!') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(idKey);
    onToast('success', toastMsg);
    setTimeout(() => {
      setCopiedId((prev) => (prev === idKey ? null : prev));
    }, 2200);
  };

  const completedWithLinks = useMemo(
    () =>
      posts.filter(
        (p) => p.status === 'completed' && p.tiktok_url && (p.tiktok_url.includes('/video/') || p.tiktok_url.includes('/photo/'))
      ),
    [posts]
  );

  const filtered = useMemo(() => {
    if (filter === 'all') return posts;
    if (filter === 'active') {
      return posts.filter((p) => ['scheduled', 'queued', 'processing', 'waiting_captcha'].includes(p.status));
    }
    return posts.filter((p) => p.status === filter);
  }, [posts, filter]);

  const captchaPosts = useMemo(() => posts.filter((p) => p.status === 'waiting_captcha'), [posts]);

  const selectableFilteredIds = useMemo(
    () => filtered.filter((p) => p.status !== 'processing').map((p) => p.id),
    [filtered]
  );

  const allFilteredSelected =
    selectableFilteredIds.length > 0 && selectableFilteredIds.every((id) => selectedIds.includes(id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const removeSet = new Set(selectableFilteredIds);
      setSelectedIds((prev) => prev.filter((id) => !removeSet.has(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...selectableFilteredIds])]);
    }
  };

  const deleteTargetPosts = useMemo(() => {
    if (!deleteTargetIds) return [];
    const set = new Set(deleteTargetIds);
    return posts.filter((p) => set.has(p.id));
  }, [deleteTargetIds, posts]);

  const deleteStats = useMemo(() => {
    const completedCount = deleteTargetPosts.filter((p) => p.status === 'completed').length;
    const unpublishedCount = deleteTargetPosts.filter(
      (p) => p.status !== 'completed' && p.status !== 'processing'
    ).length;
    return {
      total: deleteTargetPosts.length,
      completedCount,
      unpublishedCount,
      canDeleteSchedule: unpublishedCount > 0,
    };
  }, [deleteTargetPosts]);

  const openDeletePopup = (ids: string[]) => {
    const valid = ids.filter(Boolean);
    if (valid.length === 0) return;
    setDeleteOnTikTok(true);
    setDeleteTargetIds(valid);
  };

  const executeBatchDelete = async (mode: 'video' | 'schedule') => {
    if (!deleteTargetIds || deleteTargetIds.length === 0) return;
    if (mode === 'schedule' && !deleteStats.canDeleteSchedule) {
      onToast('info', 'Lịch này đã đăng lên kênh rồi — không thể xóa lịch đăng, hãy chọn "Xóa video"!');
      return;
    }

    setDeletingMode(mode);
    try {
      const res = await api.batchDeletePosts({
        ids: deleteTargetIds,
        mode,
        deleteRemote: mode === 'video' ? deleteOnTikTok : false,
      });
      if (mode === 'schedule') {
        onToast(
          'success',
          `Đã xóa ${res.deletedCount} lịch đăng!${res.skippedCount ? ` (Bỏ qua ${res.skippedCount} bài đã đăng)` : ''}`
        );
      } else if (res.failed && res.failed.length > 0) {
        onToast(
          res.deletedCount > 0 ? 'info' : 'error',
          res.deletedCount > 0
            ? `Đã xóa ${res.deletedCount} video, còn ${res.failed.length} bài lỗi: ${res.failed[0].error}`
            : res.failed[0].error
        );
      } else {
        onToast(
          'success',
          `Đã xóa thành công ${res.deletedCount} video${deleteOnTikTok && deleteStats.completedCount > 0 ? ' (bao gồm xóa trên kênh TikTok)' : ''}!`
        );
      }
      const deletedSet = new Set(res.deletedIds || []);
      setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      if (!res.failed || res.failed.length === 0) {
        setDeleteTargetIds(null);
      }
      await Promise.resolve(onRefresh());
    } catch (err: any) {
      onToast('error', err?.message || 'Xóa thất bại.');
    } finally {
      setDeletingMode(null);
    }
  };

  const handleAction = async (fn: () => Promise<any>, successMsg: string) => {
    try {
      await fn();
      onToast('success', successMsg);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-white tracking-tight">Lịch đăng & Danh sách video đã đăng</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Quản lý danh sách video đã đăng kèm ngày giờ đăng chi tiết, theo dõi tiến trình và đặt Buff cho từng bài.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {completedWithLinks.length > 1 && (
            <button
              onClick={() =>
                copyText(
                  completedWithLinks.map((p) => p.tiktok_url).join('\n'),
                  'bulk_all',
                  `Đã sao chép toàn bộ ${completedWithLinks.length} link bài đăng!`
                )
              }
              className="px-3.5 py-2 rounded-xl bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 border border-[#25f4ee]/30 text-xs font-bold text-[#25f4ee] flex items-center gap-1.5 cursor-pointer"
            >
              {copiedId === 'bulk_all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copy tất cả Link ({completedWithLinks.length})
            </button>
          )}
          <button
            onClick={handleManualRefresh}
            disabled={refreshing}
            className="px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200 flex items-center gap-2 cursor-pointer disabled:opacity-70"
          >
            <RefreshCw className={`w-3.5 h-3.5 transition-transform ${refreshing ? 'animate-spin text-[#25f4ee]' : ''}`} />
            {refreshing ? 'Đang làm mới...' : 'Làm mới'}
          </button>
        </div>
      </div>

      {/* Prominent CAPTCHA Manual Intervention Alert */}
      {captchaPosts.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 space-y-3">
          <div className="flex items-center gap-2.5 text-amber-200 font-bold text-sm">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            Có {captchaPosts.length} bài đang tạm dừng chờ bạn xác minh CAPTCHA trên cửa sổ Chrome!
          </div>
          {captchaPosts.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-black/35 border border-amber-500/20"
            >
              <div>
                <p className="text-xs font-bold text-white">{p.account_name}</p>
                <p className="text-[11px] text-amber-200/80">
                  Hãy hoàn thành xác minh trên cửa sổ Chrome đang mở, sau đó bấm nút Tiếp tục bên phải.
                </p>
              </div>
              <button
                onClick={() =>
                  handleAction(() => api.resumePostCaptcha(p.id), 'Đã gửi lệnh tiếp tục sau khi xác minh CAPTCHA!')
                }
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle className="w-4 h-4" />
                Đã xác minh xong — Tiếp tục
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Filter Tabs & Multi-Select Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const count =
              f.id === 'all'
                ? posts.length
                : f.id === 'active'
                  ? posts.filter((p) => ['scheduled', 'queued', 'processing', 'waiting_captcha'].includes(p.status)).length
                  : posts.filter((p) => p.status === f.id).length;
            return (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                  filter === f.id
                    ? 'bg-white text-black'
                    : 'bg-white/[0.04] text-zinc-400 hover:text-white border border-white/[0.06]'
                }`}
              >
                {f.label}
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold ${
                    filter === f.id ? 'bg-black/15 text-black' : 'bg-white/[0.06] text-zinc-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {selectableFilteredIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200 flex items-center gap-1.5 cursor-pointer"
            >
              {allFilteredSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-[#25f4ee]" />
              ) : (
                <Square className="w-3.5 h-3.5 text-zinc-400" />
              )}
              {allFilteredSelected ? 'Bỏ chọn tất cả' : `Chọn tất cả (${selectableFilteredIds.length})`}
            </button>

            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => openDeletePopup(selectedIds)}
                className="px-3.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-extrabold text-rose-300 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Xóa đã chọn ({selectedIds.length})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Posts List */}
      {filtered.length === 0 ? (
        <div className="py-16 text-center rounded-2xl bg-[#111116] border border-white/[0.07]">
          <CalendarClock className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-zinc-300">Chưa có tác vụ nào trong mục này</p>
          <p className="text-xs text-zinc-500 mt-1">Vào mục Soạn & Đăng bài để tạo chiến dịch đăng bài tự động.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((post) => {
            const isExpanded = expandedId === post.id;
            const isSelected = selectedIds.includes(post.id);
            const hasValidLink = isValidVideoLink(post.tiktok_url);
            const modeLabel =
              post.post_mode === 'draft'
                ? 'Lưu Bản nháp'
                : post.post_mode === 'tiktok_schedule'
                  ? 'Lên lịch TikTok Studio'
                  : post.post_mode === 'local_schedule'
                    ? 'Hẹn giờ trên máy'
                    : 'Đăng ngay';

            return (
              <div
                key={post.id}
                className={`rounded-2xl bg-[#111116] border transition-all overflow-hidden ${
                  isSelected ? 'border-[#25f4ee]/55 bg-[#25f4ee]/[0.03]' : 'border-white/[0.07] hover:border-white/15'
                }`}
              >
                <div className="p-4 flex flex-col lg:flex-row lg:items-center gap-4">
                  {/* Multi-select Checkbox + Thumb */}
                  <div className="flex items-center gap-3 shrink-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={post.status === 'processing'}
                      onChange={() => toggleSelectOne(post.id)}
                      title="Chọn bài này"
                      className="w-4 h-4 rounded accent-[#25f4ee] cursor-pointer disabled:opacity-30"
                    />
                    <div className="w-14 h-20 rounded-xl bg-black border border-white/10 overflow-hidden shrink-0 flex items-center justify-center relative">
                    {post.media_files[0] && post.media_type === 'images' ? (
                      <img src={post.media_files[0].url} alt="" className="w-full h-full object-cover" />
                    ) : post.media_files[0] ? (
                      <Film className="w-5 h-5 text-[#25f4ee]" />
                    ) : (
                      <ImageIcon className="w-5 h-5 text-zinc-600" />
                    )}
                      <span className="absolute bottom-1 right-1 px-1 rounded bg-black/80 text-[9px] font-bold text-zinc-200">
                        {post.media_type === 'images' ? `${post.media_files.length} ảnh` : 'VID'}
                      </span>
                    </div>
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: post.account_color || '#fe2c55' }}
                      />
                      <span className="text-sm font-bold text-white">{post.account_name || 'Tài khoản'}</span>
                      {post.account_username && (
                        <span className="text-xs text-zinc-400">@{post.account_username}</span>
                      )}
                      <StatusBadge status={post.status} />
                      <span className="px-2 py-0.5 rounded-md bg-white/[0.05] text-[11px] text-zinc-300 font-medium">
                        {modeLabel}
                      </span>
                      {post.buff_config?.enabled && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10.5px] text-emerald-300 font-bold flex items-center gap-1">
                          <Zap className="w-3 h-3" />
                          Tự buff {post.buff_config.quantity?.toLocaleString('vi-VN')} sau {post.buff_config.delayMinutes ?? 60}p
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-zinc-300 line-clamp-2 whitespace-pre-line">
                      {post.caption_final || post.caption_raw || '(Không có caption)'}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                      {post.status === 'completed' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-semibold font-mono">
                          <CalendarClock className="w-3 h-3 text-emerald-400" />
                          Đăng lúc: {formatDateTime(post.published_at || post.updated_at)}
                        </span>
                      )}
                      {post.music_mode !== 'none' && (
                        <span className="flex items-center gap-1 text-[#25f4ee]">
                          <Music className="w-3 h-3" />
                          {post.music_config?.title || post.music_config?.tiktokKeyword || 'Có ghép nhạc'}
                        </span>
                      )}
                      {post.scheduled_at && (
                        <span className="font-mono">Hẹn lúc: {formatDateTime(post.scheduled_at)}</span>
                      )}
                      <span className="text-zinc-500">Tạo lúc: {formatDateTime(post.created_at)}</span>
                    </div>

                    {/* Progress bar & Step */}
                    {(post.status === 'processing' || post.status === 'waiting_captcha') && (
                      <div className="pt-1 space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#25f4ee] font-semibold">{post.step}</span>
                          <span className="font-mono text-zinc-300">{post.progress}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full tiktok-gradient transition-all duration-300"
                            style={{ width: `${Math.max(5, post.progress)}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {post.status === 'completed' && post.post_mode !== 'draft' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {hasValidLink ? (
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 max-w-full">
                            <Link2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <a
                              href={post.tiktok_url!}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-mono text-emerald-300 hover:underline truncate max-w-[360px]"
                            >
                              {post.tiktok_url}
                            </a>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25">
                            <Link2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="text-xs text-amber-200/90">
                              Chưa có link video (đang chờ TikTok duyệt hoặc bấm Cập nhật Tym & Cmt)
                            </span>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            if (!hasValidLink) {
                              onToast('info', 'Chưa có link video!');
                              return;
                            }
                            copyText(post.tiktok_url!, post.id);
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                            !hasValidLink
                              ? 'bg-white/[0.04] text-zinc-500 border border-white/[0.07] opacity-45 cursor-not-allowed'
                              : copiedId === post.id
                                ? 'bg-emerald-500 text-black cursor-pointer'
                                : 'bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 text-[#25f4ee] border border-[#25f4ee]/30 cursor-pointer'
                          }`}
                        >
                          {copiedId === post.id && hasValidLink ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Đã copy!
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy Link
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (!hasValidLink) {
                              onToast('info', 'Chưa có link video!');
                              return;
                            }
                            setBuffTarget({
                              url: post.tiktok_url!,
                              postId: post.id,
                              title: (post.caption_final || post.caption_raw || '').split('\n')[0],
                            });
                          }}
                          title={hasValidLink ? 'Buff like / view cho video này' : 'Chưa có link video'}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                            !hasValidLink
                              ? 'bg-white/[0.04] text-zinc-500 border border-white/[0.07] opacity-45 cursor-not-allowed'
                              : 'bg-[#fe2c55]/15 hover:bg-[#fe2c55]/25 text-[#ff6080] border border-[#fe2c55]/30 cursor-pointer'
                          }`}
                        >
                          <Zap className="w-3.5 h-3.5" /> Buff
                        </button>

                        {hasValidLink && (
                          <a
                            href={post.tiktok_url!}
                            target="_blank"
                            rel="noreferrer"
                            title="Mở xem bài trên TikTok"
                            className="p-1.5 rounded-xl bg-white/[0.05] hover:bg-white/10 text-zinc-300 hover:text-white"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}

                        {post.stats_updated_at && hasValidLink && (
                          <div className="flex items-center gap-1.5 ml-1">
                            <span className="px-2 py-1 rounded-lg bg-white/[0.05] border border-white/10 text-[11px] font-mono font-bold text-zinc-200 flex items-center gap-1">
                              <Eye className="w-3 h-3 text-zinc-400" /> {(post.views_count ?? 0).toLocaleString('vi-VN')}
                            </span>
                            <span className="px-2 py-1 rounded-lg bg-[#fe2c55]/15 border border-[#fe2c55]/30 text-[11px] font-mono font-bold text-[#ff6080] flex items-center gap-1">
                              <Heart className="w-3 h-3 fill-[#fe2c55] text-[#fe2c55]" /> {(post.likes_count ?? 0).toLocaleString('vi-VN')}
                            </span>
                            <span className="px-2 py-1 rounded-lg bg-[#25f4ee]/12 border border-[#25f4ee]/25 text-[11px] font-mono font-bold text-[#25f4ee] flex items-center gap-1">
                              <MessageCircle className="w-3 h-3 text-[#25f4ee]" /> {(post.comments_count ?? 0).toLocaleString('vi-VN')}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {post.error_message && (
                      <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-1.5">
                        {post.error_message}
                      </p>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {post.status === 'waiting_captcha' && (
                      <button
                        onClick={() =>
                          handleAction(() => api.resumePostCaptcha(post.id), 'Đang tiếp tục sau xác minh CAPTCHA!')
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-400 text-black text-xs font-bold cursor-pointer"
                      >
                        Tiếp tục
                      </button>
                    )}
                    {post.status === 'scheduled' && (
                      <button
                        onClick={() => handleAction(() => api.runPostNow(post.id), 'Đã chuyển sang chạy ngay!')}
                        title="Chạy ngay không chờ tới giờ"
                        className="px-3 py-1.5 rounded-lg bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 text-[#25f4ee] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" /> Chạy ngay
                      </button>
                    )}
                    {(post.status === 'failed' || post.status === 'cancelled') && (
                      <button
                        onClick={() => handleAction(() => api.retryPost(post.id), 'Đã đưa vào hàng đợi thử lại!')}
                        className="px-3 py-1.5 rounded-lg bg-[#fe2c55]/20 hover:bg-[#fe2c55]/30 text-[#ff6080] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Thử lại
                      </button>
                    )}
                    {post.rendered_file && (
                      <button
                        onClick={() => setPreviewVideo(`/media/rendered/${post.rendered_file}`)}
                        title="Xem video đã render"
                        className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-300 cursor-pointer"
                      >
                        <Film className="w-4 h-4" />
                      </button>
                    )}
                    {post.screenshot_file && (
                      <button
                        onClick={() => setPreviewImage(`/media/screenshots/${post.screenshot_file}`)}
                        title="Xem ảnh chụp màn hình TikTok"
                        className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-300 cursor-pointer"
                      >
                        <ImageIcon className="w-4 h-4" />
                      </button>
                    )}
                    {(post.status === 'scheduled' || post.status === 'queued') && (
                      <button
                        onClick={() => handleAction(() => api.cancelPost(post.id), 'Đã hủy tác vụ.')}
                        title="Hủy"
                        className="p-2 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : post.id)}
                      title="Xem nhật ký chi tiết"
                      className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-300 cursor-pointer"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                    {post.status !== 'processing' && (
                      <button
                        onClick={() => openDeletePopup([post.id])}
                        title="Xóa video / Xóa lịch đăng"
                        className="p-2 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Live Logs */}
                {isExpanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-white/[0.06] bg-black/30">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-400 mb-2">
                      <Terminal className="w-3.5 h-3.5 text-[#25f4ee]" />
                      Nhật ký chi tiết ({post.logs.length} bước)
                    </div>
                    <div className="space-y-1 max-h-56 overflow-y-auto font-mono text-[11px]">
                      {post.logs.map((entry, idx) => (
                        <div key={idx} className="flex gap-2.5">
                          <span className="text-zinc-500 shrink-0">
                            {new Date(entry.time).toLocaleTimeString('vi-VN')}
                          </span>
                          <span
                            className={
                              entry.level === 'error'
                                ? 'text-rose-400'
                                : entry.level === 'warn'
                                  ? 'text-amber-300'
                                  : entry.level === 'success'
                                    ? 'text-emerald-400'
                                    : 'text-zinc-300'
                            }
                          >
                            {entry.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Screenshot Lightbox */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <div className="relative max-w-5xl max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setPreviewImage(null)}
              className="absolute -top-3 -right-3 w-9 h-9 rounded-full bg-zinc-900 border border-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={previewImage} alt="Screenshot" className="max-h-[85vh] rounded-xl border border-white/15" />
          </div>
        </div>
      )}

      {/* Rendered Video Lightbox */}
      {previewVideo && (
        <div
          onClick={() => setPreviewVideo(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <div className="relative max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setPreviewVideo(null)}
              className="absolute -top-3 -right-3 z-10 w-9 h-9 rounded-full bg-zinc-900 border border-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <video src={previewVideo} controls autoPlay className="w-full rounded-2xl border border-white/15 bg-black" />
          </div>
        </div>
      )}

      {/* Popup chọn Xóa Video hoặc Xóa Lịch Đăng */}
      {deleteTargetIds && deleteTargetPosts.length > 0 && (
        <div
          onClick={() => !deletingMode && setDeleteTargetIds(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#121218] border border-white/12 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    Tùy chọn xóa ({deleteStats.total} mục đã chọn)
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    {deleteStats.completedCount > 0 && `${deleteStats.completedCount} bài đã đăng`}
                    {deleteStats.completedCount > 0 && deleteStats.unpublishedCount > 0 && ' · '}
                    {deleteStats.unpublishedCount > 0 && `${deleteStats.unpublishedCount} lịch chưa đăng`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(deletingMode)}
                onClick={() => setDeleteTargetIds(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              {/* Option 1: Xóa video */}
              <div className="rounded-xl bg-rose-500/[0.07] border border-rose-500/30 p-3.5 space-y-2.5">
                <button
                  type="button"
                  disabled={Boolean(deletingMode)}
                  onClick={() => executeBatchDelete('video')}
                  className="w-full py-2.5 px-4 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-all"
                >
                  {deletingMode === 'video' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Đang xóa video...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" /> Xóa video ({deleteStats.total})
                    </>
                  )}
                </button>
                {deleteStats.completedCount > 0 && (
                  <label className="flex items-center gap-2 text-[11.5px] text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deleteOnTikTok}
                      disabled={Boolean(deletingMode)}
                      onChange={(e) => setDeleteOnTikTok(e.target.checked)}
                      className="accent-rose-500"
                    />
                    Xóa luôn bài đã đăng trên kênh TikTok Studio & xóa file trên máy
                  </label>
                )}
              </div>

              {/* Option 2: Xóa lịch đăng (làm mờ nếu đã đăng) */}
              <div
                className={`rounded-xl border p-3.5 space-y-1.5 transition-all ${
                  deleteStats.canDeleteSchedule
                    ? 'bg-white/[0.03] border-white/12'
                    : 'bg-white/[0.02] border-white/[0.06]'
                }`}
              >
                <button
                  type="button"
                  disabled={Boolean(deletingMode)}
                  onClick={() => executeBatchDelete('schedule')}
                  className={`w-full py-2.5 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all ${
                    deleteStats.canDeleteSchedule
                      ? 'bg-amber-400 hover:bg-amber-300 text-black cursor-pointer'
                      : 'bg-white/[0.05] text-zinc-500 opacity-40 cursor-not-allowed'
                  }`}
                >
                  {deletingMode === 'schedule' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Đang xóa lịch đăng...
                    </>
                  ) : (
                    <>
                      <CalendarClock className="w-4 h-4" /> Xóa lịch đăng
                      {deleteStats.canDeleteSchedule ? ` (${deleteStats.unpublishedCount})` : ''}
                    </>
                  )}
                </button>
                <p className="text-[11px] text-zinc-500 text-center">
                  {deleteStats.canDeleteSchedule
                    ? 'Chỉ hủy và xóa các lịch hẹn chưa đăng khỏi hàng đợi.'
                    : 'Bài đã đăng lên kênh rồi nên nút Xóa lịch đăng bị khóa — hãy chọn Xóa video.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Buff đơn cho video đã đăng */}
      <BuffModal
        open={Boolean(buffTarget)}
        onClose={() => setBuffTarget(null)}
        onToast={onToast}
        initialUrl={buffTarget?.url}
        postId={buffTarget?.postId}
        postTitle={buffTarget?.title}
        onOrdered={onRefresh}
      />
    </div>
  );
};
