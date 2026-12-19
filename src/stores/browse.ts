import { create } from 'zustand';

export type LibraryTab = 'albums' | 'artists' | 'playlists' | 'genres' | 'mixes';

export interface LibraryScroll {
  offset: number;
  columns: number;
}

interface BrowseState {
  /** Dedicated Search screen (session only). */
  searchInput: string;
  searchQuery: string;
  searchDeep: boolean;
  /** Library tab and its search field. */
  librarySearch: string;
  libraryTab: LibraryTab;
  /** Selected mood inside the Mixes tab; null means all mixes. */
  libraryMix: string | null;
  libraryScroll: Partial<Record<LibraryTab, LibraryScroll>>;
  /** Search text per playlist id. */
  playlistFilters: Record<string, string>;
  /** Session-only, newest first, max 8. */
  recentSearches: string[];
  setSearchInput: (input: string) => void;
  setSearchQuery: (query: string) => void;
  setSearchDeep: (deep: boolean) => void;
  setLibrarySearch: (query: string) => void;
  setLibraryTab: (tab: LibraryTab) => void;
  setLibraryMix: (mix: string | null) => void;
  setLibraryScroll: (tab: LibraryTab, scroll: LibraryScroll) => void;
  setPlaylistFilter: (playlistId: string, query: string) => void;
  addRecentSearch: (query: string) => void;
  removeRecentSearch: (query: string) => void;
  clearRecentSearches: () => void;
}

const RECENT_SEARCH_LIMIT = 8;

/**
 * Transient browse state: search text, the last Library tab and scroll
 * positions. Nothing here is persisted; navigating away and back restores the
 * session, but an app restart starts clean.
 */
export const useBrowseStore = create<BrowseState>((set) => ({
  searchInput: '',
  searchQuery: '',
  searchDeep: false,
  librarySearch: '',
  libraryTab: 'albums',
  libraryMix: null,
  libraryScroll: {},
  playlistFilters: {},
  recentSearches: [],
  setSearchInput: (searchInput) => set({ searchInput }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setSearchDeep: (searchDeep) => set({ searchDeep }),
  setLibrarySearch: (librarySearch) => set({ librarySearch }),
  setLibraryTab: (libraryTab) => set({ libraryTab }),
  setLibraryMix: (libraryMix) => set({ libraryMix }),
  setLibraryScroll: (tab, scroll) =>
    set((state) => ({ libraryScroll: { ...state.libraryScroll, [tab]: scroll } })),
  setPlaylistFilter: (playlistId, query) =>
    set((state) => {
      const playlistFilters = { ...state.playlistFilters };
      if (query) playlistFilters[playlistId] = query;
      else delete playlistFilters[playlistId];
      return { playlistFilters };
    }),
  addRecentSearch: (query) => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    set((state) => {
      const lowered = trimmed.toLowerCase();
      const next = [
        trimmed,
        ...state.recentSearches.filter((item) => item.toLowerCase() !== lowered),
      ].slice(0, RECENT_SEARCH_LIMIT);
      return { recentSearches: next };
    });
  },
  removeRecentSearch: (query) =>
    set((state) => ({
      recentSearches: state.recentSearches.filter((item) => item !== query),
    })),
  clearRecentSearches: () => set({ recentSearches: [] }),
}));
