import type { QueueState } from '@/core/queue/reducer';
import { logger } from '@/core/utils/logger';
import { audioEngine } from '@/services/audio';
import { registerFlusher } from '@/services/persistFlush';
import { queueRepository } from '@/services/queueRepository';
import type { PlayerState } from '../player';

interface PlayerStoreApi {
  getState: () => PlayerState;
  setState: (partial: Partial<PlayerState>) => void;
  subscribe: (
    listener: (state: PlayerState, previous: PlayerState) => void,
  ) => () => void;
}

function isSavedQueue(value: unknown): value is { state: QueueState; volume: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'state' in value &&
    'volume' in value
  );
}

/**
 * Queue load/write-through and the startup audio pause. Kept out of the player
 * store module so the transport actions stay readable and testable.
 */
export function startPlayerPersistence(store: PlayerStoreApi): void {
  const isTest = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
  if (isTest) return;

  // Restore the queue without starting playback. On Android the native player
  // can still carry playWhenReady=true from the previous process, so stop any
  // orphaned playback before the UI reports state.
  void audioEngine
    .pause()
    .then(() => logger.debug('Paused the audio engine on player rehydrate'))
    .catch(() => undefined);

  let ready = false;
  let writeChain: Promise<void> = Promise.resolve();

  void queueRepository
    .load()
    .then((saved) => {
      if (!isSavedQueue(saved)) return;
      if (store.getState().queueState.queue.length > 0) return;
      store.setState({ queueState: saved.state, volume: saved.volume });
    })
    .catch((error) => {
      logger.warn('Could not load the saved queue', { error });
    })
    .finally(() => {
      ready = true;
    });

  store.subscribe((state, previous) => {
    if (!ready) return;
    if (state.queueState === previous.queueState && state.volume === previous.volume) {
      return;
    }
    writeChain = writeChain
      .catch(() => undefined)
      .then(() =>
        queueRepository.save(previous.queueState, state.queueState, state.volume),
      )
      .catch((error) => {
        logger.warn('Could not save the queue', { error });
      });
  });

  registerFlusher({ flush: () => writeChain });
}
