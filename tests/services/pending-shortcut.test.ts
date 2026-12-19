import { describe, expect, it } from 'vitest';
import { setPendingShortcut, takePendingShortcut } from '@/services/pendingShortcut';

describe('pending shortcut', () => {
  it('is consumed exactly once', () => {
    setPendingShortcut({ target: 'playlist', id: 'pl-1', shortcut: 'shuffle-playlist-x' });
    expect(takePendingShortcut()).toEqual({
      target: 'playlist',
      id: 'pl-1',
      shortcut: 'shuffle-playlist-x',
    });
    expect(takePendingShortcut()).toBeNull();
  });

  it('returns null when nothing is pending', () => {
    expect(takePendingShortcut()).toBeNull();
  });
});
