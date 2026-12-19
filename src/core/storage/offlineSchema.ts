export const OFFLINE_SCHEMA_VERSION = 7;

export const OFFLINE_PRAGMAS = `
  PRAGMA application_id = 0x4C41494C;
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA secure_delete = ON;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -8000;
  PRAGMA wal_autocheckpoint = 1000;
`;

export const OFFLINE_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tracks (
    track_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT,
    artist_id TEXT,
    album TEXT,
    album_id TEXT,
    cover_art TEXT,
    duration REAL,
    track_number INTEGER,
    disc_number INTEGER,
    year INTEGER,
    genre TEXT,
    bit_rate INTEGER,
    suffix TEXT,
    content_type TEXT,
    size INTEGER,
    starred TEXT,
    payload_json TEXT NOT NULL,
    search_text TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tracks_album ON tracks(album_id);
  CREATE INDEX IF NOT EXISTS tracks_artist ON tracks(artist_id);
  CREATE INDEX IF NOT EXISTS tracks_title ON tracks(title COLLATE NOCASE);

  CREATE TABLE IF NOT EXISTS downloads (
    track_id TEXT PRIMARY KEY REFERENCES tracks(track_id) ON DELETE CASCADE,
    file_uri TEXT NOT NULL UNIQUE,
    size INTEGER NOT NULL,
    extension TEXT NOT NULL,
    downloaded_at INTEGER NOT NULL,
    verified_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS downloads_recent ON downloads(downloaded_at DESC);

  CREATE TABLE IF NOT EXISTS download_collections (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('album', 'playlist')),
    name TEXT NOT NULL,
    cover_art TEXT,
    downloaded_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS download_collection_tracks (
    collection_id TEXT NOT NULL REFERENCES download_collections(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    track_id TEXT NOT NULL,
    PRIMARY KEY (collection_id, position)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS download_collection_track
    ON download_collection_tracks(track_id);

  CREATE TABLE IF NOT EXISTS download_covers (
    cover_art TEXT PRIMARY KEY,
    file_uri TEXT NOT NULL,
    size INTEGER NOT NULL,
    downloaded_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exclusions (
    server_key TEXT NOT NULL,
    song_id TEXT NOT NULL,
    PRIMARY KEY (server_key, song_id)
  ) WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS server_preferences (
    server_key TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT,
    PRIMARY KEY (server_key, key)
  ) WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS exclusion_meta (
    server_key TEXT PRIMARY KEY,
    fetched_at INTEGER NOT NULL
  ) WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS pins (
    kind TEXT NOT NULL CHECK (kind IN ('album', 'playlist')),
    item_id TEXT NOT NULL,
    server_key TEXT,
    snapshot_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (kind, item_id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS pins_created ON pins(created_at DESC);

  CREATE TABLE IF NOT EXISTS preferences (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS queue_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    active_index INTEGER NOT NULL,
    repeat TEXT NOT NULL CHECK (repeat IN ('off', 'all', 'one')),
    shuffle INTEGER NOT NULL,
    volume REAL NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS queue_items (
    section TEXT NOT NULL CHECK (section IN ('queue', 'up_next', 'original')),
    position INTEGER NOT NULL,
    track_id TEXT NOT NULL REFERENCES tracks(track_id) ON DELETE RESTRICT,
    PRIMARY KEY (section, position)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS queue_items_track ON queue_items(track_id);
`;
