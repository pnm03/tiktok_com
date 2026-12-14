import React, { useState } from 'react';
import {
  Activity,
  Edit3,
  Globe,
  ListPlus,
  Loader2,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { api } from '../lib/api';
import type { ProxyItem } from '../types';

interface ProxiesPageProps {
  proxies: ProxyItem[];
  onRefresh: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const ProxiesPage: React.FC<ProxiesPageProps> = ({ proxies, onRefresh, onToast }) => {
  const [singleModal, setSingleModal] = useState(false);
  const [bulkModal, setBulkModal] = useState(false);
  const [editing, setEditing] = useState<ProxyItem | null>(null);

  // Single form
  const [name, setName] = useState('');
  const [type, setType] = useState<'static' | 'rotating'>('static');
  const [protocol, setProtocol] = useState<'http' | 'https' | 'socks5'>('http');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('8080');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rotateUrl, setRotateUrl] = useState('');
  const [rotateWaitSec, setRotateWaitSec] = useState(6);

  // Bulk form
  const [bulkText, setBulkText] = useState('');
  const [bulkProtocol, setBulkProtocol] = useState<'http' | 'https' | 'socks5'>('http');
  const [bulkType, setBulkType] = useState<'static' | 'rotating'>('static');

  // States
  const [checkingAll, setCheckingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setType('static');
    setProtocol('http');
    setHost('');
    setPort('8080');
    setUsername('');
    setPassword('');
    setRotateUrl('');
    setRotateWaitSec(6);
    setSingleModal(true);
  };

  const openEdit = (p: ProxyItem) => {
    setEditing(p);
    setName(p.name);
    setType(p.type);
    setProtocol(p.protocol);
    setHost(p.host);
    setPort(String(p.port));
    setUsername(p.username || '');
    setPassword(p.password || '');
    setRotateUrl(p.rotate_url || '');
    setRotateWaitSec(p.rotate_wait_sec ?? 6);
    setSingleModal(true);
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: name.trim() || `${host}:${port}`,
        type,
        protocol,
        host: host.trim(),
        port: Number(port),
        username,
        password,
        rotate_url: type === 'rotating' ? rotateUrl.trim() : '',
        rotate_wait_sec: Number(rotateWaitSec || 6),
      };
      if (editing) {
        await api.updateProxy(editing.id, payload);
        onToast('success', 'Đã cập nhật proxy.');
      } else {
        await api.createProxy(payload);
        onToast('success', 'Đã thêm proxy mới.');
      }
      setSingleModal(false);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.bulkImportProxies({
        text: bulkText,
        protocol: bulkProtocol,
        type: bulkType,
      });
      onToast('success', `Đã nhập thành công ${res.count} proxy!`);
      setBulkText('');
      setBulkModal(false);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  const handleCheckOne = async (p: ProxyItem) => {
    setBusyId(p.id);
    try {
      const res = await api.checkProxy(p.id);
      if (res.live) {
        onToast('success', `Proxy LIVE • IP: ${res.ip} (${res.country || 'N/A'}) • ${res.latencyMs}ms`);
      } else {
        onToast('error', `Proxy lỗi: ${res.error || 'Không kết nối được'}`);
      }
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRotate = async (p: ProxyItem) => {
    setBusyId(p.id);
    try {
      const res = await api.rotateProxy(p.id);
      onToast(
        'success',
        res.check?.ip
          ? `Xoay IP thành công! IP mới: ${res.check.ip} (${res.check.latencyMs}ms)`
          : 'Đã gửi lệnh xoay IP thành công!'
      );
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckAll = async () => {
    if (proxies.length === 0) return;
    setCheckingAll(true);
    try {
      const res = await api.checkAllProxies();
      onToast('success', `Đã kiểm tra xong ${res.checked} proxy!`);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setCheckingAll(false);
    }
  };

  const handleDelete = async (p: ProxyItem) => {
    if (!confirm(`Xóa proxy "${p.name}"?`)) return;
    try {
      await api.deleteProxy(p.id);
      onToast('success', 'Đã xóa proxy.');
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-white tracking-tight">Quản lý Proxy Tĩnh & Proxy Xoay API</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Gán cố định 1 proxy dân cư cho từng acc TikTok hoặc cấu hình link API xoay IP 4G tự động trước khi đăng.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleCheckAll}
            disabled={checkingAll || proxies.length === 0}
            className="px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            {checkingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#25f4ee]" /> : <Activity className="w-3.5 h-3.5 text-[#25f4ee]" />}
            Check Live tất cả
          </button>
          <button
            onClick={() => setBulkModal(true)}
            className="px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <ListPlus className="w-3.5 h-3.5 text-[#fe2c55]" />
            Nhập hàng loạt
          </button>
          <button
            onClick={openAdd}
            className="px-4 py-2.5 rounded-xl tiktok-gradient text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-[#fe2c55]/20"
          >
            <Plus className="w-4 h-4" />
            Thêm Proxy
          </button>
        </div>
      </div>

      {/* Tip Banner */}
      <div className="p-3.5 rounded-xl bg-[#25f4ee]/8 border border-[#25f4ee]/20 flex items-start gap-2.5 text-xs text-cyan-100/90">
        <ShieldAlert className="w-4 h-4 text-[#25f4ee] shrink-0 mt-0.5" />
        <p>
          <b>Mẹo nuôi acc TikTok bền:</b> Ưu tiên dùng <b>Proxy Tĩnh dân cư (Static Residential / ISP)</b> gắn 1-1 cố định
          cho mỗi tài khoản. Nếu dùng <b>Proxy Xoay 4G</b>, nhập kèm <b>Link API đổi IP</b> để tool tự động xoay & chờ IP
          ổn định trước khi mở Chrome.
        </p>
      </div>

      {proxies.length === 0 ? (
        <div className="py-16 text-center rounded-2xl bg-[#111116] border border-white/[0.07]">
          <Globe className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-zinc-300">Chưa có proxy nào trong danh sách</p>
          <p className="text-xs text-zinc-500 mt-1">Hỗ trợ HTTP, HTTPS, SOCKS5 có mật khẩu và Proxy xoay qua link API.</p>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#111116] border border-white/[0.07] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.07] text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="py-3.5 px-4">Tên & Địa chỉ</th>
                <th className="py-3.5 px-4">Loại</th>
                <th className="py-3.5 px-4">Trạng thái</th>
                <th className="py-3.5 px-4">IP / Quốc gia / Ping</th>
                <th className="py-3.5 px-4">Acc đang gắn</th>
                <th className="py-3.5 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs">
              {proxies.map((p) => {
                const isBusy = busyId === p.id;
                return (
                  <tr key={p.id} className="hover:bg-white/[0.02]">
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-white">{p.name}</p>
                      <p className="font-mono text-[11px] text-zinc-400 mt-0.5">
                        {p.protocol}://{p.host}:{p.port}
                        {p.username ? ' (Auth)' : ''}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          p.type === 'rotating'
                            ? 'bg-[#25f4ee]/15 text-[#25f4ee]'
                            : 'bg-white/[0.07] text-zinc-200'
                        }`}
                      >
                        {p.type === 'rotating' ? 'Xoay API' : 'Tĩnh 1-1'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="py-3.5 px-4">
                      {p.last_ip ? (
                        <div>
                          <p className="font-mono text-white font-semibold">{p.last_ip}</p>
                          <p className="text-[11px] text-zinc-400">
                            {p.country || '—'} {p.latency_ms ? `• ${p.latency_ms}ms` : ''}
                          </p>
                        </div>
                      ) : (
                        <span className="text-zinc-500">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-mono font-bold text-zinc-200">{p.account_count || 0}</span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleCheckOne(p)}
                          disabled={isBusy}
                          title="Kiểm tra Live & IP"
                          className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-200 flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5 text-[#25f4ee]" />}
                          Check
                        </button>
                        {p.type === 'rotating' && p.rotate_url && (
                          <button
                            onClick={() => handleRotate(p)}
                            disabled={isBusy}
                            title="Gọi API xoay IP ngay"
                            className="px-2.5 py-1.5 rounded-lg bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 text-[#25f4ee] flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                            Xoay IP
                          </button>
                        )}
                        <button
                          onClick={() => openEdit(p)}
                          className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-300 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(p)}
                          className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Single Add/Edit Modal */}
      {singleModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSingle}
            className="w-full max-w-lg rounded-2xl bg-[#121217] border border-white/10 shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="text-base font-bold text-white">{editing ? 'Chỉnh sửa Proxy' : 'Thêm Proxy mới'}</h3>
              <button
                type="button"
                onClick={() => setSingleModal(false)}
                className="p-1.5 rounded-lg bg-white/[0.05] text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Tên gợi nhớ</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Proxy VN 01"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Loại Proxy</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#18181f] border border-white/10 text-sm text-white"
                  >
                    <option value="static">Proxy Tĩnh (1-1 cố định)</option>
                    <option value="rotating">Proxy Xoay (Gọi API đổi IP)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Giao thức</label>
                  <select
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value as any)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#18181f] border border-white/10 text-sm text-white"
                  >
                    <option value="http">HTTP</option>
                    <option value="https">HTTPS</option>
                    <option value="socks5">SOCKS5</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Host / IP *</label>
                  <input
                    type="text"
                    required
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="103.x.x.x"
                    className="w-full px-3 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Port *</label>
                  <input
                    type="number"
                    required
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    placeholder="8080"
                    className="w-full px-3 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Username (nếu có)</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Password (nếu có)</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white font-mono"
                  />
                </div>
              </div>

              {type === 'rotating' && (
                <div className="p-3.5 rounded-xl bg-[#25f4ee]/8 border border-[#25f4ee]/20 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#25f4ee] mb-1">Link API xoay IP (HTTP GET)</label>
                    <input
                      type="url"
                      value={rotateUrl}
                      onChange={(e) => setRotateUrl(e.target.value)}
                      placeholder="https://proxy-provider.com/api/change-ip?key=..."
                      className="w-full px-3 py-2 rounded-lg bg-black/40 border border-white/10 text-xs text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Thời gian chờ IP ổn định sau khi xoay (giây)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={rotateWaitSec}
                      onChange={(e) => setRotateWaitSec(Number(e.target.value))}
                      className="w-28 px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="px-6 py-4 border-t border-white/[0.08] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSingleModal(false)}
                className="px-4 py-2 rounded-xl bg-white/[0.05] text-xs font-semibold text-zinc-300 cursor-pointer"
              >
                Hủy
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl tiktok-gradient text-white text-xs font-bold cursor-pointer">
                Lưu Proxy
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Import Modal */}
      {bulkModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleBulkImport}
            className="w-full max-w-xl rounded-2xl bg-[#121217] border border-white/10 shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Nhập hàng loạt Proxy</h3>
              <button
                type="button"
                onClick={() => setBulkModal(false)}
                className="p-1.5 rounded-lg bg-white/[0.05] text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Giao thức mặc định</label>
                  <select
                    value={bulkProtocol}
                    onChange={(e) => setBulkProtocol(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl bg-[#18181f] border border-white/10 text-sm text-white"
                  >
                    <option value="http">HTTP</option>
                    <option value="https">HTTPS</option>
                    <option value="socks5">SOCKS5</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Loại mặc định</label>
                  <select
                    value={bulkType}
                    onChange={(e) => setBulkType(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl bg-[#18181f] border border-white/10 text-sm text-white"
                  >
                    <option value="static">Proxy Tĩnh</option>
                    <option value="rotating">Proxy Xoay</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Danh sách Proxy (mỗi dòng 1 proxy)
                </label>
                <textarea
                  rows={7}
                  required
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={`103.11.22.33:8080:user1:pass1\nsocks5://user2:pass2@45.66.77.88:1080\n103.99.88.77:5000:user3:pass3|https://api.example.com/rotate?key=abc`}
                  className="w-full px-3.5 py-3 rounded-xl bg-white/[0.05] border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-[#25f4ee]"
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Hỗ trợ: <code>host:port</code>, <code>host:port:user:pass</code>, <code>socks5://user:pass@host:port</code>, hoặc thêm <code>|link_xoay_ip</code> ở cuối dòng.
                </p>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-white/[0.08] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkModal(false)}
                className="px-4 py-2 rounded-xl bg-white/[0.05] text-xs font-semibold text-zinc-300 cursor-pointer"
              >
                Hủy
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl tiktok-gradient text-white text-xs font-bold cursor-pointer">
                Nhập ngay
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
