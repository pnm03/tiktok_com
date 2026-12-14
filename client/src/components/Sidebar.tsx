import React from 'react';
import {
  Activity,
  CalendarClock,
  DownloadCloud,
  FolderHeart,
  GitBranch,
  Globe,
  LayoutDashboard,
  Loader2,
  PlusSquare,
  RefreshCw,
  Settings,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import type { AppUpdateStatus, NavTab } from '../types';

interface SidebarProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  pendingCount: number;
  runningCount: number;
  captchaCount: number;
  updateInfo?: AppUpdateStatus | null;
  checkingUpdate?: boolean;
  applyingUpdate?: boolean;
  onCheckUpdate?: () => void;
  onApplyUpdate?: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }>; accent?: boolean }[] = [
  { id: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'composer', label: 'Soạn & Đăng bài', icon: PlusSquare, accent: true },
  { id: 'queue', label: 'Lịch & Hàng đợi', icon: CalendarClock },
  { id: 'buff', label: 'Buff tương tác', icon: Zap },
  { id: 'accounts', label: 'Tài khoản TikTok', icon: Users },
  { id: 'proxies', label: 'Quản lý Proxy', icon: Globe },
  { id: 'library', label: 'Kho Nhạc & Mẫu Cap', icon: FolderHeart },
  { id: 'settings', label: 'Cài đặt hệ thống', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelect,
  pendingCount,
  runningCount,
  captchaCount,
  updateInfo,
  checkingUpdate,
  applyingUpdate,
  onCheckUpdate,
  onApplyUpdate,
}) => {
  return (
    <aside className="w-[260px] shrink-0 h-screen sticky top-0 bg-[#0d0d11] border-r border-white/[0.07] flex flex-col">
      {/* Brand Header */}
      <div className="px-5 pt-6 pb-5 border-b border-white/[0.06]">
        <div className="flex items-center gap-3">
          <div className="relative w-10 h-10 rounded-xl tiktok-gradient flex items-center justify-center shadow-lg shadow-[#fe2c55]/25">
            <Sparkles className="w-5 h-5 text-white" />
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#25f4ee] border-2 border-[#0d0d11]" />
          </div>
          <div>
            <h1 className="font-extrabold text-[15px] tracking-tight text-white leading-tight">
              TikTok Studio <span className="text-[#25f4ee]">PRO</span>
            </h1>
            <p className="text-[11px] text-zinc-400 font-medium">Đa kênh • Proxy • Auto Post</p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold transition-all cursor-pointer ${
                isActive
                  ? item.accent
                    ? 'tiktok-gradient text-white shadow-lg shadow-[#fe2c55]/25'
                    : 'bg-white/[0.09] text-white border border-white/[0.08]'
                  : item.accent
                    ? 'bg-[#fe2c55]/10 text-[#ff6080] hover:bg-[#fe2c55]/20 border border-[#fe2c55]/20'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className={`w-[18px] h-[18px] ${isActive ? 'text-white' : ''}`} />
                {item.label}
              </span>
              {item.id === 'queue' && (pendingCount > 0 || captchaCount > 0) && (
                <span
                  className={`px-2 py-0.5 text-[11px] font-bold rounded-full ${
                    captchaCount > 0
                      ? 'bg-amber-500 text-black animate-pulse'
                      : 'bg-[#fe2c55]/20 text-[#ff6080] border border-[#fe2c55]/30'
                  }`}
                >
                  {captchaCount > 0 ? `! ${captchaCount}` : pendingCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Engine Status & Git Auto-Update Footer */}
      <div className="p-4 border-t border-white/[0.06] space-y-2.5">
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5 whitespace-nowrap">
              <Activity className="w-3.5 h-3.5 text-[#25f4ee]" />
              Hệ thống
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Sẵn sàng
            </span>
          </div>
          <p className="text-xs text-zinc-400">
            {runningCount > 0
              ? `Đang chạy ${runningCount} tác vụ đăng bài...`
              : pendingCount > 0
                ? `${pendingCount} bài đang chờ trong lịch`
                : 'Bộ lập lịch nền đang theo dõi'}
          </p>
        </div>

        <div
          className={`rounded-xl border p-2.5 transition-all ${
            updateInfo?.hasUpdate
              ? 'bg-emerald-500/10 border-emerald-500/35'
              : 'bg-white/[0.02] border-white/[0.06]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-zinc-400 flex items-center gap-1.5 truncate">
              <GitBranch className="w-3 h-3 text-[#25f4ee] shrink-0" />
              {updateInfo?.localCommit ? `#${updateInfo.localCommit}` : 'GitHub Sync'}
            </span>
            <button
              type="button"
              onClick={onCheckUpdate}
              disabled={checkingUpdate || applyingUpdate}
              title="Kiểm tra bản cập nhật mới trên GitHub"
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3 h-3 ${checkingUpdate ? 'animate-spin text-[#25f4ee]' : ''}`} />
            </button>
          </div>
          {updateInfo?.hasUpdate ? (
            <button
              type="button"
              onClick={onApplyUpdate}
              disabled={applyingUpdate}
              className="mt-2 w-full py-1.5 px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {applyingUpdate ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang cập nhật...
                </>
              ) : (
                <>
                  <DownloadCloud className="w-3.5 h-3.5" /> Cập nhật (+{updateInfo.behindCount})
                </>
              )}
            </button>
          ) : (
            <p className="text-[10.5px] text-zinc-500 mt-1 truncate">
              {updateInfo?.supported === false
                ? 'Chưa kết nối Git'
                : updateInfo?.error
                  ? 'Chưa check được GitHub'
                  : 'Đang ở bản mới nhất'}
            </p>
          )}
        </div>
      </div>
    </aside>
  );
};
