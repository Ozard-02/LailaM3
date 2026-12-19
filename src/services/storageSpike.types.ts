export interface StorageSpikeResult {
  rows: number;
  totalMs: number;
  openMs: number;
  insertTracksMs: number;
  insertDownloadsMs: number;
  lookupLoadMs: number;
  pageMs: number;
  reconcileMs: number;
  queueLoadMs: number;
  queueWriteMs: number;
  exclusionsMs: number;
  ftsAvailable: boolean;
  ftsInsertMs: number;
  ftsQueryMs: number;
  vacuumMs: number;
  quickCheckMs: number;
  dbBytes: number;
  walBytes: number;
  backupBytes: number;
  error?: string;
}

