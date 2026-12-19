import { beforeEach, describe, expect, it } from 'vitest';
import { useBrowseStore } from '@/stores/browse';

beforeEach(() => {
  useBrowseStore.setState({
    searchInput: '',
    searchQuery: '',
    searchDeep: false,
    librarySearch: '',
    libraryTab: 'albums',
    libraryMix: null,
    libraryScroll: {},
    playlistFilters: {},
    recentSearches: [],
  });
});

describe('browse state', () => {
  it('keeps recent searches newest first and deduplicated', () => {
    const store = useBrowseStore.getState();
    store.addRecentSearch('ambient');
    store.addRecentSearch('jazz');
    store.addRecentSearch('AMBIENT');
    expect(useBrowseStore.getState().recentSearches).toEqual(['AMBIENT', 'jazz']);
  });

  it('caps recent searches at eight and ignores tiny queries', () => {
    const store = useBrowseStore.getState();
    for (let index = 0; index < 12; index += 1) store.addRecentSearch(`query ${index}`);
    store.addRecentSearch('a');
    expect(useBrowseStore.getState().recentSearches).toHaveLength(8);
    expect(useBrowseStore.getState().recentSearches[0]).toBe('query 11');
  });

  it('stores and clears per-playlist filters', () => {
    const store = useBrowseStore.getState();
    store.setPlaylistFilter('pl-1', 'slow');
    store.setPlaylistFilter('pl-2', 'night');
    expect(useBrowseStore.getState().playlistFilters).toEqual({
      'pl-1': 'slow',
      'pl-2': 'night',
    });
    store.setPlaylistFilter('pl-1', '');
    expect(useBrowseStore.getState().playlistFilters).toEqual({ 'pl-2': 'night' });
  });

  it('stores the last tab and scroll positions', () => {
    const store = useBrowseStore.getState();
    store.setLibraryTab('playlists');
    store.setLibraryScroll('albums', { offset: 640, columns: 4 });
    expect(useBrowseStore.getState().libraryTab).toBe('playlists');
    expect(useBrowseStore.getState().libraryScroll.albums).toEqual({
      offset: 640,
      columns: 4,
    });
  });

  it('stores the selected mix filter', () => {
    const store = useBrowseStore.getState();
    store.setLibraryMix('morning');
    expect(useBrowseStore.getState().libraryMix).toBe('morning');
    store.setLibraryMix(null);
    expect(useBrowseStore.getState().libraryMix).toBeNull();
  });
});
