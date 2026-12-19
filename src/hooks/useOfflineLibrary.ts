import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { Album, Artist, Genre, Playlist, Track } from '@/core/models';
import type { OfflineCursor } from '@/core/offline/repository';
import { offlineRepository } from '@/services/offlineRepository';
import { useOfflineHydrated, useOfflineRevision } from '@/stores/offline';

const EMPTY_TRACKS: Track[] = [];
const EMPTY_ALBUMS: Album[] = [];
const EMPTY_ARTISTS: Artist[] = [];
const EMPTY_PLAYLISTS: Playlist[] = [];
const EMPTY_GENRES: Genre[] = [];

export interface OfflineQuery<T> {
  data: T;
  loading: boolean;
}

/**
 * Repository-backed read. The store revision is part of the query key, so a
 * completed download or removal invalidates every offline list exactly once.
 */
function useOfflineQuery<T>(
  key: string,
  loader: () => Promise<T>,
  initial: T,
  enabled = true,
): OfflineQuery<T> {
  const revision = useOfflineRevision();
  const hydrated = useOfflineHydrated();
  const query = useQuery({
    queryKey: ['offline', key, revision],
    queryFn: loader,
    enabled: enabled && hydrated,
    networkMode: 'always',
    staleTime: Infinity,
    gcTime: 0,
  });
  return {
    data: (query.data as T | undefined) ?? initial,
    loading: enabled && (!hydrated || query.isPending || query.isFetching),
  };
}

export function useOfflineAlbums(enabled = true): OfflineQuery<Album[]> {
  return useOfflineQuery('albums', () => offlineRepository.listAlbums(), EMPTY_ALBUMS, enabled);
}

export function useOfflineAlbum(id: string | undefined): OfflineQuery<Album | null> {
  return useOfflineQuery(
    `album:${id ?? ''}`,
    () => (id ? offlineRepository.getAlbum(id) : Promise.resolve(null)),
    null,
    Boolean(id),
  );
}

export function useOfflineArtists(enabled = true): OfflineQuery<Artist[]> {
  return useOfflineQuery('artists', () => offlineRepository.listArtists(), EMPTY_ARTISTS, enabled);
}

export function useOfflineArtist(id: string | undefined): OfflineQuery<Artist | null> {
  return useOfflineQuery(
    `artist:${id ?? ''}`,
    () => (id ? offlineRepository.getArtist(id) : Promise.resolve(null)),
    null,
    Boolean(id),
  );
}

export function useOfflinePlaylists(enabled = true): OfflineQuery<Playlist[]> {
  return useOfflineQuery(
    'playlists',
    () => offlineRepository.listPlaylists(),
    EMPTY_PLAYLISTS,
    enabled,
  );
}

export function useOfflinePlaylist(id: string | undefined): OfflineQuery<Playlist | null> {
  return useOfflineQuery(
    `playlist:${id ?? ''}`,
    () => (id ? offlineRepository.getPlaylist(id) : Promise.resolve(null)),
    null,
    Boolean(id),
  );
}

export function useOfflineGenres(enabled = true): OfflineQuery<Genre[]> {
  return useOfflineQuery('genres', () => offlineRepository.listGenres(), EMPTY_GENRES, enabled);
}

export function useOfflineTracksByGenre(genre: string): OfflineQuery<Track[]> {
  return useOfflineQuery(
    `genre:${genre}`,
    () => offlineRepository.listTracksByGenre(genre),
    EMPTY_TRACKS,
    Boolean(genre),
  );
}

export function useOfflineTracks(enabled = true): OfflineQuery<Track[]> {
  return useOfflineQuery('tracks', () => offlineRepository.listAllTracks(), EMPTY_TRACKS, enabled);
}

export function useOfflineStarredTracks(enabled = true): OfflineQuery<Track[]> {
  return useOfflineQuery(
    'starred',
    () => offlineRepository.listStarredTracks(),
    EMPTY_TRACKS,
    enabled,
  );
}

export function useOfflineSearch(query: string, enabled = true): OfflineQuery<Track[]> {
  return useOfflineQuery(
    `search:${query}`,
    () => offlineRepository.searchTracks(query),
    EMPTY_TRACKS,
    enabled && query.trim().length > 0,
  );
}

export interface OfflineDownloadPageState {
  items: Awaited<ReturnType<typeof offlineRepository.listDownloads>>['items'];
  hasMore: boolean;
  loading: boolean;
  loadMore: () => void;
}

/**
 * Keyset-paged Downloads list. A store revision (new completion, removal)
 * refetches the pages; scrolling appends the next cursor page.
 */
export function useOfflineDownloadPage(looseOnly: boolean): OfflineDownloadPageState {
  const revision = useOfflineRevision();
  const hydrated = useOfflineHydrated();
  const query = useInfiniteQuery({
    queryKey: ['offline', 'downloads', looseOnly, revision],
    queryFn: ({ pageParam }) =>
      offlineRepository.listDownloads({
        after: pageParam,
        limit: 50,
        looseOnly,
      }),
    initialPageParam: null as OfflineCursor | null,
    getNextPageParam: (last) => last.next,
    enabled: hydrated,
    networkMode: 'always',
    staleTime: Infinity,
    gcTime: 0,
  });
  return {
    items: query.data?.pages.flatMap((page) => page.items) ?? [],
    hasMore: Boolean(query.hasNextPage),
    loading: !hydrated || query.isFetching,
    loadMore: () => {
      if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
    },
  };
}
