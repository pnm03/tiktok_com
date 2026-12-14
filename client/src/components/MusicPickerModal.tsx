import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Disc3,
  Loader2,
  Music,
  Pause,
  Play,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { api, formatDuration } from '../lib/api';
import type { MusicConfig, MusicTrack, OnlineMusicResult } from '../types';

interface MusicPickerModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (mode: 'local_mix' | 'online_mix' | 'tiktok_sound', config: MusicConfig) => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const QUICK_SEARCH_CHIPS = [
  'Nhạc trend TikTok Việt Nam',
  'Sơn Tùng M-TP',
  'HIEUTHUHAI',
  'Remix sôi động',
  'Lofi chill bán hàng',
  'Acoustic nhẹ nhàng',
  'EDM background',
];

export const MusicPickerModal: React.FC<MusicPickerModalProps> = ({ open, onClose, onSelect, onToast }) => {
  const [tab, setTab] = useState<'online' | 'library' | 'tiktok'>('online');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [onlineResults, setOnlineResults] = useState<OnlineMusicResult[]>([]);
  const [libraryTracks, setLibraryTracks] = useState<MusicTrack[]>([]);
  const [loadingLib, setLoadingLib] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [tiktokKeyword, setTiktokKeyword] = useState('');

  // Inline audio player
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      if (audioRef.current) audioRef.current.pause();
      setPlayingId(null);
      return;
    }
    loadLibrary();
  }, [open]);

  const loadLibrary = async () => {
    setLoadingLib(true);
    try {
      const data = await api.listMusic();
      setLibraryTracks(data);
    } catch {
      // ignore
    } finally {
      setLoadingLib(false);
    }
  };

  const runSearch = async (term?: string) => {
    const q = (term ?? query).trim();
    if (!q) return;
    if (term !== undefined) setQuery(term);
    setSearching(true);
    try {
      const results = await api.searchOnlineMusic(q, 'all');
      setOnlineResults(results);
      if (results.length === 0) {
        onToast('info', 'Không tìm thấy bài hát phù hợp, hãy thử từ khóa khác.');
      }
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setSearching(false);
    }
  };

  const togglePlay = (id: string, url: string) => {
    if (!audioRef.current) return;
    if (playingId === id) {
      audioRef.current.pause();
      setPlayingId(null);
      return;
    }
    audioRef.current.src = url;
    audioRef.current.play().then(() => setPlayingId(id)).catch(() => {
      onToast('error', 'Không thể phát đoạn nghe thử bài hát này.');
    });
  };

  const handleSaveOnlineToLib = async (item: OnlineMusicResult) => {
    setSavingId(item.externalId);
    try {
      await api.saveOnlineMusic({
        previewUrl: item.previewUrl,
        title: item.title,
        artist: item.artist,
        artworkUrl: item.artworkUrl,
        source: item.source,
      });
      onToast('success', `Đã lưu "${item.title}" vào Kho nhạc cá nhân!`);
      loadLibrary();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      setSavingId(null);
    }
  };

  const handleQuickUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const track = await api.uploadMusic(fd);
      onToast('success', `Đã thêm "${track.title}" vào Kho nhạc!`);
      loadLibrary();
    } catch (err: any) {
      onToast('error', err.message);
    } finally {
      e.target.value = '';
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[86vh] bg-[#121217] border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl tiktok-gradient flex items-center justify-center">
              <Music className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Tìm & Chọn Nhạc cho bài đăng</h2>
              <p className="text-xs text-zinc-400">Nghe thử trực tiếp • Ghép vào video/ảnh hoặc chọn trên TikTok Studio</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-white/[0.06] flex items-center gap-2">
          <button
            onClick={() => setTab('online')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              tab === 'online'
                ? 'bg-[#fe2c55] text-white'
                : 'bg-white/[0.04] text-zinc-400 hover:text-white'
            }`}
          >
            Tìm nhạc Online (iTunes & Deezer)
          </button>
          <button
            onClick={() => setTab('library')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              tab === 'library'
                ? 'bg-[#fe2c55] text-white'
                : 'bg-white/[0.04] text-zinc-400 hover:text-white'
            }`}
          >
            Kho nhạc cá nhân ({libraryTracks.length})
          </button>
          <button
            onClick={() => setTab('tiktok')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              tab === 'tiktok'
                ? 'bg-[#25f4ee] text-black'
                : 'bg-white/[0.04] text-zinc-400 hover:text-white'
            }`}
          >
            Gõ tên nhạc chọn trên TikTok Studio
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'online' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch();
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Gõ tên bài hát, ca sĩ, nhạc remix, lofi bán hàng..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#25f4ee]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="px-5 py-2.5 rounded-xl tiktok-gradient text-white text-sm font-semibold hover:opacity-95 disabled:opacity-60 flex items-center gap-2 cursor-pointer"
                >
                  {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  Tìm kiếm
                </button>
              </form>

              {/* Quick Chips */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_SEARCH_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => runSearch(chip)}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-[11px] text-zinc-300 cursor-pointer transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Search Results */}
              {searching ? (
                <div className="py-12 flex flex-col items-center text-zinc-400">
                  <Loader2 className="w-7 h-7 animate-spin text-[#25f4ee] mb-2" />
                  <p className="text-xs">Đang tìm kiếm kho nhạc trực tuyến...</p>
                </div>
              ) : onlineResults.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-white/10 rounded-2xl">
                  <Disc3 className="w-10 h-10 text-zinc-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-zinc-300">Nhập tên bài hát hoặc bấm gợi ý phía trên</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    Nghe thử ngay 30s rồi chọn <b>Ghép vào video</b> hoặc <b>Tự chọn trên TikTok Studio</b>
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {onlineResults.map((item) => {
                    const isPlaying = playingId === item.externalId;
                    return (
                      <div
                        key={item.externalId}
                        className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition-all"
                      >
                        <button
                          type="button"
                          onClick={() => togglePlay(item.externalId, item.previewUrl)}
                          className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 group cursor-pointer bg-zinc-800"
                        >
                          {item.artworkUrl ? (
                            <img src={item.artworkUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Music className="w-5 h-5 text-zinc-500 m-auto" />
                          )}
                          <div
                            className={`absolute inset-0 flex items-center justify-center transition-all ${
                              isPlaying ? 'bg-[#fe2c55]/80' : 'bg-black/45 group-hover:bg-black/65'
                            }`}
                          >
                            {isPlaying ? (
                              <Pause className="w-5 h-5 text-white" />
                            ) : (
                              <Play className="w-5 h-5 text-white ml-0.5" />
                            )}
                          </div>
                        </button>

                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            {item.artist} •{' '}
                            <span className="uppercase text-[10px] text-[#25f4ee] font-semibold">{item.source}</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSaveOnlineToLib(item)}
                            disabled={savingId === item.externalId}
                            title="Lưu vào Kho nhạc cá nhân"
                            className="p-2 rounded-lg bg-white/[0.05] hover:bg-white/10 text-zinc-300 hover:text-white cursor-pointer"
                          >
                            {savingId === item.externalId ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <BookmarkPlus className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelect('online_mix', {
                                title: item.title,
                                artist: item.artist,
                                artworkUrl: item.artworkUrl,
                                previewUrl: item.previewUrl,
                                source: item.source,
                                startSec: 0,
                                originalVolume: 1.0,
                                musicVolume: 0.4,
                              });
                              onClose();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#fe2c55] hover:bg-[#ff3d63] text-white text-xs font-semibold cursor-pointer"
                          >
                            Ghép vào video
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelect('tiktok_sound', {
                                title: item.title,
                                artist: item.artist,
                                artworkUrl: item.artworkUrl,
                                tiktokKeyword: `${item.title} ${item.artist}`.trim(),
                              });
                              onClose();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#25f4ee]/15 hover:bg-[#25f4ee]/25 text-[#25f4ee] border border-[#25f4ee]/30 text-xs font-semibold cursor-pointer"
                          >
                            Chọn trên TikTok
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'library' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-400">
                  Nhạc MP3 đã tải lên hoặc tách từ video mẫu (ghép 100% full bài không giới hạn 30s)
                </p>
                <label className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#25f4ee]" />
                  Tải thêm MP3
                  <input type="file" accept="audio/*" className="hidden" onChange={handleQuickUploadAudio} />
                </label>
              </div>

              {loadingLib ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#25f4ee]" />
                </div>
              ) : libraryTracks.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-white/10 rounded-2xl">
                  <Music className="w-9 h-9 text-zinc-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-zinc-300">Kho nhạc cá nhân đang trống</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    Tải file MP3 lên, tách nhạc từ video mẫu, hoặc bấm lưu từ tab Tìm nhạc Online.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {libraryTracks.map((t) => {
                    const isPlaying = playingId === t.id;
                    const audioUrl = `/media/music/${t.file_path}`;
                    return (
                      <div
                        key={t.id}
                        className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06]"
                      >
                        <button
                          type="button"
                          onClick={() => togglePlay(t.id, audioUrl)}
                          className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                            isPlaying ? 'bg-[#fe2c55] text-white' : 'bg-white/[0.06] text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                        </button>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{t.title}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            {t.artist || 'Kho cá nhân'} • {formatDuration(t.duration_sec)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onSelect('local_mix', {
                              trackId: t.id,
                              title: t.title,
                              artist: t.artist,
                              artworkUrl: t.artwork_url,
                              filePath: t.file_path,
                              startSec: 0,
                              originalVolume: 1.0,
                              musicVolume: 0.4,
                            });
                            onClose();
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-[#fe2c55] hover:bg-[#ff3d63] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Chọn bài này
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'tiktok' && (
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-xl bg-[#25f4ee]/10 border border-[#25f4ee]/25 text-xs text-cyan-100 leading-relaxed flex gap-3">
                <Sparkles className="w-5 h-5 text-[#25f4ee] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-white mb-1">Tự động gắn nhạc từ thư viện TikTok Studio</p>
                  <p>
                    Khi tool mở TikTok Studio để đăng, hệ thống sẽ tự mở mục <b>Edit video → Sounds</b>, tìm từ khóa bạn
                    nhập và gắn bài hát đầu tiên phù hợp. Lưu ý: Tài khoản Doanh nghiệp (Business) bị TikTok giới hạn
                    chỉ dùng nhạc thương mại.
                  </p>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-2">
                  Tên bài nhạc / âm thanh trend trên TikTok
                </label>
                <input
                  type="text"
                  value={tiktokKeyword}
                  onChange={(e) => setTiktokKeyword(e.target.value)}
                  placeholder="Ví dụ: Cắt Đôi Nỗi Sầu, Lofi Chill, Nhạc nền bán hàng..."
                  className="w-full px-4 py-3 rounded-xl bg-white/[0.05] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#25f4ee]"
                />
              </div>
              <button
                type="button"
                disabled={!tiktokKeyword.trim()}
                onClick={() => {
                  onSelect('tiktok_sound', {
                    title: tiktokKeyword.trim(),
                    tiktokKeyword: tiktokKeyword.trim(),
                  });
                  onClose();
                }}
                className="px-5 py-2.5 rounded-xl bg-[#25f4ee] hover:bg-[#47f8f3] disabled:opacity-40 text-black font-bold text-sm cursor-pointer"
              >
                Xác nhận chọn trên TikTok Studio
              </button>
            </div>
          )}
        </div>

        <audio ref={audioRef} onEnded={() => setPlayingId(null)} />
      </div>
    </div>
  );
};
