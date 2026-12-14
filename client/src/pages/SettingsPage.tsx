import React, { useEffect, useState } from 'react';
import { Chrome, Cpu, Save, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import type { AppSettings } from '../types';

interface SettingsPageProps {
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onToast }) => {
  const [settings, setSettings] = useState<AppSettings>({
    max_concurrency: '1',
    browser_channel: 'chrome',
    headless: 'false',
    upload_timeout_sec: '180',
    auto_rotate_before_post: 'true',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateSettings(settings);
      setSettings(updated);
      onToast('success', 'Đã lưu cài đặt hệ thống!');
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-white tracking-tight">Cài đặt hệ thống</h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          Tùy chỉnh số luồng chạy song song, trình duyệt Chrome/Edge và cơ chế xoay proxy.
        </p>
      </div>

      <div className="rounded-2xl bg-[#111116] border border-white/[0.07] p-6 space-y-5">
        <div className="flex items-center gap-2 text-sm font-bold text-white pb-3 border-b border-white/[0.06]">
          <Chrome className="w-4 h-4 text-[#25f4ee]" />
          Trình duyệt & Tự động hóa TikTok Studio
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Trình duyệt sử dụng</label>
            <select
              value={settings.browser_channel || 'chrome'}
              onChange={(e) => setSettings((s) => ({ ...s, browser_channel: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#18181f] border border-white/10 text-sm text-white"
            >
              <option value="chrome">Google Chrome (Khuyên dùng — đủ codec H.264)</option>
              <option value="msedge">Microsoft Edge (Có sẵn trên Windows)</option>
              <option value="chromium">Playwright Chromium</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
              Số luồng đăng song song (tài khoản cùng lúc)
            </label>
            <select
              value={settings.max_concurrency || '1'}
              onChange={(e) => setSettings((s) => ({ ...s, max_concurrency: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#18181f] border border-white/10 text-sm text-white"
            >
              <option value="1">1 luồng (An toàn nhất — nhẹ máy)</option>
              <option value="2">2 luồng song song</option>
              <option value="3">3 luồng song song</option>
              <option value="4">4 luồng song song</option>
              <option value="5">5 luồng song song</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
              Thời gian chờ upload tối đa mỗi video (giây)
            </label>
            <input
              type="number"
              min={60}
              max={600}
              value={settings.upload_timeout_sec || '180'}
              onChange={(e) => setSettings((s) => ({ ...s, upload_timeout_sec: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white font-mono"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <label className="flex items-start gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.headless !== 'true'}
              onChange={(e) => setSettings((s) => ({ ...s, headless: e.target.checked ? 'false' : 'true' }))}
              className="mt-0.5 accent-[#fe2c55]"
            />
            <div>
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Hiển thị cửa sổ trình duyệt khi đăng bài (Khuyên bật)
              </span>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Cho phép bạn theo dõi quá trình đăng bài và tự xử lý CAPTCHA/xác minh bảo mật ngay lập tức nếu TikTok yêu cầu.
              </p>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.auto_rotate_before_post !== 'false'}
              onChange={(e) =>
                setSettings((s) => ({ ...s, auto_rotate_before_post: e.target.checked ? 'true' : 'false' }))
              }
              className="mt-0.5 accent-[#fe2c55]"
            />
            <div>
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#25f4ee]" />
                Tự động gọi API xoay IP trước khi đăng (với Proxy Xoay)
              </span>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Chỉ áp dụng cho các proxy được cấu hình loại "Proxy Xoay" và có Link API đổi IP. Proxy tĩnh 1-1 sẽ giữ nguyên IP.
              </p>
            </div>
          </label>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl tiktok-gradient text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
          </button>
        </div>
      </div>
    </form>
  );
};
