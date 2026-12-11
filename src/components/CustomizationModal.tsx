import React, { useEffect, useState } from 'react';
import { Loader2, Trash2, Upload, X } from 'lucide-react';
import {
  ACCENT_THEMES,
  AccentPreset,
  UserProfile,
  VALIDATION_LIMITS,
  WALLPAPER_PRESETS,
} from '../types';
import { compressImageFileToDataUrl, parseJsonSafe } from '../utils/api';

interface CustomizationModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  localWallpaper: string;
  localSavedWallpapers: string[];
  localBlur: number;
  localDim: number;
  localAccent: AccentPreset;
  onSaveCustomization: (updates: {
    customWallpaperUrl: string;
    savedWallpapers?: string[];
    wallpaperBlur: number;
    wallpaperDim: number;
    accentPreset: AccentPreset;
    displayName?: string;
    avatarUrl?: string;
  }) => Promise<void>;
}

export function CustomizationModal({
  isOpen,
  onClose,
  profile,
  localWallpaper,
  localSavedWallpapers,
  localBlur,
  localDim,
  localAccent,
  onSaveCustomization,
}: CustomizationModalProps) {
  const [wallpaperUrl, setWallpaperUrl] = useState(localWallpaper);
  const [galleryWallpapers, setGalleryWallpapers] = useState<string[]>(localSavedWallpapers);
  const [blur, setBlur] = useState(localBlur);
  const [dim, setDim] = useState(localDim);
  const [accentPreset, setAccentPreset] = useState<AccentPreset>(localAccent);
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatarUrl || '');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setWallpaperUrl(profile?.customWallpaperUrl ?? localWallpaper);
    setGalleryWallpapers(profile?.savedWallpapers ?? localSavedWallpapers);
    setBlur(profile?.wallpaperBlur ?? localBlur);
    setDim(profile?.wallpaperDim ?? localDim);
    setAccentPreset(profile?.accentPreset ?? localAccent);
    setDisplayName(profile?.displayName || '');
    setAvatarUrl(profile?.avatarUrl || '');
  }, [profile, localWallpaper, localSavedWallpapers, localBlur, localDim, localAccent, isOpen]);

  if (!isOpen) return null;
  const accent = ACCENT_THEMES[accentPreset];

  const handleUploadImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'wallpaper' | 'avatar'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('image', file);
      const resp = await fetch('/api/upload-image', { method: 'POST', body: formData });
      const parsed = await parseJsonSafe<{ imageUrl?: string }>(resp, 'Ошибка загрузки изображения');
      const finalUrl =
        parsed.ok && parsed.data?.imageUrl
          ? String(parsed.data.imageUrl)
          : await compressImageFileToDataUrl(file, 1280, 0.82);

      if (target === 'wallpaper') {
        setWallpaperUrl(finalUrl);
        if (finalUrl) {
          setGalleryWallpapers((prev) =>
            [finalUrl, ...prev.filter((u) => u !== finalUrl)].slice(0, 20)
          );
        }
      } else {
        setAvatarUrl(finalUrl);
      }
    } catch (err) {
      try {
        const finalUrl = await compressImageFileToDataUrl(file, 1280, 0.82);
        if (target === 'wallpaper') {
          setWallpaperUrl(finalUrl);
          setGalleryWallpapers((prev) =>
            [finalUrl, ...prev.filter((u) => u !== finalUrl)].slice(0, 20)
          );
        } else {
          setAvatarUrl(finalUrl);
        }
      } catch {
        setError(err instanceof Error ? err.message : 'Ошибка загрузки');
      }
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveGalleryItem = (url: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setGalleryWallpapers((prev) => prev.filter((item) => item !== url));
    if (wallpaperUrl === url) {
      setWallpaperUrl('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSaveCustomization({
        customWallpaperUrl: wallpaperUrl,
        savedWallpapers: galleryWallpapers,
        wallpaperBlur: blur,
        wallpaperDim: dim,
        accentPreset,
        ...(displayName.trim()
          ? { displayName: displayName.trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX) }
          : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить оформление');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/95 backdrop-blur-md">
          <h2 className="text-lg font-semibold text-zinc-100">Кастомизация Monq</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Wallpapers: Pure Obsidian + User's Own Uploaded Wallpaper Gallery */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">Обои приложения</span>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleUploadImage(e, 'wallpaper')}
                  className="sr-only"
                />
                {uploading ? 'Загрузка...' : 'Загрузить свои обои'}
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {WALLPAPER_PRESETS.map((wp) => {
                const selected = wallpaperUrl === wp.url;
                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => setWallpaperUrl(wp.url)}
                    className={`group text-left rounded-xl overflow-hidden border-2 transition-all ${
                      selected ? 'border-sky-400' : 'border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="h-16 bg-black" />
                    <div className="px-2 py-1.5 bg-zinc-900 text-[11px] font-medium text-zinc-200 truncate">
                      {wp.label}
                    </div>
                  </button>
                );
              })}

              {galleryWallpapers.map((url, idx) => {
                const selected = wallpaperUrl === url;
                return (
                  <div
                    key={url}
                    onClick={() => setWallpaperUrl(url)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setWallpaperUrl(url);
                    }}
                    className={`relative group text-left rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                      selected ? 'border-sky-400' : 'border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="h-16 bg-black">
                      <img src={url} alt={`Мои обои ${idx + 1}`} className="w-full h-full object-cover" />
                    </div>
                    <div className="px-2 py-1.5 bg-zinc-900 text-[11px] font-medium text-zinc-200 truncate">
                      Мои #{idx + 1}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleRemoveGalleryItem(url, e)}
                      aria-label="Удалить из галереи"
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 text-zinc-300 hover:text-rose-400 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Blur & Dim */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs text-zinc-400 mb-1.5">
                <span>Размытие фона</span>
                <span className="font-mono-nums">{blur}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={32}
                value={blur}
                onChange={(e) => setBlur(Number(e.target.value))}
                className="monq-range w-full h-1 bg-zinc-800 rounded-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs text-zinc-400 mb-1.5">
                <span>Затемнение</span>
                <span className="font-mono-nums">{dim}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={95}
                value={dim}
                onChange={(e) => setDim(Number(e.target.value))}
                className="monq-range w-full h-1 bg-zinc-800 rounded-full"
              />
            </div>
          </div>

          {/* Accent Color */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-zinc-400">Акцент интерфейса</span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(Object.keys(ACCENT_THEMES) as AccentPreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAccentPreset(key)}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                    accentPreset === key
                      ? 'border-zinc-200 bg-zinc-800 text-zinc-100'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${ACCENT_THEMES[key].bar}`} />
                  {ACCENT_THEMES[key].label}
                </button>
              ))}
            </div>
          </div>

          {/* Profile Appearance */}
          {profile && (
            <div className="pt-3 border-t border-zinc-800 space-y-3">
              <span className="block text-xs font-medium text-zinc-400">Профиль автора</span>
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-800 border border-zinc-700 shrink-0">
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="Аватар" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-sm font-bold text-zinc-300">
                      {(displayName || 'M')[0]?.toUpperCase()}
                    </div>
                  )}
                </div>
                <input
                  type="text"
                  value={displayName}
                  maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Отображаемое имя"
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-sm text-zinc-100 focus:outline-none focus:border-sky-400"
                />
                <label className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer shrink-0">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleUploadImage(e, 'avatar')}
                    className="sr-only"
                  />
                  Аватар
                </label>
              </div>
            </div>
          )}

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
              Применить стиль
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
