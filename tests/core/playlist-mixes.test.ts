import { describe, expect, it } from 'vitest';
import {
  isMixPlaylist,
  mixMood,
  mixMoodLabel,
  withMixTagHidden,
} from '@/core/playlist/mixes';

describe('playlist mix tags', () => {
  it('recognises generic and mood-tagged mixes', () => {
    expect(isMixPlaylist({ comment: '#laila-mix' })).toBe(true);
    expect(mixMood({ comment: '#laila-mix' })).toBe('mix');
    expect(isMixPlaylist({ comment: 'Mine #laila-mix:morning' })).toBe(true);
    expect(mixMood({ comment: 'Mine #laila-mix:on-repeat' })).toBe('on-repeat');
  });

  it('does not match lookalike tags or plain comments', () => {
    expect(isMixPlaylist({ comment: '#laila-mixup' })).toBe(false);
    expect(isMixPlaylist({ comment: 'A normal playlist' })).toBe(false);
    expect(isMixPlaylist({ comment: undefined })).toBe(false);
  });

  it('hides the tag while preserving the rest of the comment', () => {
    expect(withMixTagHidden('Quiet #laila-mix:night listening')).toBe(
      'Quiet listening',
    );
    expect(withMixTagHidden('#laila-mix')).toBe('');
    expect(withMixTagHidden(undefined)).toBe('');
  });

  it('turns tag values into readable labels', () => {
    expect(mixMoodLabel('on-repeat')).toBe('On Repeat');
    expect(mixMoodLabel('morning')).toBe('Morning');
  });
});
