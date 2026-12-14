import React, { useCallback, useEffect, useState } from 'react';
import { DownloadCloud, Loader2, Sparkles } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { ToastContainer, type ToastItem } from './components/Toast';
import { api } from './lib/api';
import { AccountsPage } from './pages/AccountsPage';
import { BuffPage } from './pages/BuffPage';
import { ComposerPage } from './pages/ComposerPage';
import { DashboardPage } from './pages/DashboardPage';
import { LibraryPage } from './pages/LibraryPage';
import { ProxiesPage } from './pages/ProxiesPage';
import { QueuePage } from './pages/QueuePage';
import { SettingsPage } from './pages/SettingsPage';
import type {
  AccountItem,
  AppUpdateStatus,
  CaptionTemplate,
  DashboardStats,
  MusicTrack,
  NavTab,
  PostItem,
  ProxyItem,
} from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [proxies, setProxies] = useState<ProxyItem[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [templates, setTemplates] = useState<CaptionTemplate[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateStatus | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [st, accs, prxs, psts, mus, tpls] = await Promise.all([
        api.getDashboardStats(),
        api.listAccounts(),
        api.listProxies(),
        api.listPosts(),
        api.listMusic(),
        api.listTemplates(),
      ]);
      setStats(st);
      setAccounts(accs);
      setProxies(prxs);
      setPosts(psts);
      setTracks(mus);
      setTemplates(tpls);
    } catch {
      // keep silent during initial reconnect
    }
  }, []);

  const checkUpdate = useCallback(
    async (force = false, notify = false) => {
      setCheckingUpdate(true);
      try {
        const info = await api.getUpdateStatus(force);
        setUpdateInfo(info);
        if (notify) {
          if (!info.supported) {
            pushToast('info', info.error || 'Thư mục chưa kết nối GitHub.');
          } else if (info.hasUpdate) {
            pushToast('success', `Có ${info.behindCount} cập nhật mới trên GitHub!`);
          } else if (info.error) {
            pushToast('error', info.error);
          } else {
            pushToast('info', `Đang ở phiên bản mới nhất (#${info.localCommit}).`);
          }
        }
      } catch (err: any) {
        if (notify) pushToast('error', err?.message || 'Không kiểm tra được cập nhật.');
      } finally {
        setCheckingUpdate(false);
      }
    },
    [pushToast]
  );

  const handleApplyUpdate = useCallback(async () => {
    if (applyingUpdate) return;
    setApplyingUpdate(true);
    try {
      const res = await api.applyUpdateNow();
      if (!res.updated) {
        pushToast('info', res.message || 'Đang ở bản mới nhất rồi!');
        if (res.status) setUpdateInfo(res.status);
        setApplyingUpdate(false);
        return;
      }
      pushToast('success', res.message || 'Đã cập nhật xong! Đang tự tải lại trang...');

      // Chờ server tự khởi động lại qua start.bat rồi tự reload trình duyệt
      const startedAt = Date.now();
      const pollHealth = async () => {
        if (Date.now() - startedAt > 45000) {
          window.location.reload();
          return;
        }
        try {
          const r = await fetch('/api/health', { cache: 'no-store' });
          if (r.ok) {
            window.location.reload();
            return;
          }
        } catch {
          // server đang restart
        }
        setTimeout(pollHealth, 1200);
      };
      setTimeout(pollHealth, 2200);
    } catch (err: any) {
      pushToast('error', err?.message || 'Cập nhật từ GitHub thất bại.');
      setApplyingUpdate(false);
    }
  }, [applyingUpdate, pushToast]);

  useEffect(() => {
    refreshAll();
    checkUpdate(false, false);

    // Realtime SSE updates from backend
    const es = new EventSource('/api/events');
    const handleEvent = () => {
      refreshAll();
    };
    for (const evt of [
      'post:created',
      'post:updated',
      'post:deleted',
      'account:updated',
      'account:deleted',
      'proxy:updated',
      'proxy:deleted',
      'proxy:bulk_created',
      'engagement:updated',
    ]) {
      es.addEventListener(evt, handleEvent);
    }
    es.addEventListener('app:update', (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data);
        setUpdateInfo(data);
      } catch {
        checkUpdate(false, false);
      }
    });

    // Periodic fallback refresh every 15s
    const timer = setInterval(refreshAll, 15000);
    return () => {
      es.close();
      clearInterval(timer);
    };
  }, [refreshAll, checkUpdate]);

  const pendingCount = posts.filter((p) => ['scheduled', 'queued', 'processing'].includes(p.status)).length;
  const captchaCount = posts.filter((p) => p.status === 'waiting_captcha').length;
  const runningCount = stats?.scheduler.runningCount || 0;

  return (
    <div className="min-h-screen flex bg-[#09090b] text-zinc-100 overflow-x-clip">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        pendingCount={pendingCount}
        runningCount={runningCount}
        captchaCount={captchaCount}
        updateInfo={updateInfo}
        checkingUpdate={checkingUpdate}
        applyingUpdate={applyingUpdate}
        onCheckUpdate={() => checkUpdate(true, true)}
        onApplyUpdate={handleApplyUpdate}
      />

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-7 max-w-[1440px] mx-auto w-full overflow-x-hidden">
        {updateInfo?.hasUpdate && (
          <div className="mb-5 rounded-2xl bg-gradient-to-r from-emerald-500/15 via-[#25f4ee]/10 to-emerald-500/15 border border-emerald-500/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white">
                  Có bản cập nhật mới từ GitHub (+{updateInfo.behindCount} thay đổi · #{updateInfo.remoteCommit})
                </p>
                <p className="text-[11px] text-emerald-200/85 truncate">
                  {updateInfo.commits?.[0]?.message || 'Bấm Cập nhật ngay để kéo code mới nhất và tự khởi động lại.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleApplyUpdate}
              disabled={applyingUpdate}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-extrabold flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-60 shrink-0"
            >
              {applyingUpdate ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang cập nhật & khởi động lại...
                </>
              ) : (
                <>
                  <DownloadCloud className="w-3.5 h-3.5" /> Cập nhật ngay
                </>
              )}
            </button>
          </div>
        )}
        {activeTab === 'dashboard' && <DashboardPage stats={stats} onNavigate={setActiveTab} />}
        {activeTab === 'composer' && (
          <ComposerPage
            accounts={accounts}
            tracks={tracks}
            templates={templates}
            onCreated={refreshAll}
            onNavigate={setActiveTab}
            onToast={pushToast}
          />
        )}
        {activeTab === 'queue' && <QueuePage posts={posts} onRefresh={refreshAll} onToast={pushToast} />}
        {activeTab === 'buff' && <BuffPage onToast={pushToast} />}
        {activeTab === 'accounts' && (
          <AccountsPage accounts={accounts} proxies={proxies} onRefresh={refreshAll} onToast={pushToast} />
        )}
        {activeTab === 'proxies' && <ProxiesPage proxies={proxies} onRefresh={refreshAll} onToast={pushToast} />}
        {activeTab === 'library' && (
          <LibraryPage tracks={tracks} templates={templates} onRefresh={refreshAll} onToast={pushToast} />
        )}
        {activeTab === 'settings' && <SettingsPage onToast={pushToast} />}
      </main>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
