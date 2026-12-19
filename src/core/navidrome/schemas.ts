import * as v from 'valibot';

const nullableString = v.optional(v.nullable(v.string()));
const nullableNumber = v.optional(v.nullable(v.number()));

/**
 * Native API rows are not covered by the Subsonic schemas. Keep the boundary
 * strict for identity/timestamps, lenient for optional metadata: Navidrome
 * versions differ in which nullable fields they emit.
 */
export const NativeScrobbleSchema = v.object({
  id: v.number(),
  mediaFileId: v.string(),
  /** Unix seconds, as stored by Navidrome's `scrobbles` table. */
  submissionTime: v.number(),
});

export type NativeScrobble = v.InferOutput<typeof NativeScrobbleSchema>;

export const NativeSongSchema = v.object({
  id: v.string(),
  title: nullableString,
  artist: nullableString,
  artistId: nullableString,
  album: nullableString,
  albumId: nullableString,
  duration: nullableNumber,
  genre: nullableString,
  year: nullableNumber,
  hasCoverArt: v.optional(v.nullable(v.boolean())),
});

export type NativeSong = v.InferOutput<typeof NativeSongSchema>;
