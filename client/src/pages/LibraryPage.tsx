import React, { useRef, useState } from 'react';
import {
  BookmarkPlus,
  FileAudio,
  FileText,
  Film,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, formatDuration } from '../lib/api';
import type { CaptionTemplate, MusicTrack, OnlineMusicResult } from '../types';

interface LibraryPageProps {
  tracks: MusicTrack[];
  templates: CaptionTemplate[];
  onRefresh: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ tracks, templates, onRefresh, onToast }) => {
  const [subTab, setSubTab] = useState<'music' | 'templates'>('music');

  // Music states
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [extractingVideo, setExtractingVideo] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<OnlineMusicResult[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Template form
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState('Bán hàng');
  const [tplCaption, setTplCaption] = useState('');
  const [tplHashtags, setTplHashtags] = useState('#xuhuong #tiktokshop');

  const togglePlay = (id: string, url: string) => {
    if (!audioRef.current) return;
    if (playingId === id) {
      audioRef.current.pause();
      setPlayingId(null);
      return;
    }
    audioRef.current.src = url;
    audioRef.current.play().then(() => setPlayingId(id)).catch(() => {
      onToast('error', 'Không thể phát file nhạc này.');
    });
  };

  const handleUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudio(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const t = await api.uploadMusic(fd);
      onToast('success', `Đã thêm "${t.title}" vào Kho nhạc!`);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setUploadingAudio(false);
      e.target.value = '';
    }
  };

  const handleExtractFromVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtractingVideo(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const t = await api.extractVideoAudio(fd);
      onToast('success', `Đã tách nhạc thành công từ video: "${t.title}"!`);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setExtractingVideo(false);
      e.target.value = '';
    }
  };

  const handleSearchOnline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQ.trim()) return;
    setSearching(true);
    try {
      const res = await api.searchOnlineMusic(searchQ.trim());
      setSearchResults(res);
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setSearching(false);
    }
  };

  const handleSaveOnline = async (item: OnlineMusicResult) => {
    try {
      await api.saveOnlineMusic({
        previewUrl: item.previewUrl,
        title: item.title,
        artist: item.artist,
        artworkUrl: item.artworkUrl,
        source: item.source,
      });
      onToast('success', `Đã lưu "${item.title}" vào Kho nhạc cá nhân!`);
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  const handleDeleteTrack = async (id: string) => {
    try {
      await api.deleteMusic(id);
      onToast('success', 'Đã xóa bài nhạc.');
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplCaption.trim()) {
      onToast('error', 'Nhập tên mẫu và nội dung caption.');
      return;
    }
    try {
      await api.createTemplate({
        name: tplName,
        category: tplCategory,
        caption: tplCaption,
        hashtags: tplHashtags,
      });
      setTplName('');
      setTplCaption('');
      onToast('success', 'Đã lưu mẫu caption bán hàng!');
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    try {
      await api.deleteTemplate(id);
      onToast('success', 'Đã xóa mẫu caption.');
      onRefresh();
    } catch (err: any) {
      onToast('error', err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-white tracking-tight">Kho Nhạc & Mẫu Caption bán hàng</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Tải MP3, tách âm thanh từ bất kỳ video mẫu nào, tìm nhạc online lưu sẵn và quản lý mẫu caption Spintax.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setSubTab('music')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'music' ? 'tiktok-gradient text-white' : 'bg-white/[0.05] text-zinc-300'
            }`}
          >
            <Music className="w-3.5 h-3.5" />
            Kho Nhạc ({tracks.length})
          </button>
          <button
            onClick={() => setSubTab('templates')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'templates' ? 'tiktok-gradient text-white' : 'bg-white/[0.05] text-zinc-300'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Mẫu Caption ({templates.length})
          </button>
        </div>
      </div>

      {subTab === 'music' && (
        <div className="space-y-5">
          {/* Quick Actions Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="p-5 rounded-2xl bg-[#111116] border border-white/[0.08] hover:border-[#25f4ee]/40 transition-all flex items-center gap-4 cursor-pointer">
              <div className="w-12 h-12 rounded-2xl bg-[#25f4ee]/15 text-[#25f4ee] flex items-center justify-center shrink-0">
                {uploadingAudio ? <Loader2 className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
              </div>
              <div>
                <p className="text-sm font-bold text-white">Tải lên file nhạc (.mp3, .wav, .m4a)</p>
                <p className="text-xs text-zinc-400 mt-0.5">Ghép full độ dài bài hát vào video/slideshow ảnh</p>
              </div>
              <input type="file" accept="audio/*" className="hidden" onChange={handleUploadAudio} />
            </label>

            <label className="p-5 rounded-2xl bg-[#111116] border border-white/[0.08] hover:border-[#fe2c55]/40 transition-all flex items-center gap-4 cursor-pointer">
              <div className="w-12 h-12 rounded-2xl bg-[#fe2c55]/15 text-[#fe2c55] flex items-center justify-center shrink-0">
                {extractingVideo ? <Loader2 className="w-5 h-5 animate-spin" /> : <Film className="w-5 h-5" />}
              </div>
              <div>
                <p className="text-sm font-bold text-white">Tách nhạc từ Video mẫu (.mp4, .mov)</p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Thả video đang trend vào → FFmpeg tự trích xuất thành MP3 lưu kho!
                </p>
              </div>
              <input type="file" accept="video/*" className="hidden" onChange={handleExtractFromVideo} />
            </label>
          </div>

          {/* Inline Online Search & Save */}
          <div className="rounded-2xl bg-[#111116] border border-white/[0.07] p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Search className="w-4 h-4 text-[#25f4ee]" />
              Tìm nhạc Online & Lưu vào kho
            </h3>
            <form onSubmit={handleSearchOnline} className="flex gap-2">
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Gõ tên bài hát / ca sĩ / remix TikTok..."
                className="flex-1 px-4 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white focus:outline-none focus:border-[#25f4ee]"
              />
              <button
                type="submit"
                disabled={searching}
                className="px-5 py-2.5 rounded-xl bg-[#25f4ee] text-black text-xs font-extrabold cursor-pointer flex items-center gap-1.5"
              >
                {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Tìm kiếm
              </button>
            </form>

            {searchResults.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pr-1">
                {searchResults.map((item) => {
                  const isPlaying = playingId === item.externalId;
                  return (
                    <div
                      key={item.externalId}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                    >
                      <button
                        type="button"
                        onClick={() => togglePlay(item.externalId, item.previewUrl)}
                        className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-zinc-800 cursor-pointer"
                      >
                        {item.artworkUrl && <img src={item.artworkUrl} alt="" className="w-full h-full object-cover" />}
                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                          {isPlaying ? <Pause className="w-4 h-4 text-[#25f4ee]" /> : <Play className="w-4 h-4 text-white ml-0.5" />}
                        </div>
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{item.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">{item.artist}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSaveOnline(item)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#fe2c55]/20 hover:bg-[#fe2c55]/35 text-[#ff6080] text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" /> Lưu
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Saved Tracks List */}
          <div className="rounded-2xl bg-[#111116] border border-white/[0.07] p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <FileAudio className="w-4 h-4 text-[#fe2c55]" />
              Danh sách nhạc trong kho ({tracks.length})
            </h3>
            {tracks.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">Chưa có bài nhạc nào được lưu.</p>
            ) : (
              <div className="space-y-2">
                {tracks.map((t) => {
                  const isPlaying = playingId === t.id;
                  return (
                    <div
                      key={t.id}
                      className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                    >
                      <button
                        type="button"
                        onClick={() => togglePlay(t.id, `/media/music/${t.file_path}`)}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer ${
                          isPlaying ? 'bg-[#fe2c55] text-white' : 'bg-white/[0.06] text-zinc-200 hover:bg-white/10'
                        }`}
                      >
                        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-white truncate">{t.title}</p>
                        <p className="text-xs text-zinc-400">
                          {t.artist || 'Kho cá nhân'} • {formatDuration(t.duration_sec)} •{' '}
                          <span className="uppercase text-[10px] text-[#25f4ee]">{t.source}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteTrack(t.id)}
                        className="p-2 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-5 items-start">
          {/* Create Template Form */}
          <form
            onSubmit={handleCreateTemplate}
            className="rounded-2xl bg-[#111116] border border-white/[0.07] p-5 space-y-3.5"
          >
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#25f4ee]" />
              Tạo Mẫu Caption mới
            </h3>
            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-1">Tên mẫu *</label>
              <input
                type="text"
                required
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="VD: Chốt đơn mỹ phẩm"
                className="w-full px-3.5 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-1">Danh mục</label>
              <input
                type="text"
                value={tplCategory}
                onChange={(e) => setTplCategory(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-1">Nội dung (hỗ trợ Spintax {'{A|B}'}) *</label>
              <textarea
                rows={4}
                required
                value={tplCaption}
                onChange={(e) => setTplCaption(e.target.value)}
                placeholder="{Sale sốc|Giảm giá mạnh} hôm nay chỉ còn {99k|119k}..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-1">Hashtags mặc định</label>
              <input
                type="text"
                value={tplHashtags}
                onChange={(e) => setTplHashtags(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-[#25f4ee]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl tiktok-gradient text-white text-xs font-bold cursor-pointer"
            >
              Lưu mẫu Caption
            </button>
          </form>

          {/* Templates Grid */}
          <div className="space-y-3">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="p-4 rounded-2xl bg-[#111116] border border-white/[0.07] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[#fe2c55]/15 text-[#ff6080] text-[10px] font-bold">
                      {tpl.category}
                    </span>
                    <h4 className="text-sm font-bold text-white">{tpl.name}</h4>
                  </div>
                  <button
                    onClick={() => handleDeleteTemplate(tpl.id)}
                    className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-zinc-300 whitespace-pre-line">{tpl.caption}</p>
                {tpl.hashtags && <p className="text-xs text-[#25f4ee] font-medium">{tpl.hashtags}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      <audio ref={audioRef} onEnded={() => setPlayingId(null)} />
    </div>
  );
};
