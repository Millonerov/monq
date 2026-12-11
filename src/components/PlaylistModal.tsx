import React, { useEffect, useState } from 'react';
import { Check, Globe, ImagePlus, Loader2, Lock, X } from 'lucide-react';
import {
  ACCENT_THEMES,
  AccentPreset,
  Playlist,
  Track,
  VALIDATION_LIMITS,
} from '../types';
import { compressImageFileToDataUrl, parseJsonSafe } from '../utils/api';

interface PlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingPlaylist: Playlist | null;
  availableTracks: Track[];
  accentPreset: AccentPreset;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onSavePlaylist: (
    data: {
      title: string;
      description: string;
      coverUrl: string;
      primaryGenre: string;
      isPublic: boolean;
      trackIds: string[];
    },
    existingId?: string
  ) => Promise<void>;
}

export function PlaylistModal({
  isOpen,
  onClose,
  editingPlaylist,
  availableTracks,
  accentPreset,
  isAuthenticated,
  onRequireAuth,
  onSavePlaylist,
}: PlaylistModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [coverUrl, setCoverUrl] = useState<string>('');
  const [isPublic, setIsPublic] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (editingPlaylist) {
      setTitle(editingPlaylist.title);
      setDescription(editingPlaylist.description);
      setCoverUrl(editingPlaylist.coverUrl);
      setIsPublic(editingPlaylist.isPublic);
      setSelectedIds(editingPlaylist.trackIds);
    } else {
      setTitle('');
      setDescription('');
      setCoverUrl('');
      setIsPublic(true);
      setSelectedIds([]);
    }
    setError('');
  }, [editingPlaylist, isOpen]);

  if (!isOpen) return null;
  const accent = ACCENT_THEMES[accentPreset];

  const toggleTrack = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : prev.length < 100 ? [...prev, id] : prev
    );
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('image', file);
      const resp = await fetch('/api/upload-image', { method: 'POST', body: formData });
      const parsed = await parseJsonSafe<{ imageUrl?: string }>(resp, 'Ошибка загрузки картинки');
      if (parsed.ok && parsed.data?.imageUrl) {
        setCoverUrl(parsed.data.imageUrl);
      } else {
        setCoverUrl(await compressImageFileToDataUrl(file));
      }
    } catch (err) {
      try {
        setCoverUrl(await compressImageFileToDataUrl(file));
      } catch {
        setError(err instanceof Error ? err.message : 'Ошибка загрузки');
      }
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    if (!coverUrl.trim()) {
      setError('Загрузите свою обложку для плейлиста — без обложки сохранить нельзя');
      return;
    }
    if (!title.trim()) {
      setError('Введите название плейлиста');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSavePlaylist(
        {
          title: title.trim().slice(0, VALIDATION_LIMITS.PLAYLIST_TITLE_MAX),
          description: description.trim().slice(0, VALIDATION_LIMITS.PLAYLIST_DESC_MAX),
          coverUrl,
          primaryGenre: editingPlaylist?.primaryGenre || 'Авторский',
          isPublic,
          trackIds: selectedIds,
        },
        editingPlaylist?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить плейлист');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-black sm:bg-black/80 sm:backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] sm:max-w-xl bg-black border-0 sm:border sm:border-white/10 rounded-none sm:rounded-2xl flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-4 sm:px-6 py-4 border-b border-white/10 bg-black">
          <h2 className="text-lg font-normal text-zinc-100">
            {editingPlaylist ? 'Редактировать плейлист' : 'Новый плейлист'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {/* Custom Cover Upload Only (No stock presets) */}
          <div className="flex items-center gap-4">
            <label className="relative w-24 h-24 rounded-xl overflow-hidden bg-[#0a0a0a] border border-dashed border-white/20 hover:border-white/40 shrink-0 cursor-pointer flex items-center justify-center transition-colors">
              <input type="file" accept="image/*" onChange={handleCoverUpload} className="sr-only" />
              {coverUrl ? (
                <img src={coverUrl} alt="Обложка плейлиста" className="w-full h-full object-cover" />
              ) : (
                <div className="flex flex-col items-center gap-1 text-zinc-400">
                  <ImagePlus className="w-5 h-5" />
                  <span className="text-[10px]">Обложка</span>
                </div>
              )}
            </label>
            <div className="flex-1 space-y-2">
              <p className="text-xs font-medium text-zinc-300">Своя обложка плейлиста (обязательно)</p>
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-zinc-100 cursor-pointer transition-colors">
                <input type="file" accept="image/*" onChange={handleCoverUpload} className="sr-only" />
                {uploadingCover ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Загружаем...
                  </>
                ) : (
                  'Выбрать картинку'
                )}
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Название плейлиста</label>
            <input
              type="text"
              value={title}
              maxLength={VALIDATION_LIMITS.PLAYLIST_TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например: Мой ночной сет"
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Описание</label>
            <textarea
              rows={2}
              value={description}
              maxLength={VALIDATION_LIMITS.PLAYLIST_DESC_MAX}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Опишите вайб подборки для слушателей Monq..."
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-zinc-100 focus:outline-none focus:border-sky-400 resize-none"
            />
          </div>

          {/* Public (Donations Enabled) vs Private (Only For Me) Switch */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setIsPublic(true)}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-medium transition-colors ${
                isPublic
                  ? 'border-sky-400/60 bg-sky-400/10 text-sky-300'
                  : 'border-white/10 bg-[#0a0a0a] text-zinc-400'
              }`}
            >
              <Globe className="w-4 h-4 shrink-0" />
              Для всех · с донатами
            </button>
            <button
              type="button"
              onClick={() => setIsPublic(false)}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-medium transition-colors ${
                !isPublic
                  ? 'border-zinc-400 bg-zinc-800 text-zinc-100'
                  : 'border-white/10 bg-[#0a0a0a] text-zinc-400'
              }`}
            >
              <Lock className="w-4 h-4 shrink-0" />
              Закрытый · только для меня
            </button>
          </div>

          {/* Track Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">
                Выберите треки ({selectedIds.length})
              </span>
            </div>
            {availableTracks.length === 0 ? (
              <p className="text-xs text-zinc-500 p-3.5 rounded-xl bg-[#0a0a0a] border border-white/10">
                Пока нет треков — сначала загрузите трек или импортируйте по ссылке.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-zinc-800/70 border border-white/10 rounded-xl bg-[#0a0a0a]">
                {availableTracks.map((track) => {
                  const checked = selectedIds.includes(track.id);
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => toggleTrack(track.id)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-white/[0.05] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          className="w-9 h-9 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-zinc-100 truncate">{track.title}</p>
                          <p className="text-xs text-zinc-400 truncate">{track.artist}</p>
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 ml-3 ${
                          checked ? 'bg-sky-400 border-sky-400 text-zinc-950' : 'border-zinc-600'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-sm font-medium text-zinc-400 hover:text-zinc-200"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-60 ${accent.button}`}
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {isPublic ? 'Опубликовать плейлист' : 'Сохранить плейлист'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
