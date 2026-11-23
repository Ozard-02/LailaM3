import type {
  AudioEngine,
  AudioListener,
  AudioRemoteHandlers,
  AudioRepeatMode,
  AudioSource,
  AudioState,
  AudioStatus,
  AutoAdvanceDecision,
  AutoAdvanceTransition,
} from '@/ports/audio';
import {
  lailaPlayer,
  type LailaQueueItem,
  type LailaSnapshot,
} from '../../../modules/laila-player';

const POLL_MS = 500;

function toQueueItem(source: AudioSource): LailaQueueItem {
  return {
    id: source.id,
    url: source.url,
    headers: source.headers,
    title: source.title,
    artist: source.artist,
    album: source.album,
    artwork: source.artwork,
    artworkHeaders: source.artworkHeaders,
    duration: source.duration,
    mimeType: source.mimeType,
  };
}

function mapStatus(snapshot: LailaSnapshot): AudioStatus {
  if (snapshot.error) return 'error';
  if (snapshot.state === 'buffering') return 'loading';
  if (snapshot.state === 'ended') return 'ended';
  if (snapshot.state === 'ready') return snapshot.playing ? 'playing' : 'paused';
  return 'idle';
}

export class NativeAudioEngine implements AudioEngine {
  private listeners = new Set<AudioListener>();
  private subscriptions: { remove: () => void }[] = [];
  private setupPromise: Promise<void> | null = null;
  private remoteHandlers: AudioRemoteHandlers | null = null;
  private autoAdvanceHandler:
    | ((transition: AutoAdvanceTransition) => AutoAdvanceDecision)
    | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  private get nativePlayer() {
    if (!lailaPlayer) throw new Error('Media3 playback is not available in this build');
    return lailaPlayer;
  }

  private snapshot(): AudioState {
    if (!lailaPlayer) {
      return { status: 'idle', position: 0, duration: 0, buffered: 0 };
    }
    const raw = lailaPlayer.getSnapshot();
    return {
      status: mapStatus(raw),
      position: raw.position,
      duration: raw.duration,
      buffered: raw.buffered,
      error: raw.error ?? undefined,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    const state = this.snapshot();
    for (const listener of this.listeners) listener(state);
  }

  private ensureListeners(): void {
    if (this.subscriptions.length > 0 || !lailaPlayer) return;
    this.subscriptions = [
      lailaPlayer.addListener('onState', () => this.emit()),
      lailaPlayer.addListener('onAutoAdvance', ({ mediaId, index, reason }) => {
        this.emit();
        const decision =
          this.autoAdvanceHandler?.({
            mediaId,
            index: typeof index === 'number' && index >= 0 ? index : undefined,
            reason,
          }) ?? 'keep';
        if (decision === 'takeover') void lailaPlayer?.pause().catch(() => undefined);
      }),
      lailaPlayer.addListener('onRemoteNext', () => {
        void this.remoteHandlers?.next?.();
      }),
      lailaPlayer.addListener('onRemotePrevious', () => {
        void this.remoteHandlers?.previous?.();
      }),
    ];
  }

  private async ensureSetup(): Promise<void> {
    if (!lailaPlayer) throw new Error('Media3 playback is not available in this build');
    this.ensureListeners();
    if (!this.setupPromise) {
      this.setupPromise = (async () => {
        await lailaPlayer.setup();
        await lailaPlayer.setRemoteHandling(true);
      })().catch((error) => {
        // A failed controller connection must not poison every later call.
        this.setupPromise = null;
        throw error;
      });
    }
    await this.setupPromise;
  }

  async load(source: AudioSource): Promise<void> {
    await this.setQueue([source], 0);
  }

  async setQueue(sources: AudioSource[], startIndex: number): Promise<void> {
    await this.ensureSetup();
    if (sources.length === 0) return;
    const index = Math.max(0, Math.min(startIndex, sources.length - 1));
    // Always hand the queue to the native player. The same URL can still be a
    // retry after an error, and the native side must re-prepare in that case.
    await this.nativePlayer.setQueue(sources.map(toQueueItem), index);
  }

  async syncQueue(sources: AudioSource[], activeIndex: number): Promise<void> {
    await this.ensureSetup();
    const index =
      sources.length === 0 ? -1 : Math.max(0, Math.min(activeIndex, sources.length - 1));
    await this.nativePlayer.syncQueue(sources.map(toQueueItem), index);
    this.emit();
  }

  async skipToIndex(index: number, mediaId: string): Promise<boolean> {
    await this.ensureSetup();
    const skipped = await this.nativePlayer.skipToIndex(index, mediaId);
    if (skipped) this.emit();
    return skipped;
  }

  async setRepeatMode(mode: AudioRepeatMode): Promise<void> {
    await this.ensureSetup();
    await this.nativePlayer.setRepeatMode(mode);
  }

  async play(): Promise<void> {
    await this.ensureSetup();
    await this.nativePlayer.play();
  }

  async pause(): Promise<void> {
    await this.ensureSetup();
    await this.nativePlayer.pause();
  }

  async seek(position: number): Promise<void> {
    await this.ensureSetup();
    // Media3 keeps a seek issued before the item is ready and applies it after
    // prepare, so the adapter does not need its own pending-seek state.
    await this.nativePlayer.seekTo(position);
    this.emit();
  }

  async setVolume(volume: number): Promise<void> {
    await this.ensureSetup();
    await this.nativePlayer.setVolume(volume);
  }

  async getState(): Promise<AudioState> {
    return this.snapshot();
  }

  setAutoAdvanceHandler(
    handler: (transition: AutoAdvanceTransition) => AutoAdvanceDecision,
  ): () => void {
    this.autoAdvanceHandler = handler;
    return () => {
      if (this.autoAdvanceHandler === handler) this.autoAdvanceHandler = null;
    };
  }

  setRemoteHandlers(handlers: AudioRemoteHandlers): () => void {
    this.remoteHandlers = handlers;
    void this.ensureSetup().catch(() => undefined);
    return () => {
      if (this.remoteHandlers !== handlers) return;
      this.remoteHandlers = null;
    };
  }

  subscribe(listener: AudioListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    this.ensureListeners();
    void this.ensureSetup().catch(() => undefined);
    if (!this.interval) {
      this.interval = setInterval(() => this.emit(), POLL_MS);
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.interval) {
        clearInterval(this.interval);
        this.interval = null;
      }
    };
  }

  async destroy(): Promise<void> {
    this.disposed = true;
    this.listeners.clear();
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    for (const subscription of this.subscriptions) subscription.remove();
    this.subscriptions = [];
    this.remoteHandlers = null;
    this.autoAdvanceHandler = null;
    if (lailaPlayer) await this.nativePlayer.destroy().catch(() => undefined);
  }
}
