import { describe, expect, it } from 'vitest';
import {
  canDeletePlaylist,
  canEditPlaylist,
} from '@/core/playlist/access';

const playlist = (overrides: Partial<{ owner?: string; readonly?: boolean }> = {}) => ({
  owner: 'laila',
  readonly: false,
  ...overrides,
});

describe('playlist access', () => {
  it('allows the owner to edit', () => {
    expect(canEditPlaylist(playlist(), 'laila')).toBe(true);
  });

  it('allows playlists without an owner', () => {
    expect(canEditPlaylist(playlist({ owner: undefined }), 'laila')).toBe(true);
  });

  it('rejects another user', () => {
    expect(canEditPlaylist(playlist({ owner: 'someone' }), 'laila')).toBe(false);
  });

  it('rejects synced and smart playlists', () => {
    expect(canEditPlaylist(playlist({ readonly: true }), 'laila')).toBe(false);
  });

  it('rejects writes while offline', () => {
    expect(canEditPlaylist(playlist(), 'laila', { offline: true })).toBe(false);
  });

  it('rejects an unauthenticated user', () => {
    expect(canEditPlaylist(playlist(), undefined)).toBe(false);
  });

  it('uses the same rule for delete', () => {
    expect(canDeletePlaylist(playlist(), 'laila')).toBe(true);
    expect(canDeletePlaylist(playlist({ readonly: true }), 'laila')).toBe(false);
  });
});
