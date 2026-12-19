import type { Track } from '../models';
import type { QueueState, RepeatMode } from '../queue/reducer';
import {
  trackFromRow,
  trackRowFromTrack,
  type StoredTrackRow,
} from './offlineRows';
import { placeholders, type SqlDatabase, type SqlValue } from './sql';
import { writeTrackRows } from './trackWrites';

export interface PersistedQueue {
  state: QueueState;
  volume: number;
}

export interface QueueRepository {
  load(): Promise<PersistedQueue | null>;
  /** Write the changed queue sections and the compact transport state. */
  save(previous: QueueState, next: QueueState, volume: number): Promise<void>;
}

type SectionName = 'queue' | 'up_next' | 'original';

const ITEM_BATCH = 300;
const EMPTY_TRACKS: Track[] = [];

function sameOrder(before: readonly Track[], after: readonly Track[]): boolean {
  if (before.length !== after.length) return false;
  for (let index = 0; index < before.length; index += 1) {
    if (before[index]?.id !== after[index]?.id) return false;
  }
  return true;
}

function changedTrackRows(
  previous: QueueState,
  sections: readonly Track[][],
): StoredTrackRow[] {
  const before = new Map<string, Track>();
  for (const list of [
    previous.queue,
    previous.upNext,
    previous.originalQueue ?? EMPTY_TRACKS,
  ]) {
    for (const track of list) before.set(track.id, track);
  }

  const seen = new Set<string>();
  const rows: StoredTrackRow[] = [];
  const updatedAt = Date.now();
  for (const section of sections) {
    for (const track of section) {
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      // Reorders keep the same Track objects; only new or patched metadata
      // needs a row upsert.
      if (before.get(track.id) === track) continue;
      rows.push(trackRowFromTrack(track, updatedAt));
    }
  }
  return rows;
}

async function replaceSection(
  db: SqlDatabase,
  section: SectionName,
  tracks: readonly Track[],
): Promise<void> {
  await db.runAsync('DELETE FROM queue_items WHERE section = ?', [section]);
  for (let start = 0; start < tracks.length; start += ITEM_BATCH) {
    const batch = tracks.slice(start, start + ITEM_BATCH);
    const values = batch.flatMap((track, index) => [
      section,
      start + index,
      track.id,
    ]);
    await db.runAsync(
      `INSERT INTO queue_items (section, position, track_id)
       VALUES ${placeholders(3, batch.length)}`,
      values,
    );
  }
}

function repeatMode(value: unknown): RepeatMode {
  return value === 'all' || value === 'one' ? value : 'off';
}

export function createSqlQueueRepository(db: SqlDatabase): QueueRepository {
  return {
    async load() {
      const stateRow = await db.getFirstAsync<{
        active_index: number;
        repeat: string;
        shuffle: number;
        volume: number;
      }>(
        `SELECT active_index, repeat, shuffle, volume
           FROM queue_state WHERE id = 1`,
      );
      if (!stateRow) return null;

      const rows = await db.getAllAsync<StoredTrackRow & {
        section: SectionName;
        position: number;
      }>(
        `SELECT q.section, q.position, t.track_id, t.title, t.artist, t.artist_id,
                t.album, t.album_id, t.cover_art, t.duration, t.track_number,
                t.disc_number, t.year, t.genre, t.bit_rate, t.suffix,
                t.content_type, t.size, t.starred, t.payload_json, t.search_text,
                t.updated_at
           FROM queue_items q
           JOIN tracks t ON t.track_id = q.track_id
          ORDER BY q.section, q.position`,
      );

      const queue: Track[] = [];
      const upNext: Track[] = [];
      const original: Track[] = [];
      for (const row of rows) {
        const track = trackFromRow(row);
        if (row.section === 'queue') queue.push(track);
        else if (row.section === 'up_next') upNext.push(track);
        else original.push(track);
      }

      return {
        state: {
          queue,
          index: stateRow.active_index,
          upNext,
          originalQueue: original.length > 0 ? original : null,
          repeat: repeatMode(stateRow.repeat),
          shuffle: stateRow.shuffle !== 0,
        },
        volume: Number.isFinite(stateRow.volume)
          ? Math.max(0, Math.min(1, stateRow.volume))
          : 1,
      };
    },

    async save(previous, next, volume) {
      const sections: { name: SectionName; before: Track[]; after: Track[] }[] = [
        { name: 'queue', before: previous.queue, after: next.queue },
        { name: 'up_next', before: previous.upNext, after: next.upNext },
        {
          name: 'original',
          before: previous.originalQueue ?? EMPTY_TRACKS,
          after: next.originalQueue ?? EMPTY_TRACKS,
        },
      ];
      const changed = sections.filter((section) => section.before !== section.after);
      if (changed.length === 0) {
        // Volume or transport state only; no track rows or membership changed.
      }

      await db.withTransactionAsync(async () => {
        await writeTrackRows(
          db,
          changedTrackRows(previous, changed.map((section) => section.after)),
          'upsert',
        );

        for (const section of changed) {
          if (sameOrder(section.before, section.after)) continue;
          await replaceSection(db, section.name, section.after);
        }

        // Drop queue-only metadata that no longer has a reference. Downloaded
        // and collection tracks stay untouched.
        await db.runAsync(
          `DELETE FROM tracks
            WHERE NOT EXISTS (
              SELECT 1 FROM downloads WHERE downloads.track_id = tracks.track_id
            )
              AND NOT EXISTS (
                SELECT 1 FROM download_collection_tracks
                 WHERE download_collection_tracks.track_id = tracks.track_id
              )
              AND NOT EXISTS (
                SELECT 1 FROM queue_items WHERE queue_items.track_id = tracks.track_id
              )`,
        );

        await db.runAsync(
          `INSERT INTO queue_state
            (id, active_index, repeat, shuffle, volume, updated_at)
           VALUES (1, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             active_index = excluded.active_index,
             repeat = excluded.repeat,
             shuffle = excluded.shuffle,
             volume = excluded.volume,
             updated_at = excluded.updated_at`,
          [
            next.index,
            next.repeat,
            next.shuffle ? 1 : 0,
            Math.max(0, Math.min(1, volume)),
            Date.now(),
          ] satisfies SqlValue[],
        );
      });
    },
  };
}
