import { describe, expect, it } from 'vitest';
import type { Track } from '@/core/models';
import { moveTrack } from '@/core/queue/move';

function track(id: string): Track {
  return { id, title: id };
}

const queue = [track('a'), track('b'), track('c'), track('d')];

describe('moveTrack', () => {
  it('moves an item forward and backward without mutating the source', () => {
    expect(moveTrack(queue, 0, 2)?.map((item) => item.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveTrack(queue, 3, 1)?.map((item) => item.id)).toEqual(['a', 'd', 'b', 'c']);
    expect(queue.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('returns null for a no-op or an out-of-range move', () => {
    expect(moveTrack(queue, 1, 1)).toBeNull();
    expect(moveTrack([], 0, 1)).toBeNull();
    expect(moveTrack(queue, -1, 2)).toBeNull();
    expect(moveTrack(queue, 0, 4)).toBeNull();
  });
});
