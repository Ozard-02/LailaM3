#!/usr/bin/env node
/**
 * Tiny Navidrome/Subsonic mock for local development and E2E.
 * It is not a product feature and it never talks to a real server.
 *
 *   node scripts/mock-server.mjs
 *   # then sign in with http://localhost:4545, any username, password "laila"
 */
import { Buffer } from 'node:buffer';
import http from 'node:http';
import { URL } from 'node:url';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.MOCK_PORT ?? 4545);
const USERNAME = 'laila';
// Raise this to exercise large-library pagination and profiling (e.g. 1200).
const ALBUM_COUNT = Math.max(16, Number(process.env.MOCK_ALBUMS ?? 16) || 16);
// Mock accepts any password/token; these are not real credentials.
const HOST = process.env.MOCK_HOST ?? '127.0.0.1';

const ALBUM_NAMES = [
  'A Quiet Place',
  'Blue Hour',
  'Cassette Dreams',
  'Dawn Chorus',
  'Evening Light',
  'Folded Letters',
  'Glass Garden',
  'Hidden Tracks',
  'Inner Weather',
  'Late Night Radio',
  'Paper Moon',
  'Soft Focus',
  '周杰伦精选',
];
const ARTIST_NAMES = [
  'Aria North',
  'Blue Harbor',
  'Cassette Club',
  'Dawn Chorus',
  'Evening Light',
  'Folded Lines',
];

function album(id) {
  const index = Number(id.replace(/\D/g, '')) || 0;
  const base = ALBUM_NAMES[index % ALBUM_NAMES.length] ?? ALBUM_NAMES[0];
  const name = index >= ALBUM_NAMES.length ? `${base} ${Math.floor(index / ALBUM_NAMES.length) + 1}` : base;
  const artist = ARTIST_NAMES[index % ARTIST_NAMES.length] ?? ARTIST_NAMES[0];
  return {
    id: `al-${index}`,
    name,
    artist,
    artistId: `ar-${index % ARTIST_NAMES.length}`,
    coverArt: `cover-${index}`,
    songCount: 4,
    duration: 4 * 63,
    year: 2020 + (index % 6),
    genre: ['Ambient', 'Indie', 'Jazz', 'Electronic'][index % 4],
  };
}

function song(albumId, n) {
  const base = album(albumId);
  return {
    id: `song-${base.id}-${n}`,
    title: ['First Light', 'Slow Motion', 'Paper Planes', 'Night Drive'][n % 4],
    artist: base.artist,
    artistId: base.artistId,
    album: base.name,
    albumId: base.id,
    coverArt: base.coverArt,
    duration: 63,
    track: n + 1,
    suffix: 'wav',
    contentType: 'audio/wav',
    bitRate: 1411,
  };
}

function albumWithSongs(id) {
  const base = album(id);
  return {
    ...base,
    song: [0, 1, 2, 3].map((n) => song(id, n)),
  };
}

const SONG_CATALOG = new Map();
for (let a = 0; a < ALBUM_COUNT; a += 1) {
  for (let n = 0; n < 4; n += 1) {
    const track = song(`al-${a}`, n);
    SONG_CATALOG.set(track.id, track);
  }
}

/**
 * Deterministic native scrobble history for the stats and mix E2E. The recent
 * 24 days are spread over four local hours so every time-of-day mix has enough
 * unique tracks; a separate older set 65–88 days back feeds Rediscover.
 */
const SCROBBLE_ROWS = (() => {
  const rows = [];
  const now = Date.now();
  const hours = [7, 12, 18, 23];
  const add = (daysAgo, hour, recent) => {
    const date = new Date(now - daysAgo * 24 * 60 * 60 * 1000);
    date.setHours(hour, 0, 0, 0);
    const slot = hours.indexOf(hour);
    const mixed = daysAgo + slot;
    const albumIndex = recent ? mixed % 6 : 6 + (mixed % 6);
    const trackIndex = mixed % 4;
    rows.push({
      id: rows.length + 1,
      mediaFileId: `song-al-${albumIndex}-${trackIndex}`,
      submissionTime: Math.floor(date.getTime() / 1000),
    });
  };
  for (let day = 1; day <= 24; day += 1) {
    for (const hour of hours) add(day, hour, true);
  }
  for (let day = 65; day <= 88; day += 1) {
    for (const hour of hours) add(day, hour, false);
  }
  return rows.sort((a, b) => a.submissionTime - b.submissionTime);
})();

/**
 * A deterministic subset of the same plays with precise listened time and a
 * device. The E2E can then check that matching scrobbles are replaced instead
 * of counted twice.
 */
const PRECISE_SESSIONS = SCROBBLE_ROWS.filter((_, index) => index % 3 === 0)
  .map((row, index) => {
    const track = SONG_CATALOG.get(row.mediaFileId);
    if (!track) return null;
    const startedAt = row.submissionTime * 1000;
    const durationMs = (track.duration ?? 0) * 1000;
    return {
      id: `mock-session-${row.id}`,
      deviceId: index % 2 === 0 ? 'mock-tablet' : 'mock-phone',
      deviceName: index % 2 === 0 ? 'Laila · Tablet' : 'Laila · Phone',
      track: {
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        durationMs,
      },
      startedAt,
      endedAt: startedAt + durationMs,
      listenedMs: durationMs,
      positionMs: durationMs,
      completed: true,
      skipped: false,
      interrupted: false,
      playbackRate: 1,
    };
  })
  .filter(Boolean)
  .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));

function nativeSong(id) {
  const track = SONG_CATALOG.get(id);
  return track ? { ...track, hasCoverArt: true } : null;
}

/**
 * Mutable playlist state so E2E can exercise create/rename/delete and track
 * membership. `songIds` references the generated song catalog above.
 */
function initialPlaylists() {
  return [
    {
      id: 'pl-1',
      name: 'Evening',
      owner: 'laila',
      coverArt: 'cover-0',
      comment: undefined,
      readonly: false,
      public: false,
      songIds: [0, 1, 2, 3].map((n) => `song-al-0-${n}`),
    },
    {
      id: 'pl-2',
      name: 'Focus',
      owner: 'laila',
      coverArt: 'cover-1',
      comment: undefined,
      readonly: false,
      public: false,
      songIds: [0, 1, 2, 3].map((n) => `song-al-0-${n}`),
    },
    {
      id: 'pl-3',
      name: 'Sunday',
      owner: 'laila',
      coverArt: 'cover-2',
      comment: undefined,
      readonly: false,
      public: false,
      songIds: [0, 1, 2, 3].map((n) => `song-al-0-${n}`),
    },
    {
      id: 'pl-exclusive',
      name: 'Exclusive',
      owner: 'laila',
      coverArt: 'cover-3',
      comment: '#laila-exclusive',
      readonly: false,
      public: false,
      songIds: ['song-al-3-0'],
    },
    {
      id: 'pl-readonly',
      name: 'Synced',
      owner: 'laila',
      coverArt: 'cover-4',
      comment: undefined,
      readonly: true,
      public: false,
      songIds: ['song-al-4-0'],
    },
    {
      id: 'pl-smart-top',
      name: 'Laila · Top played',
      owner: 'laila',
      coverArt: 'cover-0',
      comment: '#laila-smart:top',
      readonly: false,
      public: false,
      songIds: [0, 1, 2, 3].map((n) => `song-al-0-${n}`),
    },
  ];
}

const playlists = new Map();
let nextPlaylistId = 1;
// Native auth fixture only; never a real credential. The mock JWT is not a
// signed token and exists so E2E can exercise the Navidrome native API.
const NATIVE_PASSWORD = 'laila';
const nativeSessions = new Set();
const playbackReports = [];
let nextNativeSession = 1;

function resetPlaylists() {
  playlists.clear();
  for (const playlist of initialPlaylists()) {
    playlists.set(playlist.id, { ...playlist, songIds: [...playlist.songIds] });
  }
  nextPlaylistId = 1;
  nativeSessions.clear();
  nextNativeSession = 1;
}

resetPlaylists();

function playlistSummary(playlist) {
  return {
    id: playlist.id,
    name: playlist.name,
    songCount: playlist.songIds.length,
    duration: playlist.songIds.length * 63,
    coverArt:
      playlist.coverVersion
        ? `pl-${playlist.id}_${playlist.coverVersion}`
        : playlist.coverArt ?? SONG_CATALOG.get(playlist.songIds[0])?.coverArt ?? 'cover-0',
    owner: playlist.owner,
    comment: playlist.comment,
    readonly: playlist.readonly,
    public: playlist.public,
  };
}

function playlistDetail(playlist) {
  return {
    ...playlistSummary(playlist),
    entry: playlist.songIds
      .map((id) => SONG_CATALOG.get(id))
      .filter((track) => Boolean(track)),
  };
}

function findPlaylist(id) {
  return id ? playlists.get(id) : undefined;
}

function requestedSongIds(url) {
  return url.searchParams
    .getAll('songId')
    .filter((id) => SONG_CATALOG.has(id));
}

function wavBuffer(seconds = 8, frequency = 220) {
  const sampleRate = 8000;
  const samples = seconds * sampleRate;
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 0.12;
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return buffer;
}

const WAV = wavBuffer();

function svgCover(id) {
  const index = Number(id.replace(/\D/g, '')) || 0;
  const palettes = [
    ['#5B3A6E', '#C76B98', '#F3D9C6'],
    ['#0F3D3E', '#4C9A8A', '#D9E8D4'],
    ['#2E1F27', '#C15C3D', '#F0C987'],
    ['#172A3A', '#4F86C6', '#DCE6F2'],
    ['#3A2E39', '#D4A373', '#FAEDCD'],
    ['#1B1B3A', '#6D5D9B', '#F0E6FF'],
  ];
  const [a, b, c] = palettes[index % palettes.length];
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${a}"/>
      <stop offset="0.55" stop-color="${b}"/>
      <stop offset="1" stop-color="${c}"/>
    </linearGradient>
  </defs>
  <rect width="600" height="600" fill="url(#g)"/>
  <circle cx="450" cy="120" r="180" fill="${c}" opacity="0.18"/>
  <circle cx="120" cy="500" r="220" fill="${a}" opacity="0.35"/>
  <text x="48" y="520" fill="${c}" font-family="Helvetica, Arial" font-size="42" font-weight="700">LAILA</text>
  <text x="48" y="560" fill="${c}" opacity="0.7" font-family="Helvetica, Arial" font-size="20">${id}</text>
</svg>`;
}

function json(response, body) {
  const payload = JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', ...body } });
  response.writeHead(200, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Cache-Control': 'no-store',
  });
  response.end(payload);
}

function fail(response, code, message) {
  response.writeHead(200, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  });
  response.end(
    JSON.stringify({
      'subsonic-response': {
        status: 'failed',
        version: '1.16.1',
        error: { code, message },
      },
    }),
  );
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'X-ND-Authorization, X-Total-Count',
};

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function nativeToken(request) {
  const raw = request.headers['x-nd-authorization'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value ? value.replace(/^Bearer\s+/i, '').trim() : '';
}

function issueNativeToken() {
  const token = `mock.jwt.${nextNativeSession}`;
  nextNativeSession += 1;
  nativeSessions.add(token);
  return token;
}

function nativeJson(response, status, body, refreshedToken, extraHeaders = {}) {
  response.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...(refreshedToken ? { 'X-ND-Authorization': refreshedToken } : {}),
    ...extraHeaders,
  });
  response.end(JSON.stringify(body));
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? HOST}`);
  if (request.method === 'OPTIONS') {
    response.writeHead(204, CORS_HEADERS);
    response.end();
    return;
  }

  const path = url.pathname;
  if (request.method === 'POST' && path === '/__reset') {
    resetPlaylists();
    playbackReports.length = 0;
    response.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    response.end(JSON.stringify({ reset: true }));
    return;
  }
  if (request.method === 'GET' && path === '/__reports') {
    response.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    response.end(JSON.stringify({ reports: playbackReports }));
    return;
  }
  if (request.method === 'POST' && path === '/__expire') {
    nativeSessions.clear();
    response.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    response.end(JSON.stringify({ expired: true }));
    return;
  }
  if (path === '/') {
    response.writeHead(200, { 'Content-Type': 'text/plain' });
    response.end('Laila mock server. Point the app at http://localhost:4545');
    return;
  }

  if (request.method === 'POST' && path === '/auth/login') {
    let credentials = {};
    try {
      credentials = JSON.parse((await readBody(request)).toString('utf8'));
    } catch {
      nativeJson(response, 400, { error: 'invalid request' });
      return;
    }
    if (
      String(credentials.username ?? '').toLowerCase() === USERNAME &&
      credentials.password === NATIVE_PASSWORD
    ) {
      const token = issueNativeToken();
      nativeJson(response, 200, { token }, token);
    } else {
      nativeJson(response, 401, { error: 'invalid credentials' });
    }
    return;
  }

  if (path.startsWith('/api/')) {
    const token = nativeToken(request);
    if (!nativeSessions.has(token)) {
      nativeJson(response, 401, { error: 'unauthorized' });
      return;
    }
    const refreshedToken = issueNativeToken();
    if (request.method === 'GET' && path.startsWith('/api/keepalive/')) {
      nativeJson(response, 200, { response: 'ok', id: 'keepalive' }, refreshedToken);
      return;
    }
    if (request.method === 'GET' && path === '/api/scrobble') {
      const from = Number(url.searchParams.get('from') ?? 0);
      const to = Number(url.searchParams.get('to') ?? Number.MAX_SAFE_INTEGER);
      const start = Math.max(0, Number(url.searchParams.get('_start') ?? 0));
      const end = Math.max(start, Number(url.searchParams.get('_end') ?? 500));
      const rows = SCROBBLE_ROWS.filter(
        (row) => row.submissionTime >= from && row.submissionTime <= to,
      );
      nativeJson(
        response,
        200,
        rows.slice(start, end),
        refreshedToken,
        { 'X-Total-Count': String(rows.length) },
      );
      return;
    }
    if (request.method === 'GET' && path === '/api/song') {
      let filter = {};
      try {
        filter = JSON.parse(url.searchParams.get('_filters') ?? '{}');
      } catch {
        filter = {};
      }
      const ids = Array.isArray(filter.id)
        ? filter.id
        : filter.id
          ? [filter.id]
          : [];
      const songs = ids.map(nativeSong).filter(Boolean);
      nativeJson(response, 200, songs, refreshedToken, {
        'X-Total-Count': String(songs.length),
      });
      return;
    }
    const imageMatch = /^\/api\/playlist\/([^/]+)\/image$/.exec(path);
    if (imageMatch) {
      const playlist = findPlaylist(decodeURIComponent(imageMatch[1]));
      if (!playlist) {
        nativeJson(response, 404, { error: 'not found' }, refreshedToken);
        return;
      }
      if (playlist.readonly) {
        nativeJson(response, 403, { error: 'forbidden' }, refreshedToken);
        return;
      }
      if (request.method === 'POST') {
        if (!String(request.headers['content-type'] ?? '').startsWith('multipart/form-data')) {
          nativeJson(response, 400, { error: 'invalid form' }, refreshedToken);
          return;
        }
        await readBody(request);
        playlist.coverVersion = (playlist.coverVersion ?? 0) + 1;
        nativeJson(response, 200, { status: 'ok' }, refreshedToken);
        return;
      }
    }
    nativeJson(response, 404, { error: 'not found' }, refreshedToken);
    return;
  }

  if (path === '/connect/v1/info') {
    response.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    response.end(
      JSON.stringify({
        protocol: 'segue',
        versions: [1],
        name: 'Laila mock hub',
        stats: { versions: [1], retentionMonths: 24 },
      }),
    );
    return;
  }

  if (path.startsWith('/rest/')) {
    const endpoint = path.replace('/rest/', '').replace('.view', '');
    const apiKey = url.searchParams.get('apiKey');
    const token = url.searchParams.get('t');
    const user = url.searchParams.get('u');
    const authorised = Boolean(apiKey) || (user === USERNAME && Boolean(token));
    if (!authorised && endpoint !== 'ping') {
      fail(response, 40, 'Wrong username or password');
      return;
    }

    switch (endpoint) {
      case 'ping':
        if (authorised) {
          json(response, {
            type: 'navidrome',
            serverVersion: '0.65.0',
            openSubsonic: true,
          });
        } else fail(response, 40, 'Wrong username or password');
        return;
      case 'getOpenSubsonicExtensions':
        json(response, {
          openSubsonicExtensions: [
            { name: 'apiKeyAuthentication', versions: [1] },
            { name: 'playbackReport', versions: [1] },
          ],
        });
        return;
      case 'getAlbumList2': {
        const size = Math.min(Number(url.searchParams.get('size') ?? 20), 500);
        const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
        const count = Math.max(0, Math.min(size, ALBUM_COUNT - offset));
        const albums = Array.from({ length: count }, (_, i) => album(String(offset + i)));
        json(response, { albumList2: { album: albums } });
        return;
      }
      case 'getSong': {
        const id = url.searchParams.get('id') ?? 'song-al-0-0';
        const match = /^song-(al-\d+)-(\d+)$/.exec(id);
        json(response, {
          song: match ? song(match[1], Number(match[2])) : song('al-0', 0),
        });
        return;
      }
      case 'getAlbum': {
        const id = url.searchParams.get('id') ?? 'al-0';
        json(response, { album: albumWithSongs(id) });
        return;
      }
      case 'getArtists': {
        const artists = ARTIST_NAMES.map((name, index) => ({
          id: `ar-${index}`,
          name,
          coverArt: `cover-${index}`,
          albumCount: 2,
        }));
        json(response, { artists: { index: [{ name: 'A', artist: artists }] } });
        return;
      }
      case 'getArtist': {
        const id = url.searchParams.get('id') ?? 'ar-0';
        const index = Number(id.replace(/\D/g, '')) || 0;
        json(response, {
          artist: {
            id,
            name: ARTIST_NAMES[index % ARTIST_NAMES.length],
            coverArt: `cover-${index}`,
            albumCount: 2,
            album: [
              album(String(index)),
              album(String(index + ARTIST_NAMES.length)),
            ],
          },
        });
        return;
      }
      case 'getStarred2':
        json(response, {
          starred2: {
            song: [song('al-0', 0), song('al-1', 2)],
            album: [album('al-0'), album('al-1')],
            artist: [{ id: 'ar-0', name: ARTIST_NAMES[0], coverArt: 'cover-0' }],
          },
        });
        return;
      case 'getPlaylists':
        json(response, {
          playlists: {
            playlist: [...playlists.values()].map(playlistSummary),
          },
        });
        return;
      case 'getPlaylist': {
        const id = url.searchParams.get('id') ?? 'pl-1';
        const playlist = findPlaylist(id);
        if (!playlist) {
          fail(response, 70, 'Playlist not found');
          return;
        }
        json(response, { playlist: playlistDetail(playlist) });
        return;
      }
      case 'createPlaylist': {
        const playlistId = url.searchParams.get('playlistId');
        const name = url.searchParams.get('name');
        const songIds = requestedSongIds(url);
        const existing = findPlaylist(playlistId);
        if (existing) {
          if (songIds.length > 0) existing.songIds = songIds;
          if (name) existing.name = name;
          json(response, { playlist: playlistSummary(existing) });
          return;
        }
        if (!name) {
          fail(response, 10, 'Missing playlist name');
          return;
        }
        const id = `pl-new-${nextPlaylistId}`;
        nextPlaylistId += 1;
        const playlist = {
          id,
          name,
          owner: 'laila',
          coverArt: SONG_CATALOG.get(songIds[0])?.coverArt ?? 'cover-0',
          comment: undefined,
          readonly: false,
          public: false,
          songIds,
        };
        playlists.set(id, playlist);
        json(response, { playlist: playlistSummary(playlist) });
        return;
      }
      case 'updatePlaylist': {
        const playlistId = url.searchParams.get('playlistId');
        const playlist = findPlaylist(playlistId);
        if (!playlist) {
          fail(response, 70, 'Playlist not found');
          return;
        }
        if (playlist.readonly) {
          fail(response, 50, 'Playlist is read-only');
          return;
        }
        const name = url.searchParams.get('name');
        if (name) playlist.name = name;
        const comment = url.searchParams.get('comment');
        if (comment !== null) playlist.comment = comment;
        const visible = url.searchParams.get('public');
        if (visible === 'true') playlist.public = true;
        if (visible === 'false') playlist.public = false;
        const added = url.searchParams
          .getAll('songIdToAdd')
          .filter((id) => SONG_CATALOG.has(id));
        if (added.length > 0) playlist.songIds.push(...added);
        const removed = url.searchParams
          .getAll('songIndexToRemove')
          .map((value) => Number.parseInt(value, 10))
          .filter((index) => Number.isInteger(index) && index >= 0)
          .sort((a, b) => b - a);
        for (const index of removed) {
          if (index < playlist.songIds.length) playlist.songIds.splice(index, 1);
        }
        json(response, {});
        return;
      }
      case 'deletePlaylist': {
        const id = url.searchParams.get('id') ?? url.searchParams.get('playlistId');
        const playlist = findPlaylist(id);
        if (!playlist) {
          fail(response, 70, 'Playlist not found');
          return;
        }
        playlists.delete(playlist.id);
        json(response, {});
        return;
      }
      case 'getGenres':
        json(response, {
          genres: {
            genre: [
              { value: 'Ambient', songCount: 12, albumCount: 3 },
              { value: 'Indie', songCount: 8, albumCount: 2 },
              { value: 'Jazz', songCount: 6, albumCount: 2 },
              { value: 'Electronic', songCount: 10, albumCount: 3 },
            ],
          },
        });
        return;
      case 'getSongsByGenre': {
        json(response, { songsByGenre: { song: [0, 1, 2, 3, 4].map((n) => song(`al-${n}`, n)) } });
        return;
      }
      case 'search3': {
        const query = (url.searchParams.get('query') ?? '').toLowerCase();
        const allAlbums = [0, 1, 2, 3, 4, 5].map((i) => album(String(i)));
        const albums = allAlbums.filter(
          (item) =>
            item.name.toLowerCase().includes(query) ||
            item.artist.toLowerCase().includes(query),
        );
        const songs = allAlbums
          .flatMap((item) => [0, 1, 2, 3].map((n) => song(item.id, n)))
          .filter(
            (item) =>
              item.title.toLowerCase().includes(query) ||
              (item.artist ?? '').toLowerCase().includes(query) ||
              (item.album ?? '').toLowerCase().includes(query),
          );
        const artists = ARTIST_NAMES.map((name, index) => ({ id: `ar-${index}`, name, coverArt: `cover-${index}` })).filter(
          (artist) => artist.name.toLowerCase().includes(query),
        );
        json(response, { searchResult3: { artist: artists, album: albums, song: songs } });
        return;
      }
      case 'getTopSongs': {
        const artistName = url.searchParams.get('artist') ?? ARTIST_NAMES[0];
        const index = ARTIST_NAMES.indexOf(artistName);
        const albumId = `al-${index < 0 ? 0 : index}`;
        json(response, {
          topSongs: { song: [0, 1].map((n) => song(albumId, n)) },
        });
        return;
      }
      case 'getRandomSongs':
        json(response, {
          randomSongs: {
            song: [
              song('al-0', 0),
              song('al-1', 0),
              song('al-2', 0),
              song('al-3', 0),
              song('al-4', 0),
            ],
          },
        });
        return;
      case 'getNowPlaying':
        json(response, { nowPlaying: { entry: [] } });
        return;
      case 'getCoverArt': {
        const id = url.searchParams.get('id') ?? 'cover-0';
        response.writeHead(200, {
          'Content-Type': 'image/svg+xml',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=3600',
        });
        response.end(svgCover(id));
        return;
      }
      case 'stream':
      case 'download': {
        const range = request.headers.range;
        const total = WAV.length;
        if (range) {
          const match = /bytes=(\d+)-(\d*)/.exec(range);
          const start = Number(match?.[1] ?? 0);
          const end = match?.[2] ? Number(match[2]) : total - 1;
          response.writeHead(206, {
            'Content-Type': 'audio/wav',
            'Accept-Ranges': 'bytes',
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Content-Length': end - start + 1,
            'Access-Control-Allow-Origin': '*',
          });
          response.end(WAV.subarray(start, end + 1));
        } else {
          response.writeHead(200, {
            'Content-Type': 'audio/wav',
            'Accept-Ranges': 'bytes',
            'Content-Length': total,
            'Access-Control-Allow-Origin': '*',
          });
          response.end(WAV);
        }
        return;
      }
      case 'reportPlayback':
        playbackReports.push({
          mediaId: url.searchParams.get('mediaId'),
          state: url.searchParams.get('state'),
          positionMs: Number(url.searchParams.get('positionMs') ?? 0),
          ignoreScrobble: url.searchParams.get('ignoreScrobble') === 'true',
        });
        json(response, {});
        return;
      case 'scrobble':
      case 'star':
      case 'unstar':
      case 'savePlayQueue':
        json(response, {});
        return;
      case 'getPlayQueue':
        json(response, { playQueue: { entry: [], current: '', position: 0 } });
        return;
      case 'getLyricsBySongId':
        json(response, {
          lyricsList: {
            structuredLyrics: [
              {
                synced: true,
                line: Array.from({ length: 8 }, (_, index) => ({
                  start: index * 1000,
                  value: `Lyric line ${index + 1}`,
                })),
              },
            ],
          },
        });
        return;
      default:
        fail(response, 0, `Mock does not implement ${endpoint}`);
        return;
    }
  }

  response.writeHead(404, {
    'Content-Type': 'text/plain',
    'Access-Control-Allow-Origin': '*',
  });
  response.end('Not found');
});

// --- Minimal Segue hub for local development -------------------------------
const wss = new WebSocketServer({ noServer: true });
const tvQueue = [
  {
    id: 'song-al-1-0',
    title: 'First Light',
    artist: 'Blue Harbor',
    album: 'Blue Hour',
    durationMs: 63000,
  },
  {
    id: 'song-al-1-1',
    title: 'Slow Motion',
    artist: 'Blue Harbor',
    album: 'Blue Hour',
    durationMs: 63000,
  },
];
const tvDevice = {
  id: 'mock-tv',
  name: 'Living room TV',
  client: 'Laila TV',
  version: '0.1.0',
  api: 'subsonic',
  roles: ['player'],
  capabilities: ['play', 'pause', 'toggle', 'stop', 'previous', 'next', 'setQueue', 'setVolume'],
  online: true,
  state: {
    status: 'paused',
    positionMs: 2000,
    index: 0,
    volume: 70,
    repeat: 'off',
    shuffle: true,
    order: [0, 1],
    queue: tvQueue,
  },
};

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? HOST}`);
  if (url.pathname !== '/connect/v1/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
});

wss.on('connection', (ws) => {
  let deviceId = 'unknown';
  let helloTimer = setTimeout(() => ws.close(4002, 'No hello'), 10_000);

  const send = (message) => {
    if (ws.readyState === 1) ws.send(JSON.stringify(message));
  };

  ws.on('message', (raw) => {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch {
      send({ type: 'error', error: 'badMessage' });
      return;
    }

    if (message.type === 'hello') {
      clearTimeout(helloTimer);
      deviceId = message.device?.id ?? 'unknown';
      // Each fresh app connection gets the same TV fixture, not the state left
      // by the previous E2E test.
      tvDevice.online = true;
      tvDevice.state = {
        status: 'paused',
        positionMs: 2000,
        index: 0,
        volume: 70,
        repeat: 'off',
        shuffle: true,
        order: [0, 1],
        queue: tvQueue,
      };
      send({
        type: 'welcome',
        protocol: 1,
        user: 'laila',
        serverTime: Date.now(),
        devices: [tvDevice],
        lastPlayback: {
          deviceId: tvDevice.id,
          deviceName: tvDevice.name,
          // The TV fixture is paused on its own card, but the last playback
          // event is "playing" so the handoff pill is exercised.
          state: { ...tvDevice.state, status: 'playing' },
        },
      });
      return;
    }

    if (message.type === 'state') {
      if (message.state?.status === 'playing') {
        tvDevice.online = true;
        tvDevice.state = { ...tvDevice.state, status: 'paused' };
        send({ type: 'device', device: tvDevice });
      }
      return;
    }

    if (message.type === 'stats') {
      const since = Number(message.since ?? 0);
      const until = Number(message.until ?? Date.now());
      const limit = Math.max(1, Math.min(Number(message.limit ?? 500), 2000));
      let rows = PRECISE_SESSIONS.filter(
        (session) => session.startedAt >= since && session.startedAt <= until,
      );
      if (message.after) {
        const after = message.after;
        rows = rows.filter(
          (session) =>
            session.startedAt > after.startedAt ||
            (session.startedAt === after.startedAt && session.id > after.id),
        );
      }
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      send({
        type: 'statsResult',
        re: message.id,
        ok: true,
        sessions: page,
        ...(rows.length > page.length && last
          ? { next: { startedAt: last.startedAt, id: last.id } }
          : {}),
      });
      return;
    }

    if (message.type === 'command') {
      const command = message.command ?? {};
      if (command.action === 'setVolume' && typeof command.volume === 'number') {
        tvDevice.state = {
          ...tvDevice.state,
          volume: Math.max(0, Math.min(100, Math.round(command.volume))),
        };
        send({ type: 'device', device: tvDevice });
      } else if (
        command.action === 'play' ||
        command.action === 'pause' ||
        command.action === 'toggle'
      ) {
        const playing =
          command.action === 'toggle'
            ? tvDevice.state.status !== 'playing'
            : command.action === 'play';
        tvDevice.state = {
          ...tvDevice.state,
          status: playing ? 'playing' : 'paused',
        };
        send({ type: 'device', device: tvDevice });
      } else if (command.action === 'next' || command.action === 'previous') {
        tvDevice.state = { ...tvDevice.state, status: 'playing' };
        send({ type: 'device', device: tvDevice });
      }
      send({ type: 'result', re: message.id, ok: true });
      return;
    }

    if (message.type === 'transfer') {
      const target = message.to;
      if (target === tvDevice.id) {
        tvDevice.state = { ...tvDevice.state, status: message.play === false ? 'paused' : 'playing' };
        send({ type: 'device', device: tvDevice });
        send({
          type: 'lastPlayback',
          lastPlayback: { deviceId: tvDevice.id, deviceName: tvDevice.name, state: tvDevice.state },
        });
        send({ type: 'command', id: 'mock-stop-source', command: { action: 'stop' } });
      }
      if (target === deviceId) {
        send({
          type: 'command',
          id: 'mock-setqueue',
          from: 'mock-controller',
          command: {
            action: 'setQueue',
            queue: tvDevice.state.queue,
            index: tvDevice.state.index,
            positionMs: tvDevice.state.positionMs,
            play: message.play ?? true,
            repeat: tvDevice.state.repeat,
            shuffle: tvDevice.state.shuffle,
            order: tvDevice.state.order,
          },
        });
      }
      if (message.id) send({ type: 'result', re: message.id, ok: true });
      return;
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Laila mock server on http://${HOST}:${PORT}`);
  console.log(`Segue hub: ws://${HOST}:${PORT}/connect/v1/ws`);
  console.log(`Use any username and any password/API key (mock only).`);
});
