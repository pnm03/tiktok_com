import React from 'react';

const STATUS_MAP: Record<string, { label: string; cls: string }> = {
  // Post statuses
  scheduled: { label: 'Đã lên lịch', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  queued: { label: 'Trong hàng đợi', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  processing: { label: 'Đang xử lý', cls: 'bg-[#25f4ee]/15 text-[#25f4ee] border-[#25f4ee]/30 animate-pulse' },
  waiting_captcha: { label: 'Cần xác minh CAPTCHA', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40 animate-pulse' },
  completed: { label: 'Thành công', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  failed: { label: 'Thất bại', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  cancelled: { label: 'Đã hủy', cls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30' },
  // Account statuses
  ready: { label: 'Đã đăng nhập', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  needs_login: { label: 'Chưa đăng nhập', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  browser_open: { label: 'Đang mở Chrome', cls: 'bg-[#25f4ee]/15 text-[#25f4ee] border-[#25f4ee]/30' },
  checkpoint: { label: 'Cần xác minh', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  // Proxy statuses
  live: { label: 'Hoạt động (Live)', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  dead: { label: 'Lỗi / Die', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  unchecked: { label: 'Chưa kiểm tra', cls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30' },
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const cfg = STATUS_MAP[status] || {
    label: status,
    cls: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
};
