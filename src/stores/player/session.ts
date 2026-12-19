import type { ServerConfig, Track } from '@/core/models';
import { queryKeys, serverKey } from '@/core/queryKeys';
import { reportPlayback, scrobble } from '@/core/subsonic/client';
import { logger } from '@/core/utils/logger';
import { supportsPlaybackReport } from '@/services/navidromeFeatures';
import { queryClient } from '@/services/query';
import { useAuthStore } from '@/stores/auth';

/**
 * Server-qualified: track ids are local to one Navidrome instance, so a play
 * started on server A must never be scrobbled against server B after a switch.
 */
let lastPlay: { id: string; startedAt: number; server: string } | null = null;

type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';
type ReportState = 'starting' | 'playing' | 'paused' | 'stopped';

interface ReportSession {
  server: ServerConfig;
  mediaId: string;
  position: number;
  status: PlaybackStatus;
  lastReportAt: number;
  lastSentPosition: number;
}

const HEARTBEAT_MS = 30_000;
const SEEK_THRESHOLD_SECONDS = 5;

let reportSession: ReportSession | null = null;
let reportGeneration = 0;
let reportQueue: Promise<void> = Promise.resolve();
/** Latest store state, kept even before the feature probe resolves. */
let lastObserved: {
  status: PlaybackStatus;
  position: number;
} = { status: 'idle', position: 0 };

function enqueueReport(
  session: ReportSession,
  state: ReportState,
  position: number,
): void {
  const positionMs = Math.max(0, Math.round(position * 1000));
  reportQueue = reportQueue
    .catch(() => undefined)
    .then(() =>
      reportPlayback(session.server, {
        mediaId: session.mediaId,
        positionMs,
        state,
        playbackRate: 1,
        // Classic scrobble remains the source of play counts; reports only
        // improve now-playing and supply precise playback sessions.
        ignoreScrobble: true,
      }),
    )
    .catch((error) => {
      logger.debug('Playback report failed', {
        error: error instanceof Error ? error.name : typeof error,
      });
    });
}

function takeReportSession(): ReportSession | null {
  const session = reportSession;
  reportSession = null;
  reportGeneration += 1;
  return session;
}

/**
 * Start an OpenSubsonic playback report after a track starts. Feature detection
 * is cached per server; while it resolves, classic scrobbling is already active.
 * A generation guard prevents a delayed probe from starting a stale track.
 */
export function startPlaybackReport(track: Track): void {
  finishPlaybackReport();
  const server = useAuthStore.getState().server;
  const generation = ++reportGeneration;
  lastObserved = { status: 'loading', position: 0 };
  if (!server || server.serverType?.toLowerCase() !== 'navidrome') return;

  void supportsPlaybackReport(server)
    .then((supported) => {
      if (!supported || generation !== reportGeneration) return;
      if (
        lastObserved.status === 'idle' ||
        lastObserved.status === 'ended' ||
        lastObserved.status === 'error'
      ) {
        return;
      }
      const session: ReportSession = {
        server,
        mediaId: track.id,
        position: lastObserved.position,
        status: lastObserved.status === 'paused' ? 'paused' : 'playing',
        lastReportAt: Date.now(),
        lastSentPosition: 0,
      };
      reportSession = session;
      enqueueReport(session, 'starting', 0);
      enqueueReport(session, 'playing', 0);
      if (lastObserved.status === 'paused') {
        session.lastSentPosition = lastObserved.position;
        enqueueReport(session, 'paused', lastObserved.position);
      }
    })
    .catch(() => undefined);
}

/** Stop the active report (if any) at its last observed position. */
export function finishPlaybackReport(): void {
  const session = takeReportSession();
  if (!session) return;
  enqueueReport(session, 'stopped', session.position);
}

/**
 * Feed player status/position updates. Heartbeats are throttled; pauses,
 * resumes, seeks and terminal states report immediately. Seeks are detected by
 * a position jump, so a forward scrub is not counted as listening by the
 * server.
 */
export function observePlaybackReport(
  status: PlaybackStatus,
  position: number,
): void {
  lastObserved = { status, position };
  const session = reportSession;
  if (!session || status === 'loading') return;

  session.position = Math.max(0, position);
  const previous = session.status;
  session.status = status;

  if (status === 'ended' || status === 'idle' || status === 'error') {
    finishPlaybackReport();
    return;
  }
  if (status === 'paused') {
    if (previous !== 'paused') {
      enqueueReport(session, 'paused', session.position);
      session.lastReportAt = Date.now();
      session.lastSentPosition = session.position;
    }
    return;
  }
  if (status !== 'playing') return;

  const seeked =
    Math.abs(session.position - session.lastSentPosition) > SEEK_THRESHOLD_SECONDS;
  const resumed = previous !== 'playing';
  const due = Date.now() - session.lastReportAt >= HEARTBEAT_MS;
  if (resumed || seeked || due) {
    enqueueReport(session, 'playing', session.position);
    session.lastReportAt = Date.now();
    session.lastSentPosition = session.position;
  }
}

export interface PlaybackObservable {
  subscribe(
    listener: (state: { status: PlaybackStatus; position: number }) => void,
  ): () => void;
}

/**
 * One store subscription covers local playback, casting and Segue handoffs.
 * Started once from the player store module.
 */
export function startPlaybackReporting(store: PlaybackObservable): void {
  store.subscribe((state) => observePlaybackReport(state.status, state.position));
}

export function clearLastPlay(): void {
  finishPlaybackReport();
  lastPlay = null;
}

export function submitScrobble(): void {
  // The classic scrobble and the playback report are independent: the report
  // must close even when the play is shorter than the scrobble threshold.
  finishPlaybackReport();
  const server = useAuthStore.getState().server;
  if (!server || !lastPlay) return;
  if (lastPlay.server !== serverKey(server)) {
    // The play belongs to a previous server; drop it instead of sending the
    // id somewhere it does not exist.
    lastPlay = null;
    return;
  }
  const elapsed = Date.now() - lastPlay.startedAt;
  if (elapsed < 30_000) return;
  const id = lastPlay.id;
  const startedAt = lastPlay.startedAt;
  lastPlay = null;
  void scrobble(server, id, {
    submission: true,
    // Subsonic/OpenSubsonic `time` is milliseconds since 1970. Sending seconds
    // made Navidrome treat every play as 1970 and never refresh its recent list.
    time: Math.floor(startedAt),
  })
    .then(() =>
      queryClient.invalidateQueries({ queryKey: queryKeys.albumList(server, 'recent') }),
    )
    .catch((error) => logger.debug('Scrobble failed', { error }));
}

export function markPlay(track: Track): void {
  submitScrobble();
  const server = useAuthStore.getState().server;
  lastPlay = server
    ? { id: track.id, startedAt: Date.now(), server: serverKey(server) }
    : null;
  startPlaybackReport(track);
  if (server) {
    void scrobble(server, track.id, { submission: false }).catch((error) =>
      logger.debug('Now-playing report failed', { error }),
    );
  }
}
