import React, { useState } from 'react';
import {
  Chrome,
  Edit3,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { api, formatDateTime } from '../lib/api';
import type { AccountItem, ProxyItem } from '../types';

interface AccountsPageProps {
  accounts: AccountItem[];
  proxies: ProxyItem[];
  onRefresh: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const COLORS = ['#fe2c55', '#25f4ee', '#8b5cf6', '#f59e0b', '#10b981', '#ec4899', '#3b82f6'];

export const AccountsPage: React.FC<AccountsPageProps> = ({ accounts, proxies, onRefresh, onToast }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AccountItem | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [groupName, setGroupName] = useState('Shop chính');
  const [proxyId, setProxyId] = useState('');
  const [avatarColor, setAvatarColor] = useState(COLORS[0]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setUsername('');
    setGroupName('Shop chính');
    setProxyId('');
    setAvatarColor(COLORS[accounts.length % COLORS.length]);
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (acc: AccountItem) => {
    setEditing(acc);
    setName(acc.name);
    setUsername(acc.username || '');
    setGroupName(acc.group_name || 'Mặc định');
    setProxyId(acc.proxy_id || '');
    setAvatarColor(acc.avatar_color || COLORS[0]);
    setNotes(acc.notes || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onToast('error', 'Vui lòng nhập tên gợi nhớ cho tài khoản.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        username: username.replace(/^@/, '').trim(),
        group_name: groupName.trim() || 'Mặc định',
        proxy_id: proxyId || null,
        avatar_color: avatarColor,
        notes,
      };
      if (editing) {
        await api.updateAccount(editing.id, payload);
        onToast('success', 'Đã cập nhật tài khoản.');
      } else {
        await api.createAccount(payload);
        onToast('success', 'Đã thêm tài khoản mới! Bấm "Mở Chrome đăng nhập" để lưu phiên TikTok.');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenBrowser = async (acc: AccountItem) => {
    setOpeningId(acc.id);
    try {
      await api.openAccountLogin(acc.id);
      onToast(
        'info',
        `Đã bật cửa sổ Chrome riêng cho "${acc.name}"${acc.proxy_host ? ` qua proxy ${acc.proxy_host}:${acc.proxy_port}` : ''}! Nếu chưa thấy nổi lên, hãy kiểm tra biểu tượng Chrome trên thanh Taskbar.`
      );
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setOpeningId(null);
    }
  };

  const handleCloseBrowser = async (acc: AccountItem) => {
    try {
      await api.closeAccountBrowser(acc.id);
      onToast('success', `Đã đóng trình duyệt của "${acc.name}".`);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  const handleCheckSession = async (acc: AccountItem) => {
    setCheckingId(acc.id);
    try {
      const res = await api.checkAccountSession(acc.id);
      if (res.loggedIn) {
        onToast('success', `"${acc.name}" đã đăng nhập sẵn sàng${res.username ? ` (@${res.username})` : ''}!`);
      } else {
        onToast('info', `"${acc.name}" chưa đăng nhập hoặc đã hết phiên. Hãy bấm Mở Chrome đăng nhập.`);
      }
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setCheckingId(null);
    }
  };

  const handleDelete = async (acc: AccountItem) => {
    if (!confirm(`Xóa tài khoản "${acc.name}" cùng thư mục profile Chrome của nó?`)) return;
    try {
      await api.deleteAccount(acc.id);
      onToast('success', `Đã xóa tài khoản "${acc.name}".`);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-white tracking-tight">Quản lý Tài khoản TikTok</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Mỗi tài khoản chạy trên 1 thư mục Profile Chrome độc lập + gắn Proxy riêng (tĩnh hoặc xoay).
          </p>
        </div>
        <button
          onClick={openCreate}
          className="px-4 py-2.5 rounded-xl tiktok-gradient text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-[#fe2c55]/25 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Thêm tài khoản TikTok
        </button>
      </div>

      {accounts.length === 0 ? (
        <div className="py-16 text-center rounded-2xl bg-[#111116] border border-white/[0.07]">
          <Users className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-zinc-300">Chưa có tài khoản TikTok nào</p>
          <p className="text-xs text-zinc-500 mt-1 max-w-md mx-auto">
            Thêm tài khoản đầu tiên, gắn proxy riêng rồi bấm Mở Chrome để đăng nhập 1 lần — tool sẽ tự lưu phiên.
          </p>
          <button
            onClick={openCreate}
            className="mt-4 px-5 py-2.5 rounded-xl tiktok-gradient text-white text-xs font-bold cursor-pointer"
          >
            + Thêm tài khoản ngay
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className="rounded-2xl bg-[#111116] border border-white/[0.07] hover:border-white/15 p-5 flex flex-col justify-between gap-4 transition-all"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-11 h-11 rounded-2xl flex items-center justify-center text-base font-extrabold text-white shrink-0 shadow-md"
                      style={{ backgroundColor: acc.avatar_color || '#fe2c55' }}
                    >
                      {acc.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white truncate">{acc.name}</h3>
                      <p className="text-xs text-zinc-400 truncate">
                        {acc.username ? `@${acc.username}` : 'Chưa đồng bộ @handle'} • {acc.group_name}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={acc.browser_open ? 'browser_open' : acc.status} />
                </div>

                {/* Proxy Binding Pill */}
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-400 flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-[#25f4ee]" />
                      Proxy gán riêng:
                    </span>
                    {acc.proxy_host ? (
                      <span className="font-mono text-[11px] text-white font-semibold">
                        {acc.proxy_host}:{acc.proxy_port}
                      </span>
                    ) : (
                      <span className="text-[11px] text-zinc-500">Mạng trực tiếp (Chưa gắn)</span>
                    )}
                  </div>
                  {acc.proxy_host && (
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>
                        Loại:{' '}
                        <b className={acc.proxy_type === 'rotating' ? 'text-[#25f4ee]' : 'text-emerald-400'}>
                          {acc.proxy_type === 'rotating' ? 'Proxy xoay API' : 'Proxy tĩnh 1-1'}
                        </b>
                      </span>
                      <span className="font-mono">{acc.proxy_ip || acc.proxy_country || acc.proxy_protocol}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Đã đăng: <b className="text-white">{acc.posts_count}</b> bài</span>
                  <span>Lần đăng cuối: {formatDateTime(acc.last_post_at)}</span>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.06]">
                {acc.browser_open ? (
                  <button
                    onClick={() => handleCloseBrowser(acc)}
                    className="flex-1 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Đóng Chrome
                  </button>
                ) : (
                  <button
                    onClick={() => handleOpenBrowser(acc)}
                    disabled={openingId === acc.id}
                    className="flex-1 px-3 py-2 rounded-xl bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 text-[#25f4ee] border border-[#25f4ee]/25 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {openingId === acc.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang bật Chrome...
                      </>
                    ) : (
                      <>
                        <Chrome className="w-3.5 h-3.5" /> Mở Chrome đăng nhập
                      </>
                    )}
                  </button>
                )}

                <button
                  onClick={() => handleCheckSession(acc)}
                  disabled={checkingId === acc.id || acc.browser_open}
                  title="Kiểm tra phiên đăng nhập TikTok"
                  className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  {checkingId === acc.id ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#25f4ee]" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                </button>
                <button
                  onClick={() => openEdit(acc)}
                  title="Chỉnh sửa / Đổi Proxy"
                  className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-zinc-300 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleDelete(acc)}
                  title="Xóa tài khoản"
                  className="p-2 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-2xl bg-[#121217] border border-white/10 shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#25f4ee]" />
                {editing ? 'Chỉnh sửa Tài khoản' : 'Thêm Tài khoản TikTok mới'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/[0.05] text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Tên gợi nhớ *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Shop Mỹ Phẩm 01"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white focus:outline-none focus:border-[#25f4ee]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">TikTok @username (tùy chọn)</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="VD: shopmypham01"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white focus:outline-none focus:border-[#25f4ee]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Nhóm / Ngách bán hàng</label>
                  <input
                    type="text"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="VD: Thời trang, Gia dụng..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white focus:outline-none focus:border-[#25f4ee]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Gán Proxy riêng</label>
                  <select
                    value={proxyId}
                    onChange={(e) => setProxyId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#18181f] border border-white/10 text-sm text-white focus:outline-none focus:border-[#25f4ee]"
                  >
                    <option value="">Không dùng proxy (Mạng máy tính)</option>
                    {proxies.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.type === 'rotating' ? 'Xoay' : 'Tĩnh'}] {p.name} ({p.host}:{p.port})
                        {p.status === 'live' ? ' ✓' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Màu nhận diện</label>
                <div className="flex gap-2">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAvatarColor(c)}
                      className={`w-7 h-7 rounded-full cursor-pointer transition-transform ${
                        avatarColor === c ? 'scale-115 ring-2 ring-white ring-offset-2 ring-offset-[#121217]' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Ghi chú</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ghi chú nội bộ (sản phẩm đang bán, ngày tạo...)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white focus:outline-none focus:border-[#25f4ee]"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/[0.08] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/[0.05] text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl tiktok-gradient text-white text-xs font-bold cursor-pointer"
              >
                {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Tạo tài khoản'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
