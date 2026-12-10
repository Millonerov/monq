import { Check, Plus, X } from 'lucide-react';
import { ACCENT_THEMES, AccentPreset, Playlist, Track } from '../types';

interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  accentPreset: AccentPreset;
  onClose: () => void;
  onToggleTrackInPlaylist: (playlist: Playlist, trackId: string) => Promise<void>;
  onCreateNewPlaylist: () => void;
}

export function AddToPlaylistModal({
  track,
  playlists,
  accentPreset,
  onClose,
  onToggleTrackInPlaylist,
  onCreateNewPlaylist,
}: AddToPlaylistModalProps) {
  if (!track) return null;
  const accent = ACCENT_THEMES[accentPreset];

  return (
    <div className="font-dela fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-black border border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="text-base font-semibold text-zinc-100 truncate pr-4">
            Добавить «{track.title}» в плейлист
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

        <div className="p-6 space-y-4">
          {playlists.length === 0 ? (
            <p className="text-sm text-zinc-400">
              У вас пока нет своих плейлистов. Создайте первый плейлист и опубликуйте его в Monq!
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {playlists.map((pl) => {
                const exists = pl.trackIds.includes(track.id);
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => onToggleTrackInPlaylist(pl, track.id)}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={pl.coverUrl}
                        alt={pl.title}
                        className="w-10 h-10 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-zinc-100 truncate">{pl.title}</p>
                        <p className="text-xs text-zinc-400">
                          {pl.trackIds.length} треков · {pl.isPublic ? 'Общий доступ' : 'Приватный'}
                        </p>
                      </div>
                    </div>
                    <div
                      className={`w-6 h-6 rounded-md flex items-center justify-center border shrink-0 ml-3 ${
                        exists ? 'bg-amber-500 border-amber-500 text-zinc-950' : 'border-zinc-600'
                      }`}
                    >
                      {exists && <Check className="w-4 h-4 stroke-[2.5]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onCreateNewPlaylist();
            }}
            className={`w-full py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 ${accent.button}`}
          >
            <Plus className="w-4 h-4" />
            Создать новый плейлист
          </button>
        </div>
      </div>
    </div>
  );
}
