import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Music2,
  PlusSquare,
  Rocket,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { formatDateTime } from '../lib/api';
import type { DashboardStats, NavTab } from '../types';

interface DashboardPageProps {
  stats: DashboardStats | null;
  onNavigate: (tab: NavTab) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ stats, onNavigate }) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyLink = async (url: string, id: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const c = stats?.counts || {
    accountsTotal: 0,
    accountsReady: 0,
    proxiesTotal: 0,
    proxiesLive: 0,
    postsCompleted: 0,
    postsPending: 0,
    postsFailed: 0,
    musicTotal: 0,
  };

  const needsOnboarding = c.accountsTotal === 0;

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#16161d] via-[#111116] to-[#1a1017] p-6">
        <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-[#fe2c55]/15 blur-3xl pointer-events-none" />
        <div className="absolute right-24 -bottom-20 w-56 h-56 rounded-full bg-[#25f4ee]/10 blur-3xl pointer-events-none" />
        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[11px] font-semibold text-[#25f4ee] mb-3">
              <Rocket className="w-3.5 h-3.5" />
              Trung tâm điều hành TikTok đa kênh
            </div>
            <h2 className="text-2xl font-extrabold text-white tracking-tight">
              Chào mừng đến với TikTok Studio Pro
            </h2>
            <p className="text-sm text-zinc-400 mt-1 max-w-2xl">
              Gửi ảnh/video, tìm & ghép nhạc trực tiếp trên web, xoay proxy theo từng tài khoản và hẹn giờ đăng tự động
              hoặc lên lịch trực tiếp trên máy chủ TikTok.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => onNavigate('composer')}
              className="px-5 py-3 rounded-xl tiktok-gradient text-white text-sm font-bold shadow-lg shadow-[#fe2c55]/25 hover:opacity-95 flex items-center gap-2 cursor-pointer"
            >
              <PlusSquare className="w-4 h-4" />
              Soạn & Đăng bài mới
            </button>
          </div>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div
          onClick={() => onNavigate('accounts')}
          className="p-5 rounded-2xl bg-[#111116] border border-white/[0.07] hover:border-white/15 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Tài khoản TikTok</span>
            <div className="w-9 h-9 rounded-xl bg-[#fe2c55]/15 text-[#fe2c55] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-white">{c.accountsReady}</span>
            <span className="text-xs text-zinc-400">/ {c.accountsTotal} đã đăng nhập</span>
          </div>
        </div>

        <div
          onClick={() => onNavigate('proxies')}
          className="p-5 rounded-2xl bg-[#111116] border border-white/[0.07] hover:border-white/15 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Proxy đang hoạt động</span>
            <div className="w-9 h-9 rounded-xl bg-[#25f4ee]/15 text-[#25f4ee] flex items-center justify-center">
              <Globe className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-white">{c.proxiesLive}</span>
            <span className="text-xs text-zinc-400">/ {c.proxiesTotal} proxy live</span>
          </div>
        </div>

        <div
          onClick={() => onNavigate('queue')}
          className="p-5 rounded-2xl bg-[#111116] border border-white/[0.07] hover:border-white/15 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Chờ đăng / Đang chạy</span>
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <CalendarClock className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-white">{c.postsPending}</span>
            <span className="text-xs text-zinc-400">
              {stats?.scheduler.runningCount ? `${stats.scheduler.runningCount} đang chạy` : 'bài trong lịch'}
            </span>
          </div>
        </div>

        <div
          onClick={() => onNavigate('queue')}
          className="p-5 rounded-2xl bg-[#111116] border border-white/[0.07] hover:border-white/15 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-zinc-400">Đã đăng thành công</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-white">{c.postsCompleted}</span>
            {c.postsFailed > 0 ? (
              <span className="text-xs text-rose-400 font-medium">({c.postsFailed} lỗi)</span>
            ) : (
              <span className="text-xs text-zinc-400">tổng bài hoàn tất</span>
            )}
          </div>
        </div>
      </div>

      {/* Onboarding Quick Guide if fresh */}
      {needsOnboarding && (
        <div className="rounded-2xl bg-[#111116] border border-[#25f4ee]/25 p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-white mb-4">
            <ShieldCheck className="w-4 h-4 text-[#25f4ee]" />
            Bắt đầu nhanh trong 3 bước (quy trình an toàn cho dàn acc TikTok)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              onClick={() => onNavigate('proxies')}
              className="text-left p-4 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition-all cursor-pointer"
            >
              <span className="inline-flex w-6 h-6 rounded-lg bg-[#25f4ee]/15 text-[#25f4ee] text-xs font-bold items-center justify-center mb-2">
                1
              </span>
              <h4 className="text-sm font-bold text-white">Thêm & Kiểm tra Proxy</h4>
              <p className="text-xs text-zinc-400 mt-1">
                Nhập proxy tĩnh (1 acc = 1 IP cố định) hoặc proxy xoay API 4G, bấm Check Live trước khi gắn.
              </p>
            </button>
            <button
              onClick={() => onNavigate('accounts')}
              className="text-left p-4 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition-all cursor-pointer"
            >
              <span className="inline-flex w-6 h-6 rounded-lg bg-[#fe2c55]/15 text-[#fe2c55] text-xs font-bold items-center justify-center mb-2">
                2
              </span>
              <h4 className="text-sm font-bold text-white">Thêm tài khoản & Đăng nhập</h4>
              <p className="text-xs text-zinc-400 mt-1">
                Mỗi tài khoản tạo 1 profile Chrome riêng biệt. Bấm mở trình duyệt để đăng nhập TikTok 1 lần duy nhất.
              </p>
            </button>
            <button
              onClick={() => onNavigate('composer')}
              className="text-left p-4 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition-all cursor-pointer"
            >
              <span className="inline-flex w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-bold items-center justify-center mb-2">
                3
              </span>
              <h4 className="text-sm font-bold text-white">Gửi ảnh/video, chọn nhạc & Đăng</h4>
              <p className="text-xs text-zinc-400 mt-1">
                Tìm nhạc online ngay trên web, xem trước màn hình 9:16 và chọn đăng ngay hoặc hẹn giờ tự động.
              </p>
            </button>
          </div>
        </div>
      )}

      {/* Upcoming & Recent Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upcoming / Active Queue */}
        <div className="rounded-2xl bg-[#111116] border border-white/[0.07] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#25f4ee]" />
              Lịch đăng sắp tới & Đang chạy
            </h3>
            <button
              onClick={() => onNavigate('queue')}
              className="text-xs font-semibold text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              Xem tất cả <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!stats?.upcoming?.length ? (
            <div className="flex-1 py-10 text-center text-xs text-zinc-500">
              Chưa có bài đăng nào đang chờ trong hàng đợi.
            </div>
          ) : (
            <div className="space-y-3">
              {stats.upcoming.map((p) => (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: p.account_color || '#fe2c55' }}
                      />
                      <span className="text-xs font-bold text-white truncate">{p.account_name || 'Tài khoản'}</span>
                      <span className="text-[11px] text-zinc-500">
                        • {p.media_type === 'images' ? `${p.media_files.length} ảnh` : 'Video'}
                      </span>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>
                  <p className="text-xs text-zinc-300 line-clamp-1">{p.caption_final || p.caption_raw || '(Không có caption)'}</p>
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="truncate">{p.step || 'Đang chờ'}</span>
                    <span className="shrink-0 font-mono">
                      {p.scheduled_at ? formatDateTime(p.scheduled_at) : 'Đăng ngay'}
                    </span>
                  </div>
                  {p.status === 'processing' && (
                    <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full tiktok-gradient transition-all duration-500"
                        style={{ width: `${Math.max(6, p.progress)}%` }}
                      />
                    </div>
                  )}
                  {p.status === 'waiting_captcha' && (
                    <div className="flex items-center gap-2 text-[11px] text-amber-300 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Vào mục Lịch & Hàng đợi để xác minh CAPTCHA
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="rounded-2xl bg-[#111116] border border-white/[0.07] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Music2 className="w-4 h-4 text-[#fe2c55]" />
              Hoạt động gần đây
            </h3>
            <button
              onClick={() => onNavigate('library')}
              className="text-xs font-semibold text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              Kho nhạc ({c.musicTotal}) <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!stats?.recent?.length ? (
            <div className="flex-1 py-10 text-center text-xs text-zinc-500">
              Chưa có lịch sử hoạt động nào.
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats.recent.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-xl bg-white/[0.025] border border-white/[0.05] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-white truncate">{p.account_name}</span>
                      <StatusBadge status={p.status} />
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate mt-1">{p.step || p.caption_final}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {p.status === 'completed' && p.tiktok_url && (
                      <>
                        <button
                          type="button"
                          onClick={() => copyLink(p.tiktok_url!, p.id)}
                          title="Copy link bài đăng"
                          className="px-2 py-1 rounded-lg bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 text-[#25f4ee] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          {copiedId === p.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedId === p.id ? 'Đã copy' : 'Copy Link'}
                        </button>
                        <a
                          href={p.tiktok_url}
                          target="_blank"
                          rel="noreferrer"
                          title="Mở trên TikTok"
                          className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-300"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </>
                    )}
                    <span className="text-[11px] text-zinc-500 font-mono">{formatDateTime(p.updated_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
