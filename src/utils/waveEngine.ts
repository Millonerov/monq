import { Track, TrackLike, WaveSettings } from '../types';
import { isEligibleMusicTrack } from './trackFilter';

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

export interface ExtractedTasteSeeds {
  seedArtists: string[];
  seedGenres: string[];
  seedScIds: string[];
}

function extractScTrackId(track?: { id?: string; audioUrl?: string } | null): string {
  if (!track) return '';
  if (typeof track.audioUrl === 'string') {
    const m = track.audioUrl.match(/\/api\/stream-sc\/(\d{3,20})/);
    if (m?.[1]) return m[1];
  }
  if (typeof track.id === 'string') {
    const m = track.id.match(/^sc_(\d{3,20})$/);
    if (m?.[1]) return m[1];
  }
  return '';
}

export function normalizeArtistKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(feat\.?|ft\.?|featuring|with|prod\.?)\b.*$/i, '')
    .split(/\s*(?:,|&|\/|\bx\b|\+)\s*/i)[0]
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractTasteSeeds(
  allTracks: Track[],
  likes: TrackLike[],
  recentHistory: Track[],
  currentTrack: Track | null,
  preferredGenres: string[],
  skippedIds?: Set<string>
): ExtractedTasteSeeds {
  const artistWeight = new Map<string, number>();
  const genreWeight = new Map<string, number>();
  const scIdWeight = new Map<string, number>();
  const trackById = new Map(allTracks.map((t) => [t.id, t]));

  const addTrackSignal = (track: Track, weight: number) => {
    if (skippedIds?.has(track.id)) return;
    if (!isEligibleMusicTrack(track, true)) return;
    if (track.artist && track.artist !== 'Исполнитель' && track.artist !== 'Monq Import') {
      artistWeight.set(track.artist, (artistWeight.get(track.artist) || 0) + weight);
    }
    if (track.genre) {
      genreWeight.set(track.genre, (genreWeight.get(track.genre) || 0) + weight);
    }
    const scId = extractScTrackId(track);
    if (scId) {
      scIdWeight.set(scId, (scIdWeight.get(scId) || 0) + weight);
    }
  };

  for (const g of preferredGenres) {
    if (g) genreWeight.set(g, (genreWeight.get(g) || 0) + 2);
  }

  // Sort newest likes first so new likes after 10+ subtly nudge the wave
  const getLikeTimestamp = (val: unknown): number => {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (val && typeof val === 'object') {
      const obj = val as { toMillis?: () => number; seconds?: number };
      if (typeof obj.toMillis === 'function') return obj.toMillis();
      if (typeof obj.seconds === 'number') return obj.seconds * 1000;
    }
    return 0;
  };
  const sortedLikes = [...likes].sort(
    (a, b) => getLikeTimestamp(b.createdAt) - getLikeTimestamp(a.createdAt)
  );
  sortedLikes.forEach((like, idx) => {
    const recencyBoost =
      idx === 0 ? 4.5 : idx === 1 ? 3.0 : idx === 2 ? 2.0 : idx < 5 ? 1.0 : 0;

    if (like.artist && like.artist !== 'Исполнитель' && like.artist !== 'SoundCloud Artist') {
      artistWeight.set(like.artist, (artistWeight.get(like.artist) || 0) + 5 + recencyBoost);
    }
    if (like.genre) {
      genreWeight.set(like.genre, (genreWeight.get(like.genre) || 0) + 4 + recencyBoost * 0.7);
    }
    const directSc = like.trackId?.match(/^sc_(\d{3,20})$/)?.[1] || '';
    if (directSc) {
      scIdWeight.set(directSc, (scIdWeight.get(directSc) || 0) + 5 + recencyBoost * 1.15);
    }
    const tr = trackById.get(like.trackId) || like.trackSnapshot;
    if (tr) {
      const scId = extractScTrackId(tr);
      if (scId) scIdWeight.set(scId, (scIdWeight.get(scId) || 0) + 5 + recencyBoost * 1.15);
    }
  });

  if (likes.length < 10) {
    if (currentTrack) {
      addTrackSignal(currentTrack, 2.5);
    }
    recentHistory.forEach((tr, idx) => {
      addTrackSignal(tr, Math.max(1, 2 - idx * 0.25));
    });
  } else if (currentTrack && !skippedIds?.has(currentTrack.id)) {
    const scId = extractScTrackId(currentTrack);
    if (scId) scIdWeight.set(scId, (scIdWeight.get(scId) || 0) + 1.5);
  }

  const seedArtists = Array.from(artistWeight.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([a]) => a);

  const seedGenres = Array.from(genreWeight.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([g]) => g);

  const seedScIds = Array.from(scIdWeight.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id]) => id);

  return { seedArtists, seedGenres, seedScIds };
}

export function buildPersonalWaveQueue(
  allTracks: Track[],
  likes: TrackLike[],
  preferredGenres: string[],
  settings: WaveSettings,
  currentTrackId?: string,
  skippedIds?: Set<string>
): Track[] {
  const genreScores = new Map<string, number>();
  const moodScores = new Map<string, number>();
  const artistScores = new Map<string, number>();
  const likedIds = new Set<string>();
  const likedArtists = new Set<string>();
  const poolMap = new Map<string, Track>();

  for (const t of allTracks) {
    if (t?.id) poolMap.set(t.id, t);
  }

  for (const g of preferredGenres) {
    genreScores.set(g, (genreScores.get(g) || 0) + 2);
  }

  const getLikeTimestamp = (val: unknown): number => {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (val && typeof val === 'object') {
      const obj = val as { toMillis?: () => number; seconds?: number };
      if (typeof obj.toMillis === 'function') return obj.toMillis();
      if (typeof obj.seconds === 'number') return obj.seconds * 1000;
    }
    return 0;
  };
  const sortedLikes = [...likes].sort(
    (a, b) => getLikeTimestamp(b.createdAt) - getLikeTimestamp(a.createdAt)
  );
  sortedLikes.forEach((like, idx) => {
    const recencyBoost = idx === 0 ? 3.5 : idx === 1 ? 2.2 : idx < 4 ? 1.0 : 0;
    likedIds.add(like.trackId);
    const aKey = normalizeArtistKey(like.artist || '');
    if (aKey) likedArtists.add(aKey);
    if (like.trackSnapshot && like.trackSnapshot.id && !poolMap.has(like.trackSnapshot.id)) {
      poolMap.set(like.trackSnapshot.id, like.trackSnapshot);
    }
    genreScores.set(like.genre, (genreScores.get(like.genre) || 0) + 4 + recencyBoost * 0.7);
    moodScores.set(like.mood, (moodScores.get(like.mood) || 0) + 2.5 + recencyBoost * 0.5);
    artistScores.set(like.artist, (artistScores.get(like.artist) || 0) + 3 + recencyBoost);

    const related = RELATED_GENRES[like.genre] || [];
    for (const rel of related) {
      genreScores.set(rel, (genreScores.get(rel) || 0) + 1.5 + recencyBoost * 0.35);
    }
  });

  const scored = Array.from(poolMap.values())
    .filter(
      (t) =>
        t.audioUrl &&
        t.id !== currentTrackId &&
        !skippedIds?.has(t.id) &&
        isEligibleMusicTrack(t, true)
    )
    .map((track) => {
      let score = 1;

      const gScore = genreScores.get(track.genre) || 0;
      const mScore = moodScores.get(track.mood) || 0;
      const aScore = artistScores.get(track.artist) || 0;
      const aKey = normalizeArtistKey(track.artist);
      const isKnownArtist = Boolean(aKey && likedArtists.has(aKey));

      if (settings.discovery === 'discovery') {
        score += gScore * 2.0 + mScore - (isKnownArtist ? 14 : 0);
      } else if (settings.discovery === 'balanced') {
        score += gScore * 1.9 + mScore + aScore * 0.4;
      } else {
        score += gScore * 1.6 + mScore + aScore;
      }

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
        score += isLiked ? -18 : 8;
      } else {
        score += isLiked ? 1 : 4;
      }

      const jitter = ((track.title.length * 7 + track.bpm) % 10) * 0.18;
      return { track, aKey, score: score + jitter };
    });

  scored.sort((a, b) => b.score - a.score);

  // Enforce strict per-artist diversity in local fallback queue
  const maxPerArtist = settings.discovery === 'familiar' ? 2 : 1;
  const counts = new Map<string, number>();
  const diversified: Track[] = [];
  for (const item of scored) {
    const key = item.aKey || item.track.artist.toLowerCase();
    const prev = counts.get(key) || 0;
    if (prev < maxPerArtist) {
      counts.set(key, prev + 1);
      diversified.push(item.track);
    }
  }
  return diversified;
}

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
