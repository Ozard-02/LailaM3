import type { Track } from '../models';
import { fromSegueState } from './state';
import type { SegueCommandAction, SegueQueueItem } from './types';

/**
 * A received `setQueue` may ask to play. Only honour that when the hub names a
 * requesting device: a hub-initiated restore of the last playback arrives
 * without a requester and must be loaded paused, or the app starts a track on
 * open with no input.
 */
export function shouldPlayTransferredQueue(
  play: unknown,
  from: string | undefined,
): boolean {
  return Boolean(play) && Boolean(from?.trim());
}

export interface SegueQueuePlayer {
  queueLength: number;
  addToQueue(tracks: Track[], mode: 'end' | 'next'): void;
  removeAt(index: number): void;
  move(from: number, to: number): void;
}

function queueIndex(value: unknown, length: number): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < length
    ? value
    : null;
}

/**
 * Apply the three commands that edit the queue in place. The hub validates
 * shape, but a stale or buggy peer can still send negative/out-of-range
 * indices or items without ids; return false instead of touching playback.
 */
export function applySegueQueueCommand(
  command: { action: SegueCommandAction; [key: string]: unknown },
  player: SegueQueuePlayer,
): boolean {
  switch (command.action) {
    case 'addToQueue': {
      if (!Array.isArray(command.queue)) return false;
      const transfer = fromSegueState({
        status: 'paused',
        positionMs: 0,
        queue: command.queue as SegueQueueItem[],
      });
      if (transfer.tracks.length === 0) return false;
      player.addToQueue(transfer.tracks, command.next === true ? 'next' : 'end');
      return true;
    }
    case 'removeFromQueue': {
      const index = queueIndex(command.index, player.queueLength);
      if (index === null) return false;
      player.removeAt(index);
      return true;
    }
    case 'moveInQueue': {
      const from = queueIndex(command.index, player.queueLength);
      const to = queueIndex(command.to, player.queueLength);
      if (from === null || to === null) return false;
      player.move(from, to);
      return true;
    }
    default:
      return false;
  }
}
