import { describe, expect, it } from 'vitest';
import {
  applySegueQueueCommand,
  shouldPlayTransferredQueue,
  type SegueQueuePlayer,
} from '@/core/segue/commands';

describe('Segue setQueue play decision', () => {
  it('plays a transfer requested by a device', () => {
    expect(shouldPlayTransferredQueue(true, 'phone')).toBe(true);
    expect(shouldPlayTransferredQueue(true, 'tablet')).toBe(true);
  });

  it('keeps a hub-initiated restore paused', () => {
    expect(shouldPlayTransferredQueue(true, undefined)).toBe(false);
    expect(shouldPlayTransferredQueue(true, '')).toBe(false);
    expect(shouldPlayTransferredQueue(true, '   ')).toBe(false);
    expect(shouldPlayTransferredQueue(false, 'phone')).toBe(false);
  });
});

function queuePlayer(length = 3) {
  const calls: string[] = [];
  const player: SegueQueuePlayer = {
    queueLength: length,
    addToQueue: (tracks, mode) => calls.push(`add:${tracks.map((track) => track.id).join(',')}:${mode}`),
    removeAt: (index) => calls.push(`remove:${index}`),
    move: (from, to) => calls.push(`move:${from}->${to}`),
  };
  return { player, calls };
}

const queue = [
  { id: 'a', title: 'A' },
  { title: 'No id' },
  { id: 'b', title: 'B' },
];

describe('Segue queue commands', () => {
  it('adds only items with ids, choosing next or end', () => {
    const first = queuePlayer();
    expect(
      applySegueQueueCommand(
        { action: 'addToQueue', queue, next: true },
        first.player,
      ),
    ).toBe(true);
    expect(first.calls).toEqual(['add:a,b:next']);

    const second = queuePlayer();
    expect(
      applySegueQueueCommand({ action: 'addToQueue', queue, next: false }, second.player),
    ).toBe(true);
    expect(second.calls).toEqual(['add:a,b:end']);
  });

  it('rejects an empty or malformed add', () => {
    const { player, calls } = queuePlayer();
    expect(applySegueQueueCommand({ action: 'addToQueue', queue: [] }, player)).toBe(false);
    expect(
      applySegueQueueCommand({ action: 'addToQueue', queue: [{ title: 'No id' }] }, player),
    ).toBe(false);
    expect(applySegueQueueCommand({ action: 'addToQueue' }, player)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('removes only a valid queue index', () => {
    const { player, calls } = queuePlayer(3);
    expect(applySegueQueueCommand({ action: 'removeFromQueue', index: 1 }, player)).toBe(true);
    expect(applySegueQueueCommand({ action: 'removeFromQueue', index: -1 }, player)).toBe(false);
    expect(applySegueQueueCommand({ action: 'removeFromQueue', index: 3 }, player)).toBe(false);
    expect(applySegueQueueCommand({ action: 'removeFromQueue', index: 1.5 }, player)).toBe(false);
    expect(calls).toEqual(['remove:1']);
  });

  it('moves only when both positions are valid', () => {
    const { player, calls } = queuePlayer(3);
    expect(
      applySegueQueueCommand({ action: 'moveInQueue', index: 0, to: 2 }, player),
    ).toBe(true);
    expect(
      applySegueQueueCommand({ action: 'moveInQueue', index: 0, to: 3 }, player),
    ).toBe(false);
    expect(
      applySegueQueueCommand({ action: 'moveInQueue', index: -1, to: 1 }, player),
    ).toBe(false);
    expect(applySegueQueueCommand({ action: 'moveInQueue', index: 0 }, player)).toBe(false);
    expect(calls).toEqual(['move:0->2']);
  });
});
