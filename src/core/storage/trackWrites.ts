import type { StoredTrackRow } from './offlineRows';
import { chunks, placeholders, type SqlDatabase } from './sql';

const TRACK_BATCH = 40;

/**
 * Shared `tracks` upsert used by the offline and queue repositories. Batches
 * stay below SQLite's 999-bind limit (20 columns × 40 rows).
 */
export async function writeTrackRows(
  db: SqlDatabase,
  rows: readonly StoredTrackRow[],
  mode: 'upsert' | 'ignore',
): Promise<void> {
  if (rows.length === 0) return;
  const conflict =
    mode === 'ignore'
      ? 'ON CONFLICT(track_id) DO NOTHING'
      : `ON CONFLICT(track_id) DO UPDATE SET
           title = excluded.title,
           artist = excluded.artist,
           artist_id = excluded.artist_id,
           album = excluded.album,
           album_id = excluded.album_id,
           cover_art = excluded.cover_art,
           duration = excluded.duration,
           track_number = excluded.track_number,
           disc_number = excluded.disc_number,
           year = excluded.year,
           genre = excluded.genre,
           bit_rate = excluded.bit_rate,
           suffix = excluded.suffix,
           content_type = excluded.content_type,
           size = excluded.size,
           starred = excluded.starred,
           payload_json = excluded.payload_json,
           search_text = excluded.search_text,
           updated_at = excluded.updated_at`;

  for (const batch of chunks(rows, TRACK_BATCH)) {
    const values = batch.flatMap((row) => [
      row.track_id,
      row.title,
      row.artist,
      row.artist_id,
      row.album,
      row.album_id,
      row.cover_art,
      row.duration,
      row.track_number,
      row.disc_number,
      row.year,
      row.genre,
      row.bit_rate,
      row.suffix,
      row.content_type,
      row.size,
      row.starred,
      row.payload_json,
      row.search_text,
      row.updated_at,
    ]);
    await db.runAsync(
      `${mode === 'ignore' ? 'INSERT OR IGNORE' : 'INSERT'} INTO tracks
        (track_id, title, artist, artist_id, album, album_id, cover_art,
         duration, track_number, disc_number, year, genre, bit_rate, suffix,
         content_type, size, starred, payload_json, search_text, updated_at)
       VALUES ${placeholders(20, batch.length)}
       ${conflict}`,
      values,
    );
  }
}
