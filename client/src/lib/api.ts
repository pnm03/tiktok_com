import type {
  AccountItem,
  AppSettings,
  AppUpdateStatus,
  BuffOrderItem,
  BuffOrderResultItem,
  BuffScheduleItem,
  BuffServicesResult,
  BuffStatus,
  CaptionTemplate,
  DashboardStats,
  EngagementResponse,
  MusicTrack,
  OnlineMusicResult,
  PostItem,
  ProxyItem,
  UploadedMediaFile,
} from '../types';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers: HeadersInit = isFormData
    ? options.headers || {}
    : { 'Content-Type': 'application/json', ...(options.headers || {}) };

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    throw new Error(json?.error || `Lỗi máy chủ (HTTP ${res.status})`);
  }
  return json as T;
}

export const api = {
  // Dashboard
  getDashboardStats: () => request<DashboardStats>('/api/dashboard/stats'),

  // Accounts
  listAccounts: () => request<AccountItem[]>('/api/accounts'),
  createAccount: (data: Partial<AccountItem>) =>
    request<AccountItem>('/api/accounts', { method: 'POST', body: JSON.stringify(data) }),
  updateAccount: (id: string, data: Partial<AccountItem>) =>
    request<AccountItem>(`/api/accounts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteAccount: (id: string) => request<{ ok: boolean }>(`/api/accounts/${id}`, { method: 'DELETE' }),
  openAccountLogin: (id: string) =>
    request<{ ok: boolean; account: AccountItem }>(`/api/accounts/${id}/open-login`, { method: 'POST' }),
  closeAccountBrowser: (id: string) =>
    request<{ ok: boolean; account: AccountItem }>(`/api/accounts/${id}/close-browser`, { method: 'POST' }),
  checkAccountSession: (id: string) =>
    request<{ loggedIn: boolean; username: string; account: AccountItem }>(`/api/accounts/${id}/check-session`, {
      method: 'POST',
    }),

  // Proxies
  listProxies: () => request<ProxyItem[]>('/api/proxies'),
  createProxy: (data: Partial<ProxyItem>) =>
    request<ProxyItem>('/api/proxies', { method: 'POST', body: JSON.stringify(data) }),
  bulkImportProxies: (data: {
    text: string;
    protocol: string;
    type: string;
    rotate_url?: string;
    rotate_wait_sec?: number;
    namePrefix?: string;
  }) => request<{ count: number; proxies: ProxyItem[] }>('/api/proxies/bulk', { method: 'POST', body: JSON.stringify(data) }),
  updateProxy: (id: string, data: Partial<ProxyItem>) =>
    request<ProxyItem>(`/api/proxies/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteProxy: (id: string) => request<{ ok: boolean }>(`/api/proxies/${id}`, { method: 'DELETE' }),
  checkProxy: (id: string) =>
    request<{ live: boolean; ip: string; country: string; latencyMs: number; error?: string; proxy: ProxyItem }>(
      `/api/proxies/${id}/check`,
      { method: 'POST' }
    ),
  checkAllProxies: () => request<{ checked: number }>('/api/proxies/check-all', { method: 'POST' }),
  rotateProxy: (id: string) =>
    request<{ rotated: boolean; check?: any; proxy: ProxyItem }>(`/api/proxies/${id}/rotate`, { method: 'POST' }),

  // Music
  searchOnlineMusic: (q: string, source = 'all') =>
    request<OnlineMusicResult[]>(`/api/music/search?q=${encodeURIComponent(q)}&source=${encodeURIComponent(source)}`),
  listMusic: () => request<MusicTrack[]>('/api/music/library'),
  uploadMusic: (formData: FormData) =>
    request<MusicTrack>('/api/music/upload', { method: 'POST', body: formData }),
  extractVideoAudio: (formData: FormData) =>
    request<MusicTrack>('/api/music/extract-video', { method: 'POST', body: formData }),
  saveOnlineMusic: (track: {
    previewUrl: string;
    title: string;
    artist: string;
    artworkUrl: string;
    source: string;
    tags?: string;
  }) => request<MusicTrack>('/api/music/save-online', { method: 'POST', body: JSON.stringify(track) }),
  deleteMusic: (id: string) => request<{ ok: boolean }>(`/api/music/${id}`, { method: 'DELETE' }),

  // Templates
  listTemplates: () => request<CaptionTemplate[]>('/api/templates'),
  createTemplate: (data: Partial<CaptionTemplate>) =>
    request<CaptionTemplate>('/api/templates', { method: 'POST', body: JSON.stringify(data) }),
  bulkCreateTemplates: (data: { text: string; category?: string; extraTags?: string }) =>
    request<{ ok: boolean; count: number; templates: CaptionTemplate[] }>('/api/templates/bulk', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateTemplate: (id: string, data: Partial<CaptionTemplate>) =>
    request<CaptionTemplate>(`/api/templates/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTemplate: (id: string) => request<{ ok: boolean }>(`/api/templates/${id}`, { method: 'DELETE' }),
  previewSpintax: (caption: string, count = 3) =>
    request<{ variants: string[] }>('/api/templates/preview-spintax', {
      method: 'POST',
      body: JSON.stringify({ caption, count }),
    }),

  // Posts
  listPosts: (params?: { status?: string; accountId?: string }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.accountId) sp.set('accountId', params.accountId);
    const qs = sp.toString();
    return request<PostItem[]>(`/api/posts${qs ? `?${qs}` : ''}`);
  },
  uploadMedia: (files: File[]) => {
    const fd = new FormData();
    for (const f of files) fd.append('files', f);
    return request<{ files: UploadedMediaFile[] }>('/api/posts/upload-media', { method: 'POST', body: fd });
  },
  previewRender: (payload: any) =>
    request<{ filename: string; url: string }>('/api/posts/preview-render', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createPosts: (payload: any) =>
    request<{ count: number; posts: PostItem[] }>('/api/posts', { method: 'POST', body: JSON.stringify(payload) }),
  runPostNow: (id: string) => request<PostItem>(`/api/posts/${id}/run-now`, { method: 'POST' }),
  retryPost: (id: string) => request<PostItem>(`/api/posts/${id}/retry`, { method: 'POST' }),
  resumePostCaptcha: (id: string) => request<{ ok: boolean }>(`/api/posts/${id}/resume-captcha`, { method: 'POST' }),
  cancelPost: (id: string) => request<PostItem>(`/api/posts/${id}/cancel`, { method: 'POST' }),
  deletePost: (id: string) => request<{ ok: boolean }>(`/api/posts/${id}`, { method: 'DELETE' }),
  batchDeletePosts: (payload: { ids: string[]; mode: 'schedule' | 'video'; deleteRemote?: boolean }) =>
    request<{
      ok: boolean;
      mode: 'schedule' | 'video';
      deletedCount: number;
      skippedCount?: number;
      failedCount?: number;
      deletedIds: string[];
      failed?: { id: string; error: string }[];
    }>('/api/posts/batch-delete', { method: 'POST', body: JSON.stringify(payload) }),
  getEngagement: (accountId = 'all') =>
    request<EngagementResponse>(`/api/posts/engagement?accountId=${encodeURIComponent(accountId)}`),
  syncEngagement: (accountIds?: string[]) =>
    request<EngagementResponse>('/api/posts/sync-engagement', {
      method: 'POST',
      body: JSON.stringify({ accountIds: accountIds || [] }),
    }),

  // Buff (web tang like / view xu huong)
  getBuffStatus: (servicePath?: string) => {
    const qs = servicePath ? `?servicePath=${encodeURIComponent(servicePath)}` : '';
    return request<BuffStatus>(`/api/buff/status${qs}`);
  },
  openBuffLogin: () => request<{ ok: boolean }>('/api/buff/login', { method: 'POST' }),
  closeBuffBrowser: () => request<{ ok: boolean; closed: boolean }>('/api/buff/close', { method: 'POST' }),
  getBuffServices: (refresh = false, servicePath?: string) => {
    const params = new URLSearchParams();
    if (refresh) params.set('refresh', '1');
    if (servicePath) params.set('servicePath', servicePath);
    const qs = params.toString();
    return request<BuffServicesResult>(`/api/buff/services${qs ? `?${qs}` : ''}`);
  },
  updateBuffConfig: (data: {
    baseUrl?: string;
    servicePath?: string;
    headless?: boolean;
    closeAfterOrder?: boolean;
  }) => request<AppSettings>('/api/buff/config', { method: 'POST', body: JSON.stringify(data) }),
  listBuffOrders: (
    limit = 50,
    opts: { status?: string; q?: string; offset?: number; servicePath?: string; postId?: string; targetUrl?: string } = {}
  ) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (opts.status) params.set('status', opts.status);
    if (opts.q) params.set('q', opts.q);
    if (opts.offset) params.set('offset', String(opts.offset));
    if (opts.servicePath) params.set('servicePath', opts.servicePath);
    if (opts.postId) params.set('postId', opts.postId);
    if (opts.targetUrl) params.set('targetUrl', opts.targetUrl);
    return request<{
      orders: BuffOrderItem[];
      total: number;
      stats: { total: number; success: number; failed: number; spent: number };
    }>(`/api/buff/orders?${params.toString()}`);
  },
  placeBuffOrder: (payload: {
    url?: string;
    urls?: string[];
    mapId: number;
    quantity: number;
    postId?: string | null;
    servicePath?: string;
  }) =>
    request<{
      ok: boolean;
      successCount: number;
      failedCount: number;
      results: BuffOrderResultItem[];
      orders: BuffOrderItem[];
    }>('/api/buff/order', { method: 'POST', body: JSON.stringify(payload) }),
  retryBuffOrder: (id: string) =>
    request<{ ok: boolean; order: BuffOrderItem }>(`/api/buff/orders/${id}/retry`, { method: 'POST' }),
  deleteBuffOrder: (id: string) => request<{ ok: boolean }>(`/api/buff/orders/${id}`, { method: 'DELETE' }),
  listBuffSchedules: (
    limit = 100,
    status = '',
    opts: { postId?: string; targetUrl?: string } = {}
  ) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (status) params.set('status', status);
    if (opts.postId) params.set('postId', opts.postId);
    if (opts.targetUrl) params.set('targetUrl', opts.targetUrl);
    return request<{ schedules: BuffScheduleItem[] }>(`/api/buff/schedules?${params.toString()}`);
  },
  createBuffSchedule: (payload: {
    url?: string;
    urls?: string[];
    mapId: number;
    quantity: number;
    scheduledAt: string;
    servicePath?: string;
    serviceTitle?: string;
    serviceName?: string;
    unitPrice?: number;
    verifyPublic?: boolean;
    postId?: string | null;
  }) =>
    request<{ ok: boolean; count: number; schedules: BuffScheduleItem[] }>('/api/buff/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  runBuffScheduleNow: (id: string, skipVerify = false) =>
    request<{ ok: boolean; schedule: BuffScheduleItem }>(`/api/buff/schedules/${id}/run-now`, {
      method: 'POST',
      body: JSON.stringify({ skipVerify }),
    }),
  cancelBuffSchedule: (id: string) =>
    request<{ ok: boolean; schedule: BuffScheduleItem }>(`/api/buff/schedules/${id}/cancel`, { method: 'POST' }),
  deleteBuffSchedule: (id: string) => request<{ ok: boolean }>(`/api/buff/schedules/${id}`, { method: 'DELETE' }),

  // Settings
  getSettings: () => request<AppSettings>('/api/settings'),
  updateSettings: (patch: AppSettings) =>
    request<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),

  // System Auto-Update (GitHub)
  getUpdateStatus: (force = false) =>
    request<AppUpdateStatus>(`/api/system/update-status${force ? '?force=1' : ''}`),
  applyUpdateNow: () =>
    request<{
      ok: boolean;
      updated: boolean;
      restarting: boolean;
      fromCommit?: string;
      toCommit?: string;
      changedCount?: number;
      message: string;
      status?: AppUpdateStatus;
    }>('/api/system/update-now', { method: 'POST' }),
};

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}
