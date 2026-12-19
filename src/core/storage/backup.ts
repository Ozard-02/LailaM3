import type { SqlDatabase } from './sql';
import {
  markDatabaseBackup,
  readStorageHealth,
} from './health';
import { readSchemaVersion } from './offlineRepository';

/** A routine snapshot is due once a week. */
export const ROUTINE_BACKUP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export interface RoutineBackupSlot {
  /** `file://` URI, as expo-file-system exposes it. */
  uri: string;
  /** Plain path, as `VACUUM INTO` requires. */
  path: string;
}

export interface RoutineBackupFiles {
  exists(uri: string): boolean;
  remove(uri: string): void | Promise<void>;
}

/**
 * Two alternating slots. The pre-migration snapshot uses its own `-backup`
 * suffix and is deliberately not part of this rotation: it is the only copy
 * from before a schema upgrade.
 */
export function routineBackupSlots(databaseUri: string): [RoutineBackupSlot, RoutineBackupSlot] {
  const path = databaseUri.startsWith('file://')
    ? decodeURIComponent(databaseUri.slice('file://'.length))
    : databaseUri;
  return [
    { uri: `${databaseUri}-backup-1`, path: `${path}-backup-1` },
    { uri: `${databaseUri}-backup-2`, path: `${path}-backup-2` },
  ];
}

export function shouldRunRoutineBackup(
  lastBackupAt: number | null,
  now = Date.now(),
): boolean {
  if (lastBackupAt === null) return true;
  if (!Number.isFinite(lastBackupAt) || lastBackupAt <= 0) return true;
  return now - lastBackupAt >= ROUTINE_BACKUP_INTERVAL_MS;
}

/**
 * Write a routine snapshot into whichever slot is free. If both exist, the
 * second is replaced; the first stays. A failed `VACUUM INTO` can therefore
 * lose at most the older slot, never the newest backup.
 *
 * Returns false when no snapshot was due.
 */
export async function createRoutineBackup(
  db: SqlDatabase,
  databaseUri: string,
  files: RoutineBackupFiles,
  now = Date.now(),
): Promise<boolean> {
  const health = await readStorageHealth(db);
  if (!shouldRunRoutineBackup(health.lastBackupAt, now)) return false;

  const slots = routineBackupSlots(databaseUri);
  const target = files.exists(slots[0].uri) ? slots[1] : slots[0];

  if (files.exists(target.uri)) await files.remove(target.uri);

  await db.execAsync(`VACUUM INTO '${target.path.replace(/'/g, "''")}'`);
  await markDatabaseBackup(db, await readSchemaVersion(db), now);

  return true;
}
