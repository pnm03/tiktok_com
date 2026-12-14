import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Heart, MessageCircle, Music2, Pause, Play, Share2, Volume2, VolumeX } from 'lucide-react';
import type { AccountItem, MusicConfig, UploadedMediaFile } from '../types';

interface PhonePreviewProps {
  mediaType: 'video' | 'images';
  imageMode?: 'photo_carousel' | 'video_slideshow';
  photoTitle?: string;
  mediaFiles: UploadedMediaFile[];
  renderedPreviewUrl?: string | null;
  durationPerImage: number;
  caption: string;
  hashtags: string;
  musicMode: 'none' | 'local_mix' | 'online_mix' | 'tiktok_sound';
  musicConfig: MusicConfig;
  account?: AccountItem | null;
}

export const PhonePreview: React.FC<PhonePreviewProps> = ({
  mediaType,
  imageMode = 'photo_carousel',
  photoTitle = '',
  mediaFiles,
  renderedPreviewUrl,
  durationPerImage,
  caption,
  hashtags,
  musicMode,
  musicConfig,
  account,
}) => {
  const [slideIdx, setSlideIdx] = useState(0);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setSlideIdx(0);
  }, [mediaFiles.length, mediaType]);

  // Auto-cycle image preview only in video_slideshow mode (photo_carousel lets user swipe manually or gentle 4s)
  useEffect(() => {
    if (renderedPreviewUrl || mediaType !== 'images' || mediaFiles.length <= 1) return;
    if (imageMode === 'photo_carousel') return;
    const ms = Math.max(1500, durationPerImage * 1000);
    const id = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % mediaFiles.length);
    }, ms);
    return () => clearInterval(id);
  }, [mediaType, imageMode, mediaFiles.length, durationPerImage, renderedPreviewUrl]);

  const audioSrc =
    musicMode === 'local_mix' && musicConfig.filePath
      ? `/media/music/${musicConfig.filePath}`
      : musicMode === 'online_mix' && musicConfig.previewUrl
        ? musicConfig.previewUrl
        : null;

  useEffect(() => {
    setAudioPlaying(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = musicConfig.startSec || 0;
    }
  }, [audioSrc, musicConfig.startSec]);

  const toggleMusicPreview = () => {
    if (!audioRef.current || !audioSrc) return;
    if (audioPlaying) {
      audioRef.current.pause();
      setAudioPlaying(false);
    } else {
      audioRef.current.currentTime = musicConfig.startSec || 0;
      audioRef.current.volume = Math.min(1, musicConfig.musicVolume ?? 0.6);
      audioRef.current.play().then(() => setAudioPlaying(true)).catch(() => {});
    }
  };

  const displayHandle = account?.username ? `@${account.username}` : account?.name ? `@${account.name.toLowerCase().replace(/\s+/g, '_')}` : '@kenh_ban_hang';
  const soundLabel =
    musicMode === 'none'
      ? `Âm thanh gốc - ${displayHandle}`
      : musicMode === 'tiktok_sound'
        ? `TikTok Sound: ${musicConfig.tiktokKeyword || musicConfig.title || 'Chưa chọn'}`
        : `${musicConfig.title || 'Nhạc nền'}${musicConfig.artist ? ` - ${musicConfig.artist}` : ''}`;

  const currentMedia = mediaFiles[slideIdx] || mediaFiles[0];

  return (
    <div className="w-full flex flex-col items-center">
      {/* Phone Frame */}
      <div className="relative w-full max-w-[290px] aspect-[9/19] rounded-[40px] p-2.5 bg-gradient-to-b from-zinc-700 via-zinc-900 to-zinc-800 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.85)] border border-white/15">
        {/* Dynamic Island */}
        <div className="absolute top-4 left-1/2 -translate-x-1/2 w-24 h-5 rounded-full bg-black z-30 flex items-center justify-end pr-2">
          <div className="w-2 h-2 rounded-full bg-zinc-800" />
        </div>

        {/* Screen */}
        <div className="relative w-full h-full rounded-[32px] overflow-hidden bg-black">
          {/* Media Content */}
          {renderedPreviewUrl ? (
            <video
              key={renderedPreviewUrl}
              src={renderedPreviewUrl}
              className="w-full h-full object-cover"
              controls
              playsInline
              loop
            />
          ) : currentMedia ? (
            mediaType === 'video' ? (
              <video
                key={currentMedia.url}
                src={currentMedia.url}
                className="w-full h-full object-cover"
                autoPlay
                loop
                muted={muted}
                playsInline
              />
            ) : (
              <div className="relative w-full h-full overflow-hidden">
                {/* Blurred fill background */}
                <img
                  src={currentMedia.url}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-50"
                />
                <img
                  src={currentMedia.url}
                  alt={currentMedia.originalName}
                  className="relative z-10 w-full h-full object-contain transition-all duration-500"
                />
                {/* Photo Carousel 1/N pill & swipe arrows */}
                {imageMode === 'photo_carousel' && mediaFiles.length > 1 && (
                  <>
                    <span className="absolute top-14 left-3 z-30 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md text-[10px] font-bold text-white">
                      {slideIdx + 1}/{mediaFiles.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSlideIdx((prev) => (prev - 1 + mediaFiles.length) % mediaFiles.length)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 z-30 w-7 h-7 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSlideIdx((prev) => (prev + 1) % mediaFiles.length)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 z-30 w-7 h-7 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <div className="absolute bottom-28 inset-x-0 z-30 flex justify-center gap-1.5 pointer-events-none">
                      {mediaFiles.map((_, idx) => (
                        <span
                          key={idx}
                          className={`w-1.5 h-1.5 rounded-full transition-all ${
                            idx === slideIdx ? 'bg-white scale-110' : 'bg-white/40'
                          }`}
                        />
                      ))}
                    </div>
                  </>
                )}
                {imageMode === 'video_slideshow' && mediaFiles.length > 1 && (
                  <div className="absolute top-12 inset-x-4 z-20 flex gap-1">
                    {mediaFiles.map((_, idx) => (
                      <div
                        key={idx}
                        className={`h-0.5 flex-1 rounded-full transition-all ${
                          idx === slideIdx ? 'bg-white' : 'bg-white/30'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-center px-10 pb-24 bg-gradient-to-b from-zinc-900 to-black">
              <div className="w-14 h-14 rounded-2xl bg-white/[0.05] border border-white/10 flex items-center justify-center mb-3">
                <Music2 className="w-7 h-7 text-zinc-500" />
              </div>
              <p className="text-xs font-semibold text-zinc-300">Xem trước màn hình TikTok</p>
              <p className="text-[11px] text-zinc-500 mt-1">Tải lên ảnh hoặc video để xem trực tiếp tỷ lệ 9:16</p>
            </div>
          )}

          {/* Top TikTok Header Overlay */}
          {!renderedPreviewUrl && (
            <div className="absolute top-8 inset-x-0 z-20 flex items-center justify-center gap-4 text-[11px] font-semibold pointer-events-none">
              <span className="text-white/60">Đang Follow</span>
              <span className="text-white border-b-2 border-white pb-0.5">Dành cho bạn</span>
            </div>
          )}

          {/* Audio Controls pill if not renderedPreviewUrl */}
          {!renderedPreviewUrl && (mediaType === 'video' || audioSrc) && (
            <div className="absolute top-14 right-3 z-30 flex flex-col gap-1.5">
              {mediaType === 'video' && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  title={muted ? 'Bật tiếng video' : 'Tắt tiếng video'}
                  className="w-8 h-8 rounded-full bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/80 cursor-pointer"
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              )}
              {audioSrc && (
                <button
                  type="button"
                  onClick={toggleMusicPreview}
                  title="Nghe thử nhạc nền"
                  className="w-8 h-8 rounded-full bg-[#fe2c55]/90 backdrop-blur-md border border-white/20 flex items-center justify-center text-white hover:bg-[#fe2c55] cursor-pointer shadow-lg"
                >
                  {audioPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                </button>
              )}
            </div>
          )}

          {/* Bottom Gradient & TikTok UI Overlay */}
          {!renderedPreviewUrl && (
            <>
              <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none z-10" />

              {/* Right Action Rail */}
              <div className="absolute right-2.5 bottom-12 z-20 flex flex-col items-center gap-3.5 pointer-events-none">
                <div
                  className="w-9 h-9 rounded-full border-2 border-white flex items-center justify-center text-xs font-bold text-white shadow-md"
                  style={{ backgroundColor: account?.avatar_color || '#fe2c55' }}
                >
                  {(account?.name || 'T').slice(0, 1).toUpperCase()}
                </div>
                <div className="flex flex-col items-center">
                  <Heart className="w-6 h-6 text-white drop-shadow" />
                  <span className="text-[10px] font-semibold text-white/90 mt-0.5">12.4K</span>
                </div>
                <div className="flex flex-col items-center">
                  <MessageCircle className="w-6 h-6 text-white drop-shadow" />
                  <span className="text-[10px] font-semibold text-white/90 mt-0.5">348</span>
                </div>
                <div className="flex flex-col items-center">
                  <Share2 className="w-6 h-6 text-white drop-shadow" />
                  <span className="text-[10px] font-semibold text-white/90 mt-0.5">1.2K</span>
                </div>
                {/* Spinning Music Disc */}
                <div
                  className={`w-9 h-9 rounded-full bg-zinc-900 border-[5px] border-zinc-800 overflow-hidden flex items-center justify-center shadow-lg ${
                    audioPlaying || currentMedia ? 'animate-spin-slow' : ''
                  }`}
                >
                  {musicConfig.artworkUrl ? (
                    <img src={musicConfig.artworkUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <Music2 className="w-3.5 h-3.5 text-[#25f4ee]" />
                  )}
                </div>
              </div>

              {/* Left Caption & Sound Ticker */}
              <div className="absolute left-3 right-14 bottom-4 z-20 text-left pointer-events-none">
                <div className="flex items-center gap-1.5">
                  <p className="text-[12.5px] font-bold text-white drop-shadow">{displayHandle}</p>
                  {mediaType === 'images' && imageMode === 'photo_carousel' && (
                    <span className="px-1.5 py-0.2 rounded bg-white/20 text-[9px] font-bold text-white">Photo</span>
                  )}
                </div>
                {mediaType === 'images' && imageMode === 'photo_carousel' && photoTitle && (
                  <p className="text-[11.5px] font-bold text-white mt-0.5 line-clamp-1">{photoTitle}</p>
                )}
                <p className="text-[11px] text-white/90 mt-1 line-clamp-2 leading-relaxed whitespace-pre-line">
                  {caption || 'Caption bán hàng của bạn sẽ hiển thị tại đây...'}
                </p>
                {hashtags && (
                  <p className="text-[11px] font-semibold text-[#25f4ee] mt-0.5 line-clamp-2">{hashtags}</p>
                )}
                <div className="flex items-center gap-1.5 mt-2 text-[10.5px] text-white/90">
                  <Music2 className="w-3 h-3 shrink-0 text-[#fe2c55]" />
                  <span className="truncate">{soundLabel}</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {audioSrc && <audio ref={audioRef} src={audioSrc} onEnded={() => setAudioPlaying(false)} />}
    </div>
  );
};
