import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Download,
  ExternalLink,
  Flame,
  Loader2,
  LogIn,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Settings2,
  Star,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import BuffModal, {
  FALLBACK_BUFF_SERVICES,
  formatVnd,
  serverDisplayLabel,
  serviceBadgeLabel,
  shortServerName,
} from '../components/BuffModal';
import { api, formatDateTime } from '../lib/api';
import type { BuffOrderItem, BuffScheduleItem, BuffServicesResult, BuffStatus } from '../types';

interface BuffPageProps {
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const BuffPage: React.FC<BuffPageProps> = ({ onToast }) => {
  const [status, setStatus] = useState<BuffStatus | null>(null);
  const [services, setServices] = useState<BuffServicesResult | null>(null);
  const [activeServicePath, setActiveServicePath] = useState<string>('');
  const activePathRef = useRef<string>('');
  const [switchingService, setSwitchingService] = useState(false);

  const [orders, setOrders] = useState<BuffOrderItem[]>([]);
  const [schedules, setSchedules] = useState<BuffScheduleItem[]>([]);
  const [stats, setStats] = useState<{ total: number; success: number; failed: number; spent: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMapId, setModalMapId] = useState<number | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [baseUrl, setBaseUrl] = useState('');
  const [servicePath, setServicePath] = useState('');
  const [headless, setHeadless] = useState(false);
  const [closeAfterOrder, setCloseAfterOrder] = useState(false);
  const [filter, setFilter] = useState<'all' | 'success' | 'failed'>('all');
  const filterRef = useRef<'all' | 'success' | 'failed'>('all');
  const [total, setTotal] = useState(0);

  const availableServices = useMemo(() => {
    const list = services?.availableServices || status?.availableServices;
    return list && list.length > 0 ? list : FALLBACK_BUFF_SERVICES;
  }, [services, status]);

  const loadOrders = useCallback(async (f: 'all' | 'success' | 'failed' = filterRef.current) => {
    const [list, schedRes] = await Promise.all([
      api.listBuffOrders(60, { status: f === 'all' ? '' : f }),
      api.listBuffSchedules(60).catch(() => ({ schedules: [] as BuffScheduleItem[] })),
    ]);
    setOrders(list.orders || []);
    setSchedules(schedRes.schedules || []);
    setStats(list.stats);
    setTotal(typeof list.total === 'number' ? list.total : (list.orders || []).length);
    return list;
  }, []);

  const applyFilter = async (f: 'all' | 'success' | 'failed') => {
    filterRef.current = f;
    setFilter(f);
    try {
      await loadOrders(f);
    } catch (err: any) {
      onToast('error', err?.message || 'Không tải được lịch sử buff.');
    }
  };

  const refresh = useCallback(
    async (opts: { reloadServices?: boolean; targetPath?: string } = {}) => {
      setLoading(true);
      try {
        const chosenPath = opts.targetPath ?? activePathRef.current;
        const st = await api.getBuffStatus(chosenPath || undefined);
        await loadOrders();
        setStatus(st);
        setBaseUrl(st.baseUrl);
        setServicePath(st.servicePath);
        setHeadless(st.headless);
        setCloseAfterOrder(Boolean(st.autoCloseAfterOrder));

        const effectivePath = chosenPath || st.servicePath;
        activePathRef.current = effectivePath;
        setActiveServicePath(effectivePath);

        if ((st.browserOpen || st.loggedIn) && opts.reloadServices !== false) {
          try {
            const sv = await api.getBuffServices(false, effectivePath);
            setServices(sv);
          } catch {
            setServices(null);
          }
        } else if (!st.browserOpen && !st.loggedIn) {
          setServices(null);
        }
      } catch (err: any) {
        onToast('error', err?.message || 'Không tải được trạng thái buff.');
      } finally {
        setLoading(false);
      }
    },
    [onToast, loadOrders]
  );

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lịch sử buff tự cập nhật: đơn đặt từ tab khác (Lịch & hàng đợi) cũng hiện ngay.
  useEffect(() => {
    let alive = true;
    const syncOrders = () => {
      loadOrders().catch(() => {});
    };
    const syncStatus = async () => {
      try {
        const st = await api.getBuffStatus(activePathRef.current || undefined);
        if (!alive) return;
        setStatus(st);
        setCloseAfterOrder(Boolean(st.autoCloseAfterOrder));
      } catch {
        /* im lặng */
      }
    };

    const es = new EventSource('/api/events');
    es.addEventListener('buff:order', syncOrders);
    es.addEventListener('buff:schedule', syncOrders);
    es.addEventListener('buff:status', () => {
      syncOrders();
      syncStatus();
    });

    const timer = setInterval(() => {
      syncOrders();
      syncStatus();
    }, 15000);

    return () => {
      alive = false;
      es.close();
      clearInterval(timer);
    };
  }, [loadOrders]);

  const handleSelectService = async (nextPath: string) => {
    activePathRef.current = nextPath;
    setActiveServicePath(nextPath);
    if (!status?.browserOpen && !status?.loggedIn && !status?.headless) {
      return;
    }
    setSwitchingService(true);
    try {
      const sv = await api.getBuffServices(false, nextPath);
      setServices(sv);
    } catch (err: any) {
      onToast('error', err?.message || 'Không tải được bảng giá dịch vụ này.');
    } finally {
      setSwitchingService(false);
    }
  };

  const setAsDefaultService = async (targetPath: string, label: string) => {
    setBusy('default');
    try {
      await api.updateBuffConfig({ servicePath: targetPath });
      setServicePath(targetPath);
      onToast('success', `Đã đặt "${label}" làm dịch vụ mặc định!`);
      await refresh({ targetPath });
    } catch (err: any) {
      onToast('error', err?.message || 'Không lưu được dịch vụ mặc định.');
    } finally {
      setBusy('');
    }
  };

  const openLogin = async () => {
    setBusy('login');
    try {
      await api.openBuffLogin();
      onToast('info', 'Đã mở trình duyệt — đăng nhập tanglike68.pro xong thì bấm "Tải lại bảng giá".');
      setTimeout(() => refresh(), 2500);
    } catch (err: any) {
      onToast('error', err?.message || 'Không mở được trình duyệt.');
    } finally {
      setBusy('');
    }
  };

  const reloadServices = async () => {
    setBusy('reload');
    try {
      const sv = await api.getBuffServices(true, activePathRef.current || undefined);
      setServices(sv);
      onToast('success', `Đã cập nhật ${sv.maps.length} server cho ${sv.serviceName || 'dịch vụ hiện tại'}.`);
    } catch (err: any) {
      onToast('error', err?.message || 'Không đọc được bảng giá.');
    } finally {
      setBusy('');
    }
  };

  const closeBrowser = async () => {
    setBusy('close');
    try {
      await api.closeBuffBrowser();
      onToast('info', 'Đã đóng trình duyệt buff.');
      await refresh({ reloadServices: false });
    } catch (err: any) {
      onToast('error', err?.message || 'Không đóng được trình duyệt.');
    } finally {
      setBusy('');
    }
  };

  const saveConfig = async () => {
    setBusy('config');
    try {
      await api.updateBuffConfig({ baseUrl, servicePath, headless, closeAfterOrder });
      activePathRef.current = servicePath;
      setActiveServicePath(servicePath);
      onToast('success', 'Đã lưu cấu hình buff.');
      setShowConfig(false);
      await refresh({ targetPath: servicePath });
    } catch (err: any) {
      onToast('error', err?.message || 'Không lưu được cấu hình.');
    } finally {
      setBusy('');
    }
  };

  const retryOrder = async (id: string) => {
    setBusy(id);
    try {
      const res = await api.retryBuffOrder(id);
      onToast(res.ok ? 'success' : 'error', res.ok ? 'Đã đặt lại đơn buff.' : 'Đặt lại thất bại.');
      await refresh({ reloadServices: false });
    } catch (err: any) {
      onToast('error', err?.message || 'Đặt lại thất bại.');
    } finally {
      setBusy('');
    }
  };

  const removeOrder = async (id: string) => {
    try {
      await api.deleteBuffOrder(id);
      setOrders((prev) => prev.filter((o) => o.id !== id));
      setTotal((prev) => Math.max(0, prev - 1));
    } catch (err: any) {
      onToast('error', err?.message || 'Không xoá được.');
    }
  };

  const runScheduleNow = async (id: string) => {
    setBusy(`run_${id}`);
    try {
      const res = await api.runBuffScheduleNow(id, false);
      onToast(
        res.ok ? 'success' : 'info',
        res.ok ? 'Đã chạy đơn buff hẹn giờ thành công!' : res.schedule?.last_error || 'Đã kích hoạt chạy lịch buff.'
      );
      await refresh({ reloadServices: false });
    } catch (err: any) {
      onToast('error', err?.message || 'Chạy lịch buff thất bại.');
    } finally {
      setBusy('');
    }
  };

  const cancelSchedule = async (id: string) => {
    setBusy(`cancel_${id}`);
    try {
      await api.cancelBuffSchedule(id);
      onToast('info', 'Đã hủy lịch buff.');
      await loadOrders();
    } catch (err: any) {
      onToast('error', err?.message || 'Không hủy được lịch.');
    } finally {
      setBusy('');
    }
  };

  const removeSchedule = async (id: string) => {
    try {
      await api.deleteBuffSchedule(id);
      setSchedules((prev) => prev.filter((s) => s.id !== id));
    } catch (err: any) {
      onToast('error', err?.message || 'Không xoá được lịch.');
    }
  };

  const formatCountdown = (iso: string) => {
    const diffMs = new Date(iso).getTime() - Date.now();
    if (Number.isNaN(diffMs)) return '';
    if (diffMs <= 0) return 'Đã tới giờ — chuẩn bị chạy';
    const totalMin = Math.ceil(diffMs / 60000);
    if (totalMin < 60) return `Còn ~${totalMin} phút`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `Còn ${h}g ${m}p` : `Còn ${h} tiếng`;
  };

  const openOrderModal = (mapId: number | null = null) => {
    setModalMapId(mapId);
    setModalOpen(true);
  };

  const statusColor = !status?.browserOpen
    ? 'text-zinc-400'
    : status?.loggedIn
      ? 'text-emerald-400'
      : 'text-amber-400';

  const activeServiceObj = availableServices.find((s) => s.path === activeServicePath);
  const isDefaultService = Boolean(activeServicePath && servicePath && activeServicePath === servicePath);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
            <Zap className="w-5 h-5 text-[#25f4ee]" /> Buff tương tác
          </h2>
          <p className="text-[12.5px] text-zinc-400 mt-1">
            Hỗ trợ đặt nhanh Views Xu Hướng, Like/Tim, Views, Follower... dùng trực tiếp phiên đăng nhập web buff của bạn.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => refresh()}
            className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-zinc-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </button>
          <button
            onClick={() => setShowConfig((v) => !v)}
            className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-zinc-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" /> Cấu hình
          </button>
          <button
            onClick={() => openOrderModal(null)}
            className="px-4 py-2 rounded-xl tiktok-gradient text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-[#fe2c55]/25 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" /> Tạo đơn buff
          </button>
        </div>
      </div>

      {showConfig && (
        <div className="rounded-2xl bg-[#0d0d11] border border-white/10 p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11.5px] font-semibold text-zinc-400 mb-1">Tên miền web buff</label>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="w-full bg-[#08080a] border border-white/10 rounded-xl px-3 py-2 text-[12.5px] font-mono text-zinc-100 outline-none focus:border-[#fe2c55]/60"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-semibold text-zinc-400 mb-1">
                Đường dẫn dịch vụ mặc định
              </label>
              <input
                value={servicePath}
                onChange={(e) => setServicePath(e.target.value)}
                className="w-full bg-[#08080a] border border-white/10 rounded-xl px-3 py-2 text-[12.5px] font-mono text-zinc-100 outline-none focus:border-[#fe2c55]/60"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {availableServices.slice(0, 4).map((sv) => (
                  <button
                    key={sv.path}
                    type="button"
                    onClick={() => setServicePath(sv.path)}
                    className="px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/10 text-[10.5px] text-zinc-300 cursor-pointer"
                  >
                    {sv.shortLabel}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-zinc-300">
            <input type="checkbox" checked={headless} onChange={(e) => setHeadless(e.target.checked)} />
            Chạy ngầm không hiện cửa sổ Chrome (mặc định BẬT — chỉ hiện Chrome khi bạn bấm "Đăng nhập")
          </label>
          <label className="flex items-center gap-2 text-[12px] text-zinc-300">
            <input
              type="checkbox"
              checked={closeAfterOrder}
              onChange={(e) => setCloseAfterOrder(e.target.checked)}
            />
            Tự đóng Chrome sau khi đặt đơn (mặc định TẮT — tắt để giữ phiên, đặt đơn tiếp không phải đăng nhập lại)
          </label>
          <div className="flex gap-2">
            <button
              onClick={saveConfig}
              disabled={busy === 'config'}
              className="px-3.5 py-2 rounded-xl bg-[#fe2c55] hover:bg-[#e02549] text-white text-xs font-bold cursor-pointer"
            >
              Lưu cấu hình
            </button>
            <button
              onClick={() => setShowConfig(false)}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-zinc-300 text-xs font-semibold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Trạng thái phiên */}
      <div className="rounded-2xl bg-[#0d0d11] border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-2.5 h-2.5 rounded-full ${
              status?.loggedIn ? 'bg-emerald-400 animate-pulse' : status?.browserOpen ? 'bg-amber-400' : 'bg-zinc-600'
            }`}
          />
          <div>
            <p className={`text-[13px] font-bold ${statusColor}`}>
              {status?.loggedIn
                ? status?.headless
                  ? 'Đã đăng nhập web buff (đang chạy ngầm)'
                  : 'Đã đăng nhập web buff'
                : status?.browserOpen
                  ? 'Chưa đăng nhập web buff'
                  : 'Chưa kết nối web buff'}
            </p>
            <p className="text-[11.5px] text-zinc-500 mt-0.5">
              {status?.user?.username ? `Tài khoản: ${status.user.username} · ` : ''}
              {status?.balance !== null && typeof status?.balance !== 'undefined'
                ? `Số dư: ${formatVnd(status.balance)}`
                : 'Số dư: —'}
              {services?.serviceName ? ` · Đang xem: ${services.serviceName}` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={openLogin}
            disabled={busy === 'login'}
            className="px-3 py-2 rounded-xl bg-[#fe2c55]/15 hover:bg-[#fe2c55]/25 text-[#ff6080] border border-[#fe2c55]/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            {busy === 'login' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
            {status?.loggedIn ? 'Đăng nhập lại' : 'Đăng nhập web buff'}
          </button>
          <button
            onClick={reloadServices}
            disabled={busy === 'reload'}
            className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 disabled:opacity-40 text-zinc-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {busy === 'reload' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Tải lại bảng giá
          </button>
          <button
            onClick={closeBrowser}
            disabled={busy === 'close' || !status?.browserOpen}
            className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 disabled:opacity-40 text-zinc-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" /> Đóng trình duyệt
          </button>
        </div>
      </div>

      {status?.error && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {status.error}
        </div>
      )}

      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Tổng đơn buff', value: stats.total ?? 0, color: 'text-white' },
            { label: 'Thành công', value: stats.success ?? 0, color: 'text-emerald-400' },
            { label: 'Thất bại', value: stats.failed ?? 0, color: 'text-rose-400' },
            { label: 'Đã chi', value: formatVnd(stats.spent || 0), color: 'text-[#25f4ee]' },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl bg-[#0d0d11] border border-white/[0.08] px-4 py-3">
              <p className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">{c.label}</p>
              <p className={`text-lg font-extrabold mt-1 ${c.color}`}>{c.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Thanh chọn nhanh chức năng buff (Views Xu Hướng, Like/Tim, Views, Follower...) */}
      <div className="rounded-2xl bg-[#0d0d11] border border-white/[0.08] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-bold text-white">Chức năng buff TikTok</h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Chuyển nhanh giữa Views Xu Hướng, Like/Tim và các dịch vụ khác mà không cần đổi lại cấu hình.
            </p>
          </div>
          {activeServicePath && !isDefaultService && (
            <button
              onClick={() =>
                setAsDefaultService(activeServicePath, activeServiceObj?.name || services?.serviceName || activeServicePath)
              }
              disabled={busy === 'default'}
              className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Star className="w-3 h-3" /> Đặt làm mặc định
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {availableServices.slice(0, 7).map((sv) => {
            const isActive = activeServicePath === sv.path;
            const isTrending = sv.slug === 'tiktok-views-xu-huong';
            const isSavedDefault = servicePath === sv.path;
            return (
              <button
                key={sv.path}
                type="button"
                disabled={switchingService}
                onClick={() => handleSelectService(sv.path)}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  isActive
                    ? isTrending
                      ? 'bg-emerald-500 text-black shadow-lg shadow-emerald-500/20'
                      : 'bg-[#fe2c55] text-white shadow-lg shadow-[#fe2c55]/20'
                    : 'bg-white/[0.05] hover:bg-white/10 text-zinc-300 border border-white/[0.08]'
                }`}
              >
                {isTrending && <Flame className="w-3.5 h-3.5" />}
                {sv.shortLabel}
                {isSavedDefault && (
                  <span
                    className={`text-[9.5px] px-1.5 py-0.5 rounded-md font-bold ${
                      isActive ? 'bg-black/20 text-current' : 'bg-white/10 text-zinc-400'
                    }`}
                  >
                    Mặc định
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bảng giá */}
      {services && (
        <div className="rounded-2xl bg-[#0d0d11] border border-white/[0.08] overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-[13px] font-bold text-white truncate">
                {services.serviceName || 'Server buff đang có'}
              </h3>
              {switchingService && <Loader2 className="w-3.5 h-3.5 text-[#25f4ee] animate-spin shrink-0" />}
            </div>
            <span className="text-[11.5px] text-zinc-500 shrink-0">{services.maps.length} server</span>
          </div>
          <div className="divide-y divide-white/[0.05] max-h-[340px] overflow-y-auto">
            {services.maps.map((m) => (
              <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold text-zinc-200 truncate">
                    {serverDisplayLabel(m.name)}
                    {m.group ? <span className="text-zinc-500 font-normal"> · {m.group}</span> : ''}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    {formatVnd(m.unitPrice)}/cái · SL {m.min.toLocaleString('vi-VN')}–{m.max.toLocaleString('vi-VN')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full ${
                      m.active
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    }`}
                  >
                    {m.active ? 'Active' : m.maintenance ? 'Bảo trì' : 'Off'}
                  </span>
                  <button
                    onClick={() => openOrderModal(m.id)}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 text-[11px] font-semibold text-zinc-300 cursor-pointer"
                  >
                    Đặt
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Lịch chờ buff tự động */}
      {schedules.length > 0 && (
        <div className="rounded-2xl bg-[#0d0d11] border border-[#25f4ee]/20 overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[13px] font-bold text-white flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4 text-[#25f4ee]" /> Lịch chờ buff tự động
              </h3>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Tới giờ tự kiểm tra video công khai rồi đặt đơn. Nếu máy tắt qua giờ hẹn, bật lại app sẽ tự chạy bù ngay.
              </p>
            </div>
            <span className="text-[11.5px] font-semibold text-[#25f4ee]">
              {schedules.filter((s) => s.status === 'scheduled' || s.status === 'running').length} đang chờ
            </span>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {schedules.map((s) => {
              const badge = serviceBadgeLabel({
                service_title: s.service_title,
                service_path: s.service_path,
                service_name: s.service_name,
              });
              const statusPill =
                s.status === 'scheduled'
                  ? { label: 'Chờ tới giờ', cls: 'bg-[#25f4ee]/15 text-[#25f4ee]' }
                  : s.status === 'running'
                    ? { label: 'Đang chạy...', cls: 'bg-amber-500/20 text-amber-300' }
                    : s.status === 'completed'
                      ? { label: 'Hoàn thành', cls: 'bg-emerald-500/15 text-emerald-300' }
                      : s.status === 'cancelled'
                        ? { label: 'Đã hủy', cls: 'bg-zinc-500/20 text-zinc-400' }
                        : { label: 'Thất bại', cls: 'bg-rose-500/15 text-rose-300' };

              return (
                <div key={s.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded ${statusPill.cls}`}>
                        {statusPill.label}
                      </span>
                      {badge && (
                        <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                          {badge}
                        </span>
                      )}
                      <span className="text-[12.5px] font-semibold text-zinc-200 truncate">
                        {shortServerName(s.service_name)}
                      </span>
                      <span className="text-[11.5px] text-zinc-400">
                        {s.quantity.toLocaleString('vi-VN')} · {formatVnd(s.total_price)}
                      </span>
                    </div>
                    {s.target_url ? (
                      <a
                        href={s.target_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11.5px] font-mono text-zinc-400 hover:text-[#25f4ee] truncate block mt-0.5"
                      >
                        {s.target_url}
                      </a>
                    ) : (
                      <p className="text-[11.5px] text-zinc-400 truncate mt-0.5">
                        Đang chờ video lên sóng để tự lấy link{s.caption_hint ? ` · "${s.caption_hint}"` : ''}
                      </p>
                    )}
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Hẹn lúc: <span className="text-zinc-300 font-mono">{formatDateTime(s.scheduled_at)}</span>
                      {s.status === 'scheduled' && (
                        <span className="text-[#25f4ee] font-semibold"> · {formatCountdown(s.scheduled_at)}</span>
                      )}
                      {s.last_error ? ` · ${s.last_error}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(s.status === 'scheduled' || s.status === 'failed') && (
                      <button
                        onClick={() => runScheduleNow(s.id)}
                        disabled={busy === `run_${s.id}`}
                        className="px-2.5 py-1.5 rounded-lg bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 text-[#25f4ee] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        title="Chạy buff ngay không chờ tới giờ"
                      >
                        {busy === `run_${s.id}` ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        Chạy ngay
                      </button>
                    )}
                    {s.status === 'scheduled' && (
                      <button
                        onClick={() => cancelSchedule(s.id)}
                        disabled={busy === `cancel_${s.id}`}
                        className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-amber-500/20 text-zinc-400 hover:text-amber-300 cursor-pointer"
                        title="Hủy lịch buff"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {s.status !== 'running' && (
                      <button
                        onClick={() => removeSchedule(s.id)}
                        className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 cursor-pointer"
                        title="Xoá"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Lịch sử đơn */}
      <div className="rounded-2xl bg-[#0d0d11] border border-white/[0.08] overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-bold text-white">Lịch sử buff</h3>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Lưu trong database của app — đóng app, tắt máy vẫn còn.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              ['all', 'Tất cả'],
              ['success', 'Thành công'],
              ['failed', 'Thất bại'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => applyFilter(key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  filter === key
                    ? 'bg-[#fe2c55] text-white'
                    : 'bg-white/[0.06] hover:bg-white/10 text-zinc-300'
                }`}
              >
                {label}
              </button>
            ))}
            <a
              href={`/api/buff/orders/export.csv${filter === 'all' ? '' : `?status=${filter}`}`}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 text-zinc-300 text-[11px] font-semibold flex items-center gap-1"
            >
              <Download className="w-3 h-3" /> CSV
            </a>
            <span className="text-[11.5px] text-zinc-500 ml-1">{total} đơn</span>
          </div>
        </div>
        {orders.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12.5px] text-zinc-500">
            {filter === 'all'
              ? 'Chưa có đơn buff nào. Bấm "Tạo đơn buff" để thử.'
              : `Không có đơn nào ở trạng thái "${filter === 'success' ? 'thành công' : 'thất bại'}".`}
          </p>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {orders.map((o) => {
              const badge = serviceBadgeLabel(o);
              return (
                <div key={o.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-[10.5px] font-bold px-1.5 py-0.5 rounded ${
                          o.status === 'success'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : o.status === 'failed'
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {o.status === 'success' ? <Check className="w-3 h-3" /> : null}
                        {o.status}
                      </span>
                      {badge && (
                        <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-[#25f4ee]/15 text-[#25f4ee]">
                          {badge}
                        </span>
                      )}
                      <span className="text-[12.5px] font-semibold text-zinc-200 truncate">
                        {shortServerName(o.service_name)}
                      </span>
                      <span className="text-[11.5px] text-zinc-500">
                        {o.quantity.toLocaleString('vi-VN')} · {formatVnd(o.total_price)}
                      </span>
                    </div>
                    <a
                      href={o.target_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11.5px] font-mono text-zinc-500 hover:text-[#25f4ee] truncate block mt-0.5"
                    >
                      {o.target_url}
                    </a>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      {formatDateTime(o.created_at)}
                      {o.remote_order_id ? ` · Mã đơn web: #${o.remote_order_id}` : ''}
                      {o.message ? ` · ${o.message}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <a
                      href={o.target_url}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-400 hover:text-white"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {o.status !== 'success' && (
                      <button
                        onClick={() => retryOrder(o.id)}
                        disabled={busy === o.id}
                        className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                        title="Đặt lại"
                      >
                        <RotateCcw className={`w-3.5 h-3.5 ${busy === o.id ? 'animate-spin' : ''}`} />
                      </button>
                    )}
                    <button
                      onClick={() => removeOrder(o.id)}
                      className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 cursor-pointer"
                      title="Xoá khỏi lịch sử"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <BuffModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onToast={onToast}
        initialServicePath={activeServicePath || undefined}
        initialMapId={modalMapId}
        onOrdered={() => refresh({ reloadServices: false })}
      />
    </div>
  );
};
