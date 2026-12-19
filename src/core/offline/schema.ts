import * as v from 'valibot';
import type { OfflineCollection, OfflineCover, OfflineIndex, OfflinePersisted, OfflineTrack } from './index';
import { TrackSchema } from '../subsonic/schemas';

const OfflineTrackSchema = v.object({
  track: TrackSchema,
  fileUri: v.string(),
  size: v.number(),
  extension: v.string(),
  downloadedAt: v.number(),
});

const OfflineCollectionSchema = v.object({
  id: v.string(),
  type: v.picklist(['album', 'playlist']),
  name: v.string(),
  trackIds: v.array(v.string()),
  coverArt: v.optional(v.string()),
  downloadedAt: v.number(),
});

const OfflineCoverSchema = v.object({
  fileUri: v.string(),
  size: v.number(),
  downloadedAt: v.number(),
});

const OfflineIndexSchema = v.object({
  version: v.optional(v.literal(1)),
  tracks: v.record(v.string(), OfflineTrackSchema),
  collections: v.record(v.string(), OfflineCollectionSchema),
  covers: v.record(v.string(), OfflineCoverSchema),
});

const OfflinePersistedSchema = v.object({
  state: v.object({
    index: OfflineIndexSchema,
    offlineMode: v.boolean(),
  }),
  version: v.optional(v.number()),
});

const DirectPersistedSchema = v.object({
  index: OfflineIndexSchema,
  offlineMode: v.boolean(),
});

function normaliseTrack(entry: v.InferOutput<typeof OfflineTrackSchema>): OfflineTrack {
  return {
    ...entry,
    track: {
      ...entry.track,
      title: entry.track.title ?? entry.track.name ?? entry.track.id,
    },
  };
}

function normaliseIndex(
  index: v.InferOutput<typeof OfflineIndexSchema>,
): OfflineIndex {
  const tracks: Record<string, OfflineTrack> = {};
  for (const [trackId, entry] of Object.entries(index.tracks)) {
    tracks[trackId] = normaliseTrack(entry);
  }
  const collections: Record<string, OfflineCollection> = {};
  for (const [collectionId, collection] of Object.entries(index.collections)) {
    collections[collectionId] = collection;
  }
  const covers: Record<string, OfflineCover> = {};
  for (const [coverArt, cover] of Object.entries(index.covers)) {
    covers[coverArt] = cover;
  }
  return { version: 1, tracks, collections, covers };
}

/**
 * Validates the legacy `laila.offline` payload before a one-time SQLite
 * migration. Unknown fields are ignored; a malformed payload returns null and
 * keeps the legacy JSON untouched for the next attempt.
 */
export function parseOfflinePersisted(value: unknown): OfflinePersisted | null {
  const wrapped = v.safeParse(OfflinePersistedSchema, value);
  if (wrapped.success) {
    return {
      index: normaliseIndex(wrapped.output.state.index),
      offlineMode: wrapped.output.state.offlineMode,
    };
  }
  const direct = v.safeParse(DirectPersistedSchema, value);
  if (direct.success) {
    return {
      index: normaliseIndex(direct.output.index),
      offlineMode: direct.output.offlineMode,
    };
  }
  return null;
}
