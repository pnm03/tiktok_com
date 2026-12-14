import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  Dices,
  ExternalLink,
  Flame,
  Loader2,
  LogIn,
  RefreshCw,
  X,
  Zap,
} from 'lucide-react';
import { api, formatDateTime } from '../lib/api';
import type {
  BuffAvailableService,
  BuffOrderItem,
  BuffOrderResultItem,
  BuffScheduleItem,
  BuffServiceMap,
  BuffServicesResult,
} from '../types';

export const FALLBACK_BUFF_SERVICES: BuffAvailableService[] = [
  {
    id: 58,
    slug: 'tiktok-views-xu-huong',
    path: '/services/dich-vu-tiktok/tiktok-views-xu-huong',
    name: 'Tiktok Views Xu Hướng',
    shortLabel: 'Views Xu Hướng',
    featured: true,
  },
  {
    id: 55,
    slug: 'tiktok-like-tim',
    path: '/services/dich-vu-tiktok/tiktok-like-tim',
    name: 'Tiktok Like, Tim',
    shortLabel: 'Like, Tim',
  },
  {
    id: 57,
    slug: 'tiktok-views',
    path: '/services/dich-vu-tiktok/tiktok-views',
    name: 'Tiktok Views',
    shortLabel: 'Views thường',
  },
  {
    id: 56,
    slug: 'tiktok-follower',
    path: '/services/dich-vu-tiktok/tiktok-follower',
    name: 'Tiktok Follower',
    shortLabel: 'Follower',
  },
  {
    id: 61,
    slug: 'tiktok-yeu-thich-save',
    path: '/services/dich-vu-tiktok/tiktok-yeu-thich-save',
    name: 'Tiktok Yêu Thích (Save)',
    shortLabel: 'Yêu Thích (Save)',
  },
  {
    id: 62,
    slug: 'tiktok-share',
    path: '/services/dich-vu-tiktok/tiktok-share',
    name: 'Tiktok Share',
    shortLabel: 'Share',
  },
];

interface BuffModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
  initialUrl?: string;
  initialServicePath?: string;
  initialMapId?: number | null;
  postId?: string | null;
  postTitle?: string;
  onOrdered?: () => void;
}

export function randomBuffQty(min = 1, max = 1000000): number {
  const lo = Math.max(min, 3500);
  const hi = Math.min(max, 4200);
  if (lo <= hi) {
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  }
  const fallbackHi = Math.min(max, Math.max(min, 4200));
  return min + Math.floor(Math.random() * Math.max(1, fallbackHi - min + 1));
}

export function formatVnd(value: number): string {
  const rounded = Math.round((Number(value) || 0) * 100) / 100;
  if (rounded >= 1000) {
    return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(rounded)}đ`;
  }
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(rounded)}đ`;
}

export function shortServerName(name: string): string {
  return String(name || '').replace(/\s*\[[^\]]*\]/g, '').trim() || name;
}

export function serverDisplayLabel(name: string): string {
  const raw = String(name || '');
  const base = shortServerName(raw);
  const firstTag = raw.match(/\[([^\]]+)\]/)?.[1]?.trim();
  if (!firstTag) return base;
  return `${base} · ${firstTag}`;
}

export function serviceBadgeLabel(order: Pick<BuffOrderItem, 'service_title' | 'service_path' | 'service_name'>): string {
  const title = String(order.service_title || '').trim();
  if (title) return title.replace(/^Tiktok\s+/i, '').trim() || title;
  const p = String(order.service_path || '').toLowerCase();
  if (p.includes('views-xu-huong')) return 'Views Xu Hướng';
  if (p.includes('like-tim')) return 'Like, Tim';
  if (p.includes('tiktok-views-co-the-bat-kiem-tien')) return 'Views Bật KT';
  if (p.includes('tiktok-views')) return 'Views';
  if (p.includes('follower')) return 'Follower';
  if (p.includes('yeu-thich-save')) return 'Save';
  if (p.includes('share')) return 'Share';
  const n = String(order.service_name || '').toLowerCase();
  if (n.includes('xu hướng')) return 'Views Xu Hướng';
  if (n.includes('view')) return 'Views';
  if (n.includes('like') || n.includes('tim')) return 'Like, Tim';
  return '';
}

function toLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const BuffModal: React.FC<BuffModalProps> = ({
  open,
  onClose,
  onToast,
  initialUrl,
  initialServicePath,
  initialMapId,
  postId,
  postTitle,
  onOrdered,
}) => {
  const [services, setServices] = useState<BuffServicesResult | null>(null);
  const [servicePath, setServicePath] = useState<string>(initialServicePath || '');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [mapId, setMapId] = useState<number | ''>('');
  const [quantity, setQuantity] = useState(500);
  const [links, setLinks] = useState('');
  const [orderMode, setOrderMode] = useState<'now' | 'schedule'>('now');
  const [scheduledAt, setScheduledAt] = useState(() => toLocalDatetimeInput(new Date(Date.now() + 60 * 60000)));
  const [verifyPublic, setVerifyPublic] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<BuffOrderResultItem[] | null>(null);
  const [opening, setOpening] = useState(false);
  const [recent, setRecent] = useState<BuffOrderItem[]>([]);
  const [postSchedules, setPostSchedules] = useState<BuffScheduleItem[]>([]);

  const availableServices = useMemo(() => {
    const list = services?.availableServices;
    return list && list.length > 0 ? list : FALLBACK_BUFF_SERVICES;
  }, [services]);

  const selected: BuffServiceMap | undefined = useMemo(
    () => services?.maps.find((m) => m.id === mapId),
    [services, mapId]
  );

  const parsedLinks = useMemo(
    () =>
      links
        .split(/[\s,;]+/)
        .map((l) => l.trim())
        .filter(Boolean),
    [links]
  );

  const quickQuantities = useMemo(() => {
    const min = selected?.min || 50;
    const max = selected?.max || 100000;
    const candidates =
      min >= 500
        ? [min, Math.max(1000, min * 2), 2000, 5000, 10000]
        : [min, 100, 500, 1000, 2000];
    return candidates
      .filter((v, i, arr) => arr.indexOf(v) === i && v >= min && v <= max)
      .slice(0, 4);
  }, [selected?.min, selected?.max]);

  const loadServices = useCallback(
    async (refresh = false, targetPath?: string, preferredMapId?: number | null) => {
      setLoading(true);
      setLoadError('');
      try {
        const data = await api.getBuffServices(refresh, targetPath || undefined);
        setServices(data);
        setServicePath(data.servicePath);
        const preferred = preferredMapId
          ? data.maps.find((m) => m.id === preferredMapId && m.active) || data.maps.find((m) => m.id === preferredMapId)
          : undefined;
        const firstActive = preferred || data.maps.find((m) => m.active) || data.maps[0];
        if (firstActive) {
          setMapId((prev) => {
            if (preferred) return preferred.id;
            const exists = data.maps.some((m) => m.id === prev);
            return exists ? prev : firstActive.id;
          });
          setQuantity((prev) => {
            if (!prev || prev < firstActive.min || prev > firstActive.max) return firstActive.min;
            return prev;
          });
        } else {
          setMapId('');
        }
      } catch (err: any) {
        setLoadError(err?.message || 'Không tải được bảng giá buff.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const singleTargetUrl = parsedLinks.length === 1 ? parsedLinks[0] : initialUrl || '';
  const hasScopedTarget = Boolean(postId || singleTargetUrl);

  const loadRecent = useCallback(
    async (overrideUrl?: string) => {
      const urlKey = overrideUrl ?? singleTargetUrl;
      if (!postId && !urlKey) {
        setRecent([]);
        setPostSchedules([]);
        return;
      }
      try {
        const filterOpts = {
          postId: postId || undefined,
          targetUrl: urlKey || undefined,
        };
        const [list, scheds] = await Promise.all([
          api.listBuffOrders(20, filterOpts),
          api.listBuffSchedules(10, '', filterOpts).catch(() => ({ schedules: [] as BuffScheduleItem[] })),
        ]);
        setRecent(list.orders || []);
        setPostSchedules((scheds.schedules || []).filter((s) => s.status === 'scheduled' || s.status === 'running'));
      } catch {
        /* im lặng */
      }
    },
    [postId, singleTargetUrl]
  );

  useEffect(() => {
    if (!open) return;
    setResults(null);
    setLinks(initialUrl || '');
    setServicePath(initialServicePath || '');
    setOrderMode('now');
    setScheduledAt(toLocalDatetimeInput(new Date(Date.now() + 60 * 60000)));
    loadServices(false, initialServicePath || undefined, initialMapId ?? null);
    loadRecent(initialUrl || '');
  }, [open, initialUrl, initialServicePath, initialMapId, loadServices]);

  useEffect(() => {
    if (!open) return;
    loadRecent();
  }, [open, loadRecent]);

  useEffect(() => {
    if (selected) {
      setQuantity((prev) => {
        if (!prev || prev < selected.min || prev > selected.max) return selected.min;
        return prev;
      });
    }
  }, [selected?.id, selected?.min, selected?.max]);

  const handleSwitchService = async (nextPath: string) => {
    if (nextPath === servicePath && services) return;
    setServicePath(nextPath);
    setResults(null);
    await loadServices(false, nextPath, null);
  };

  const totalPreview = selected ? Math.ceil(selected.unitPrice * (Number(quantity) || 0) * 100) / 100 : 0;

  const handleOpenLogin = async () => {
    setOpening(true);
    try {
      await api.openBuffLogin();
      onToast('info', 'Đã mở trình duyệt buff — đăng nhập xong thì quay lại đây bấm "Tải lại".');
    } catch (err: any) {
      onToast('error', err?.message || 'Không mở được trình duyệt buff.');
    } finally {
      setOpening(false);
    }
  };

  const submit = async () => {
    if (!selected) return onToast('error', 'Chưa chọn server buff.');
    if (parsedLinks.length === 0) return onToast('error', 'Chưa có link video TikTok.');
    const qty = Number(quantity);
    if (!qty || qty < selected.min || qty > selected.max) {
      return onToast('error', `Số lượng phải trong khoảng ${selected.min} – ${selected.max}.`);
    }

    if (orderMode === 'schedule') {
      const dt = new Date(scheduledAt);
      if (Number.isNaN(dt.getTime())) {
        return onToast('error', 'Vui lòng chọn ngày giờ hẹn buff hợp lệ.');
      }
      setSubmitting(true);
      setResults(null);
      try {
        const res = await api.createBuffSchedule({
          urls: parsedLinks,
          mapId: selected.id,
          quantity: qty,
          scheduledAt: dt.toISOString(),
          servicePath: services?.servicePath || servicePath || undefined,
          serviceTitle: services?.serviceName || '',
          serviceName: selected.name,
          unitPrice: selected.unitPrice,
          verifyPublic,
          postId: postId || null,
        });
        onToast(
          'success',
          `Đã hẹn lịch buff ${res.count} đơn lúc ${dt.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}!`
        );
        onOrdered?.();
        onClose();
      } catch (err: any) {
        onToast('error', err?.message || 'Hẹn lịch buff thất bại.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    setResults(null);
    try {
      const res = await api.placeBuffOrder({
        urls: parsedLinks,
        mapId: selected.id,
        quantity: qty,
        postId: postId || null,
        servicePath: services?.servicePath || servicePath || undefined,
      });
      setResults(res.results || []);
      if (res.failedCount === 0) {
        onToast('success', `Đã đặt ${res.successCount} đơn buff thành công!`);
      } else if (res.successCount === 0) {
        onToast('error', res.results?.[0]?.message || 'Không đặt được đơn buff.');
      } else {
        onToast('info', `Đặt được ${res.successCount}/${res.results.length} đơn — xem chi tiết bên dưới.`);
      }
      loadRecent();
      onOrdered?.();
    } catch (err: any) {
      onToast('error', err?.message || 'Đặt đơn buff thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const loggedIn = services?.loggedIn ?? false;
  const activePath = services?.servicePath || servicePath;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#111115] border border-white/10 rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.07] sticky top-0 bg-[#111115] z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl tiktok-gradient flex items-center justify-center">
              <Zap className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-[15px] font-bold text-white leading-tight">Buff tương tác TikTok</h3>
              <p className="text-[11.5px] text-zinc-400">
                {services?.serviceName || 'Tiktok Views Xu Hướng'} ·{' '}
                {services?.baseUrl ? new URL(services.baseUrl).host : 'tanglike68.pro'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {postTitle && (
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] px-3.5 py-2.5">
              <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 font-semibold">Bài đăng đang chọn buff</p>
              <p className="text-xs font-bold text-white truncate mt-0.5">{postTitle}</p>
            </div>
          )}

          {/* Thanh chuyển nhanh dịch vụ TikTok */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11.5px] font-semibold text-zinc-400">Chọn chức năng buff</span>
              {loading && services && (
                <span className="text-[11px] text-[#25f4ee] flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" /> Đang tải bảng giá...
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {availableServices.slice(0, 7).map((sv) => {
                const isActive = activePath === sv.path;
                const isTrending = sv.slug === 'tiktok-views-xu-huong';
                return (
                  <button
                    key={sv.path}
                    type="button"
                    disabled={loading}
                    onClick={() => handleSwitchService(sv.path)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11.5px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                      isActive
                        ? isTrending
                          ? 'bg-emerald-500 text-black shadow-md shadow-emerald-500/20'
                          : 'bg-[#fe2c55] text-white shadow-md shadow-[#fe2c55]/20'
                        : 'bg-white/[0.05] hover:bg-white/10 text-zinc-300 border border-white/[0.07]'
                    }`}
                  >
                    {isTrending && <Flame className="w-3.5 h-3.5" />}
                    {sv.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {loading && !services && (
            <div className="flex items-center gap-2 text-sm text-zinc-400 py-6 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" /> Đang đọc bảng giá buff...
            </div>
          )}

          {loadError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-[12.5px] text-rose-300 space-y-2">
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4" /> Không đọc được bảng giá
              </p>
              <p className="text-rose-200/80">{loadError}</p>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => loadServices(true, activePath || undefined)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Thử lại
                </button>
                <button
                  onClick={handleOpenLogin}
                  disabled={opening}
                  className="px-3 py-1.5 rounded-lg bg-[#fe2c55] hover:bg-[#e02549] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" /> Mở trình duyệt
                </button>
              </div>
            </div>
          )}

          {services && !loggedIn && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12.5px] text-amber-200">
                Chưa thấy phiên đăng nhập web buff. Mở trình duyệt đăng nhập 1 lần, sau đó bấm tải lại.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={handleOpenLogin}
                  disabled={opening}
                  className="px-3 py-1.5 rounded-lg bg-amber-400 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" /> Đăng nhập
                </button>
                <button
                  onClick={() => loadServices(true, activePath || undefined)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Tải lại
                </button>
              </div>
            </div>
          )}

          {services && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] px-3 py-2">
                  <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 font-semibold">Số dư web buff</p>
                  <p className="text-sm font-bold text-[#25f4ee] mt-0.5">
                    {services.balance === null ? '—' : formatVnd(services.balance)}
                  </p>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] px-3 py-2">
                  <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 font-semibold">Tài khoản</p>
                  <p className="text-sm font-bold text-white mt-0.5 truncate">
                    {services.user?.username || 'Chưa đăng nhập'}
                  </p>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] px-3 py-2">
                  <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 font-semibold">Server khả dụng</p>
                  <p className="text-sm font-bold text-white mt-0.5">
                    {services.maps.filter((m) => m.active).length}/{services.maps.length}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-zinc-300 mb-1.5">
                  Link video TikTok{' '}
                  {parsedLinks.length > 1 && <span className="text-[#25f4ee]">({parsedLinks.length} link)</span>}
                </label>
                <textarea
                  value={links}
                  onChange={(e) => setLinks(e.target.value)}
                  rows={3}
                  placeholder="https://www.tiktok.com/@user/video/123...  (mỗi dòng 1 link nếu buff nhiều video)"
                  className="w-full bg-[#0b0b0e] border border-white/10 rounded-xl px-3 py-2 text-[12.5px] font-mono text-zinc-100 outline-none focus:border-[#fe2c55]/60 resize-y"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-zinc-300 mb-1.5">Chọn server buff</label>
                <select
                  value={mapId}
                  onChange={(e) => setMapId(Number(e.target.value))}
                  className="w-full bg-[#0b0b0e] border border-white/10 rounded-xl px-3 py-2.5 text-[12.5px] text-zinc-100 outline-none focus:border-[#fe2c55]/60 cursor-pointer"
                >
                  {services.maps.map((m) => (
                    <option key={m.id} value={m.id} disabled={!m.active}>
                      {serverDisplayLabel(m.name)} — {formatVnd(m.unitPrice)}/cái · {m.min}–{m.max}
                      {!m.active ? ' (bảo trì)' : ''}
                    </option>
                  ))}
                </select>
                {selected && (
                  <p className="text-[11.5px] text-zinc-400 mt-1.5 leading-relaxed bg-white/[0.03] border border-white/[0.06] rounded-xl px-3 py-2">
                    {selected.name}
                    {selected.note ? ` · ${selected.note}` : ''}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-zinc-300 mb-1.5">
                    Số lượng {selected ? `(mỗi link)` : ''}
                  </label>
                  <input
                    type="number"
                    value={quantity}
                    min={selected?.min || 1}
                    max={selected?.max || 1000000}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                    className="w-full bg-[#0b0b0e] border border-white/10 rounded-xl px-3 py-2.5 text-[13px] font-mono text-zinc-100 outline-none focus:border-[#fe2c55]/60"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {quickQuantities.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setQuantity(v)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          Number(quantity) === v
                            ? 'bg-[#25f4ee]/20 text-[#25f4ee] border border-[#25f4ee]/30'
                            : 'bg-white/[0.06] hover:bg-white/10 text-zinc-300'
                        }`}
                      >
                        {v.toLocaleString('vi-VN')}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setQuantity(randomBuffQty(selected?.min || 1, selected?.max || 1000000))}
                      title="Chọn ngẫu nhiên số lượng tự nhiên từ 3.500 đến 4.200"
                      className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/35 text-purple-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Dices className="w-3.5 h-3.5" /> Random (3.5k–4.2k)
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-zinc-300 mb-1.5">Tạm tính</label>
                  <div className="rounded-xl bg-[#fe2c55]/10 border border-[#fe2c55]/30 px-3 py-2.5">
                    <p className="text-lg font-extrabold text-white leading-none">
                      {formatVnd(totalPreview * Math.max(1, parsedLinks.length))}
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-1">
                      {formatVnd(selected?.unitPrice || 0)} × {quantity || 0}
                      {parsedLinks.length > 1 ? ` × ${parsedLinks.length} link` : ''}
                    </p>
                  </div>
                </div>
              </div>

              {/* Chọn Đặt ngay hoặc Hẹn giờ buff */}
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderMode('now')}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      orderMode === 'now'
                        ? 'bg-[#fe2c55] text-white'
                        : 'bg-white/[0.04] hover:bg-white/10 text-zinc-400'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" /> Đặt ngay
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderMode('schedule')}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      orderMode === 'schedule'
                        ? 'bg-[#25f4ee] text-black'
                        : 'bg-white/[0.04] hover:bg-white/10 text-zinc-400'
                    }`}
                  >
                    <CalendarClock className="w-3.5 h-3.5" /> Hẹn giờ buff
                  </button>
                </div>

                {orderMode === 'schedule' && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { label: '+30 phút', min: 30 },
                        { label: '+1 tiếng', min: 60 },
                        { label: '+2 tiếng', min: 120 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setScheduledAt(toLocalDatetimeInput(new Date(Date.now() + p.min * 60000)))}
                          className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-[11px] font-semibold text-zinc-200 cursor-pointer"
                        >
                          {p.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          const d = new Date();
                          d.setHours(20, 0, 0, 0);
                          if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
                          setScheduledAt(toLocalDatetimeInput(d));
                        }}
                        className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-[11px] font-semibold text-zinc-200 cursor-pointer"
                      >
                        20:00
                      </button>
                    </div>
                    <input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full bg-[#0b0b0e] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white"
                    />
                    <label className="flex items-center gap-2 text-[11.5px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={verifyPublic}
                        onChange={(e) => setVerifyPublic(e.target.checked)}
                        className="accent-[#25f4ee]"
                      />
                      Kiểm tra video đã công khai (hết chờ duyệt) trước khi buff — nếu đang duyệt tự đợi thêm 5p
                    </label>
                    <p className="text-[10.5px] text-zinc-500">
                      Nếu máy tính tắt qua giờ hẹn, ngay khi mở lại app sẽ tự chạy bù đơn buff này.
                    </p>
                  </div>
                )}
              </div>

              <button
                onClick={submit}
                disabled={submitting || !loggedIn || loading}
                className={`w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  submitting || !loggedIn || loading
                    ? 'bg-white/10 text-zinc-500 cursor-not-allowed'
                    : orderMode === 'schedule'
                      ? 'bg-[#25f4ee] hover:brightness-110 text-black shadow-lg shadow-[#25f4ee]/20'
                      : 'tiktok-gradient text-white shadow-lg shadow-[#fe2c55]/25 hover:brightness-110'
                }`}
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : orderMode === 'schedule' ? (
                  <Clock className="w-4 h-4" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
                {submitting
                  ? orderMode === 'schedule'
                    ? 'Đang lưu lịch buff...'
                    : 'Đang đặt đơn...'
                  : orderMode === 'schedule'
                    ? `Hẹn lịch ${parsedLinks.length || 1} đơn ${services.serviceName || 'buff'} · ${formatVnd(totalPreview * Math.max(1, parsedLinks.length))}`
                    : `Đặt ${parsedLinks.length || 1} đơn ${services.serviceName || 'buff'} · ${formatVnd(totalPreview * Math.max(1, parsedLinks.length))}`}
              </button>

              {results && results.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[12px] font-semibold text-zinc-300">Kết quả</p>
                  {results.map((r, i) => (
                    <div
                      key={`${r.url}-${i}`}
                      className={`flex items-start gap-2 rounded-xl px-3 py-2 text-[12px] border ${
                        r.ok
                          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                          : 'bg-rose-500/10 border-rose-500/25 text-rose-200'
                      }`}
                    >
                      {r.ok ? (
                        <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="font-mono truncate text-[11.5px] opacity-80">{r.url}</p>
                        <p className="font-semibold">{r.message}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {hasScopedTarget && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[12px] font-semibold text-zinc-200">
                      Thông tin đã buff cho riêng bài này
                    </p>
                    {recent.length > 0 && (
                      <span className="text-[11px] font-bold text-[#25f4ee]">
                        {recent.filter((o) => o.status === 'success').length} đơn thành công · Tổng{' '}
                        {recent
                          .filter((o) => o.status === 'success')
                          .reduce((sum, o) => sum + (Number(o.quantity) || 0), 0)
                          .toLocaleString('vi-VN')}{' '}
                        lượt ·{' '}
                        {formatVnd(
                          recent
                            .filter((o) => o.status === 'success')
                            .reduce((sum, o) => sum + (Number(o.total_price) || 0), 0)
                        )}
                      </span>
                    )}
                  </div>

                  {postSchedules.length > 0 && (
                    <div className="rounded-xl border border-[#25f4ee]/25 bg-[#25f4ee]/[0.06] divide-y divide-white/[0.06] overflow-hidden">
                      {postSchedules.map((s) => (
                        <div key={s.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11.5px] text-cyan-100 font-semibold truncate">
                              ⏳ Đang hẹn buff {s.quantity.toLocaleString('vi-VN')} {s.service_title || 'lượt'} ·{' '}
                              {formatVnd(s.total_price)}
                            </p>
                            <p className="text-[10.5px] text-cyan-200/75">
                              Hẹn lúc: {formatDateTime(s.scheduled_at)}
                            </p>
                          </div>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#25f4ee]/20 text-[#25f4ee] shrink-0">
                            {s.status === 'running' ? 'Đang chạy' : 'Chờ giờ'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {recent.length === 0 && postSchedules.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-3 text-center text-[11.5px] text-zinc-400">
                      Bài này chưa từng đặt đơn buff nào.
                    </div>
                  ) : (
                    recent.length > 0 && (
                      <div className="rounded-xl border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden max-h-48 overflow-y-auto">
                        {recent.map((o) => {
                          const badge = serviceBadgeLabel(o);
                          return (
                            <div key={o.id} className="px-3 py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[11.5px] text-zinc-200 truncate flex items-center gap-1.5">
                                  {badge && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#25f4ee]/15 text-[#25f4ee] text-[10px] font-bold shrink-0">
                                      {badge}
                                    </span>
                                  )}
                                  <span className="truncate font-semibold">
                                    {o.quantity.toLocaleString('vi-VN')} lượt · {formatVnd(o.total_price)}
                                  </span>
                                  <span className="text-zinc-500 text-[10.5px] truncate">
                                    ({shortServerName(o.service_name)})
                                  </span>
                                </p>
                                <p className="text-[10.5px] text-zinc-500">
                                  {formatDateTime(o.created_at)}
                                  {o.remote_order_id ? ` · Mã đơn #${o.remote_order_id}` : ''}
                                  {o.message ? ` · ${o.message}` : ''}
                                </p>
                              </div>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                  o.status === 'success'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : o.status === 'failed'
                                      ? 'bg-rose-500/15 text-rose-300'
                                      : 'bg-amber-500/15 text-amber-300'
                                }`}
                              >
                                {o.status}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}
                  <p className="text-[10.5px] text-zinc-500">
                    Toàn bộ lịch sử buff của tất cả các bài xem tại tab <b>Buff tương tác</b>.
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-1 text-[11px] text-zinc-500">
                <span>Đơn đặt qua phiên đăng nhập của bạn · không lưu mật khẩu</span>
                <a
                  href={`${services.baseUrl}${activePath || '/orders'}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 hover:text-zinc-300"
                >
                  Mở web buff <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default BuffModal;
