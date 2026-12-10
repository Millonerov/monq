import { Track, TrackLike, WaveSettings } from '../types';

const RELATED_GENRES: Record<string, string[]> = {
  Phonk: ['Hip-Hop', 'Electronic'],
  'Hip-Hop': ['Phonk', 'Lo-Fi'],
  Synthwave: ['Electronic', 'Deep House'],
  Electronic: ['Synthwave', 'Deep House', 'Phonk'],
  'Deep House': ['Electronic', 'Synthwave'],
  Ambient: ['Lo-Fi', 'Indie'],
  'Lo-Fi': ['Ambient', 'Hip-Hop', 'Indie'],
  Indie: ['Ambient', 'Lo-Fi'],
};

export function buildPersonalWaveQueue(
  allTracks: Track[],
  likes: TrackLike[],
  preferredGenres: string[],
  settings: WaveSettings,
  currentTrackId?: string
): Track[] {
  const genreScores = new Map<string, number>();
  const moodScores = new Map<string, number>();
  const artistScores = new Map<string, number>();
  const likedIds = new Set<string>();

  for (const g of preferredGenres) {
    genreScores.set(g, (genreScores.get(g) || 0) + 2);
  }

  for (const like of likes) {
    likedIds.add(like.trackId);
    genreScores.set(like.genre, (genreScores.get(like.genre) || 0) + 4);
    moodScores.set(like.mood, (moodScores.get(like.mood) || 0) + 2.5);
    artistScores.set(like.artist, (artistScores.get(like.artist) || 0) + 3);

    const related = RELATED_GENRES[like.genre] || [];
    for (const rel of related) {
      genreScores.set(rel, (genreScores.get(rel) || 0) + 1.5);
    }
  }

  const scored = allTracks
    .filter((t) => t.audioUrl && t.id !== currentTrackId)
    .map((track) => {
      let score = 1;

      const gScore = genreScores.get(track.genre) || 0;
      const mScore = moodScores.get(track.mood) || 0;
      const aScore = artistScores.get(track.artist) || 0;

      score += gScore * 1.8 + mScore + aScore;

      if (settings.mood !== 'Все') {
        score += track.mood === settings.mood ? 14 : -4;
      }

      if (settings.genreFocus !== 'Все') {
        if (track.genre === settings.genreFocus) {
          score += 14;
        } else if ((RELATED_GENRES[settings.genreFocus] || []).includes(track.genre)) {
          score += 5;
        } else {
          score -= 3;
        }
      }

      const isLiked = likedIds.has(track.id);
      if (settings.discovery === 'familiar') {
        score += isLiked ? 10 : 0;
      } else if (settings.discovery === 'discovery') {
        score += isLiked ? -6 : 7;
      } else {
        score += isLiked ? 2 : 3;
      }

      // Deterministic small variety jitter so queue refreshes organically
      const jitter = ((track.title.length * 7 + track.bpm) % 10) * 0.15;
      return { track, score: score + jitter };
    });

  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.track);
}

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
