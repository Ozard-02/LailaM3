import { LinearGradient } from 'expo-linear-gradient';
import { VirtualList } from '@/components/VirtualList';
import { useRouter } from 'expo-router';
import {
  Disc3,
  ListMusic,
  Mic2,
  Plus,
  Search as SearchIcon,
  Sparkles,
  Tags,
  X,
} from '@/ui/icons';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import type { Album, Artist, Genre, Playlist, Track } from '@/core/models';
import { filterSearch } from '@/core/search/text';
import { useSearchIndex } from '@/hooks/useSearchIndex';
import { AlbumCard } from '@/components/AlbumCard';
import { ArtistRow } from '@/components/ArtistRow';
import { FavouriteCard } from '@/components/FavouriteCard';
import { OfflineNotice } from '@/components/OfflineNotice';
import { PasswordSheet } from '@/components/PasswordSheet';
import { PlaylistCard } from '@/components/PlaylistCard';
import { PageHeading } from '@/components/PageHeading';
import { PlaylistNameSheet } from '@/components/PlaylistNameSheet';
import { Screen } from '@/components/Screen';
import { TrackMoreSheet } from '@/components/TrackMoreSheet';
import { TrackRow } from '@/components/TrackRow';
import { isMixPlaylist, mixMood, mixMoodLabel } from '@/core/playlist/mixes';
import { isSmartPlaylist } from '@/core/playlist/smart';
import { createPlaylist } from '@/core/subsonic/client';
import { invalidatePlaylistQueries } from '@/services/query';
import { useAlbumPages, useArtists, useGenres, usePlaylists, useSearch } from '@/hooks/useLibrary';
import { useBottomChromeInset } from '@/hooks/useBottomChromeInset';
import { useGenerateMixes } from '@/hooks/useGenerateMixes';
import {
  useOfflineAlbums,
  useOfflineArtists,
  useOfflineGenres,
  useOfflinePlaylists,
  useOfflineSearch,
} from '@/hooks/useOfflineLibrary';
import { useAuthStore } from '@/stores/auth';
import { useBrowseStore, type LibraryTab as Tab } from '@/stores/browse';
import { useEffectiveOffline } from '@/stores/offline';
import { usePlayerStore } from '@/stores/player';
import { useUIStore } from '@/stores/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { ErrorNotice } from '@/ui/ErrorNotice';
import { ErrorState } from '@/ui/ErrorState';
import { IconButton } from '@/ui/IconButton';
import { Input } from '@/ui/Input';
import { Pill } from '@/ui/Pill';
import { Skeleton } from '@/ui/Skeleton';
import { Text } from '@/ui/Text';
import { buildSearchItems, chunk, searchItemKey, type SearchItem } from '@/utils/searchItems';

const GAP = 16;
const MIN_CARD = 150;
// Module scope keeps the identity stable, so the search index is rebuilt only
// when the data (or pinyin) changes, not on every render.
const albumValues = (album: Album) => [album.name, album.artist];
const artistValues = (artist: Artist) => [artist.name];
const playlistValues = (playlist: Playlist) => [playlist.name, playlist.owner, playlist.comment];
const genreValues = (genre: Genre) => [genre.name];

const TABS: { key: Tab; label: string; icon: typeof Disc3 }[] = [
  { key: 'albums', label: 'Albums', icon: Disc3 },
  { key: 'artists', label: 'Artists', icon: Mic2 },
  { key: 'playlists', label: 'Playlists', icon: ListMusic },
  { key: 'genres', label: 'Genres', icon: Tags },
  { key: 'mixes', label: 'Mixes', icon: Sparkles },
];

function columnsFor(width: number): number {
  return Math.max(2, Math.floor((width + GAP) / (MIN_CARD + GAP)));
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Map<string, T>();
  for (const item of items) if (!seen.has(item.id)) seen.set(item.id, item);
  return [...seen.values()];
}

type PlaylistEntry =
  | { kind: 'favourite' }
  | { kind: 'playlist'; playlist: Playlist };

type LibraryRow =
  | SearchItem
  | { kind: 'browseAlbumRow'; albums: Album[] }
  | { kind: 'browsePlaylistRow'; items: PlaylistEntry[] }
  | { kind: 'browseGenreRow'; genres: Genre[] };

/** Stable keys across tab/search updates so one list can own the header. */
function libraryRowKey(item: LibraryRow): string {
  switch (item.kind) {
    case 'browseAlbumRow':
      return `browse-albums:${item.albums[0]?.id ?? 'row'}`;
    case 'browsePlaylistRow': {
      const first = item.items[0];
      const id = first?.kind === 'favourite' ? 'favourite' : first?.playlist.id;
      return `browse-playlists:${id ?? 'row'}`;
    }
    case 'browseGenreRow':
      return `browse-genres:${item.genres[0]?.name ?? 'row'}`;
    default:
      return searchItemKey(item);
  }
}

function libraryRowType(item: LibraryRow): string {
  return item.kind;
}

export default function LibraryScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [bodyWidth, setBodyWidth] = useState(0);
  const tab = useBrowseStore((state) => state.libraryTab);
  const setTab = useBrowseStore((state) => state.setLibraryTab);
  const mixFilter = useBrowseStore((state) => state.libraryMix);
  const setMixFilter = useBrowseStore((state) => state.setLibraryMix);
  const search = useBrowseStore((state) => state.librarySearch);
  const setSearch = useBrowseStore((state) => state.setLibrarySearch);
  const [songQuery, setSongQuery] = useState(search);
  const [moreTrack, setMoreTrack] = useState<Track | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const searchRef = useRef<ComponentRef<typeof TextInput>>(null);
  const searchFocusRequest = useUIStore((state) => state.searchFocusRequest);
  const showToast = useUIStore((state) => state.showToast);
  const server = useAuthStore((state) => state.server);
  const mixes = useGenerateMixes();
  const [mixPasswordDismissed, setMixPasswordDismissed] = useState(false);
  const lastMixResult = useRef<typeof mixes.result>(null);
  const mixPasswordVisible =
    mixes.state === 'needs-password' && !mixPasswordDismissed;

  useEffect(() => {
    if (mixes.state !== 'ready' || !mixes.result) return;
    if (mixes.result === lastMixResult.current) return;
    lastMixResult.current = mixes.result;
    const { created, updated, unchanged, failed } = mixes.result;
    const changed = created + updated;
    showToast({
      message: failed.length
        ? `Mixes: ${changed} updated, ${failed.length} failed.`
        : changed
          ? `Mixes: ${created} created, ${updated} updated.`
          : unchanged > 0
            ? 'Mixes are already up to date.'
            : 'No mixes changed.',
      tone: failed.length ? 'error' : 'success',
    });
  }, [mixes.state, mixes.result, showToast]);
  const albums = useAlbumPages('alphabeticalByName', 120);
  const artists = useArtists();
  const playlists = usePlaylists();
  const genres = useGenres();
  const offline = useEffectiveOffline();
  const offlineAlbumsQuery = useOfflineAlbums(offline);
  const offlineArtistsQuery = useOfflineArtists(offline);
  const offlinePlaylistsQuery = useOfflinePlaylists(offline);
  const offlineGenresQuery = useOfflineGenres(offline);
  const playTracks = usePlayerStore((state) => state.playTracks);
  const chromeInset = useBottomChromeInset();
  const savedScroll = (target: Tab, columns: number): number => {
    const saved = useBrowseStore.getState().libraryScroll[target];
    return saved && saved.columns === columns ? saved.offset : 0;
  };
  const recordScroll = (target: Tab, columns: number) => (offset: number) => {
    useBrowseStore.getState().setLibraryScroll(target, { offset, columns });
  };

  const horizontalPadding = width < 600 ? 16 : 28;
  // `Screen` sits beside a sidebar/rail on wide layouts; the window width is
  // larger than the real content width and produced overlapping album cards.
  const available =
    bodyWidth > 0
      ? Math.max(0, bodyWidth - horizontalPadding * 2)
      : Math.max(0, Math.min(width, 1480) - horizontalPadding * 2);
  const albumColumns = columnsFor(available);
  const albumCardWidth = (available - GAP * (albumColumns - 1)) / albumColumns;
  const playlistColumns = albumColumns;
  const playlistCardWidth = (available - GAP * (playlistColumns - 1)) / playlistColumns;
  const genreColumns = Math.max(2, Math.floor((available + 8) / 168));
  const genreCardWidth = (available - 8 * (genreColumns - 1)) / genreColumns;

  const albumData = useMemo(
    () => (offline ? offlineAlbumsQuery.data : (albums.data?.pages.flat() ?? [])),
    [offline, offlineAlbumsQuery.data, albums.data],
  );
  const artistData = useMemo(
    () => (offline ? offlineArtistsQuery.data : (artists.data ?? [])),
    [offline, offlineArtistsQuery.data, artists.data],
  );
  const playlistData = useMemo(
    () => (offline ? offlinePlaylistsQuery.data : (playlists.data ?? [])),
    [offline, offlinePlaylistsQuery.data, playlists.data],
  );
  const libraryPlaylists = useMemo(
    () => playlistData.filter((playlist) => !isSmartPlaylist(playlist)),
    [playlistData],
  );
  const mixPlaylists = useMemo(
    () => playlistData.filter(isMixPlaylist),
    [playlistData],
  );
  const mixMoods = useMemo(() => {
    const moods = new Map<string, string>();
    for (const playlist of mixPlaylists) {
      const mood = mixMood(playlist);
      if (mood && mood !== 'mix') moods.set(mood, mixMoodLabel(mood));
    }
    return [...moods.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [mixPlaylists]);
  const activeMix =
    mixFilter && mixMoods.some(([key]) => key === mixFilter) ? mixFilter : null;
  const filteredMixes = useMemo(
    () =>
      activeMix
        ? mixPlaylists.filter((playlist) => mixMood(playlist) === activeMix)
        : mixPlaylists,
    [activeMix, mixPlaylists],
  );
  const genreData = useMemo(
    () => (offline ? offlineGenresQuery.data : (genres.data ?? [])),
    [offline, offlineGenresQuery.data, genres.data],
  );

  useEffect(() => {
    if (songQuery === search) return;
    const timer = setTimeout(() => setSongQuery(search), 320);
    return () => clearTimeout(timer);
  }, [search, songQuery]);

  useEffect(() => {
    if (searchFocusRequest <= 0) return;
    // The header now stays mounted in the persistent list, so one immediate
    // focus (plus one next-frame retry against RouteFocus) is enough; the old
    // 20-attempt loop could steal focus back for a full second.
    const focus = () => searchRef.current?.focus();
    focus();
    const frame = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(frame);
  }, [searchFocusRequest]);

  const songSearch = useSearch(offline ? '' : songQuery);
  const offlineSongSearch = useOfflineSearch(songQuery, offline);
  const query = search.trim();
  const searching = query.length > 0;

  // Haystacks are folded once per data change; filtering per keystroke is a
  // plain `includes` scan instead of re-normalising the whole library.
  const albumIndex = useSearchIndex(albumData, albumValues);
  const artistIndex = useSearchIndex(artistData, artistValues);
  const playlistIndex = useSearchIndex(libraryPlaylists, playlistValues);
  const genreIndex = useSearchIndex(genreData, genreValues);

  // `search3` covers the whole library; the local filter only sees the pages
  // already loaded (and downloaded albums offline). Merge both, server first.
  const filtered = useMemo(() => {
    const albums = searching
      ? uniqueById([
          ...(!offline ? (songSearch.data?.albums ?? []) : []),
          ...filterSearch(albumIndex, query),
        ])
      : albumData;
    const artists = searching
      ? uniqueById([
          ...(!offline ? (songSearch.data?.artists ?? []) : []),
          ...filterSearch(artistIndex, query),
        ])
      : artistData;
    const playlists = searching ? filterSearch(playlistIndex, query) : libraryPlaylists;
    const genres = searching ? filterSearch(genreIndex, query) : genreData;
    const songs = searching
      ? offline
        ? offlineSongSearch.data
        : (songSearch.data?.songs ?? [])
      : [];
    return { albums, artists, playlists, genres, songs };
  }, [
    searching,
    offline,
    songSearch.data,
    albumIndex,
    artistIndex,
    playlistIndex,
    genreIndex,
    query,
    albumData,
    artistData,
    libraryPlaylists,
    genreData,
    offlineSongSearch.data,
  ]);
  const {
    albums: filteredAlbums,
    artists: filteredArtists,
    playlists: filteredPlaylists,
    genres: filteredGenres,
    songs: filteredSongs,
  } = filtered;
  const resultCount =
    filteredAlbums.length +
    filteredArtists.length +
    filteredPlaylists.length +
    filteredGenres.length +
    filteredSongs.length;
  const playlistItems = useMemo<PlaylistEntry[]>(() => {
    if (tab === 'mixes') {
      return filteredMixes.map((playlist) => ({
        kind: 'playlist' as const,
        playlist,
      }));
    }
    return [
      { kind: 'favourite' as const },
      ...playlistData
        .filter((playlist) => !isMixPlaylist(playlist))
        .map((playlist) => ({ kind: 'playlist' as const, playlist })),
    ];
  }, [tab, filteredMixes, playlistData]);
  const albumRows = useMemo<LibraryRow[]>(
    () =>
      chunk(albumData, albumColumns).map((albums) => ({
        kind: 'browseAlbumRow' as const,
        albums,
      })),
    [albumData, albumColumns],
  );
  const artistRows = useMemo<LibraryRow[]>(
    () => artistData.map((artist) => ({ kind: 'artist' as const, artist })),
    [artistData],
  );
  const playlistRows = useMemo<LibraryRow[]>(
    () =>
      chunk(playlistItems, playlistColumns).map((items) => ({
        kind: 'browsePlaylistRow' as const,
        items,
      })),
    [playlistItems, playlistColumns],
  );
  const genreRows = useMemo<LibraryRow[]>(
    () =>
      chunk(genreData, genreColumns).map((genres) => ({
        kind: 'browseGenreRow' as const,
        genres,
      })),
    [genreData, genreColumns],
  );
  const offlineListLoading =
    offlineAlbumsQuery.loading ||
    offlineArtistsQuery.loading ||
    offlinePlaylistsQuery.loading ||
    offlineGenresQuery.loading;
  const searchLoading = offline
    ? offlineListLoading || offlineSongSearch.loading
    : albums.isLoading ||
      artists.isLoading ||
      playlists.isLoading ||
      genres.isLoading ||
      songSearch.isLoading;
  const searchError =
    albums.isError || artists.isError || playlists.isError || genres.isError || songSearch.isError;
  const searchItems = useMemo<SearchItem[]>(() => {
    if (!searching) return [];
    const items = buildSearchItems({
      songs: filteredSongs,
      albums: filteredAlbums,
      artists: filteredArtists,
      playlists: filteredPlaylists,
      genres: filteredGenres,
      albumColumns,
      playlistColumns,
    });
    if (searchError) items.push({ kind: 'error' });
    else if (searchLoading) items.push({ kind: 'loading' });
    else if (resultCount === 0) items.push({ kind: 'empty' });
    if (resultCount > 0) items.push({ kind: 'count', count: resultCount });
    return items;
  }, [
    searching,
    filteredSongs,
    filteredAlbums,
    filteredArtists,
    filteredPlaylists,
    filteredGenres,
    albumColumns,
    playlistColumns,
    searchError,
    searchLoading,
    resultCount,
  ]);

  const activeRows: LibraryRow[] = searching
    ? searchItems
    : tab === 'albums'
      ? albumRows
      : tab === 'artists'
        ? artistRows
        : tab === 'playlists' || tab === 'mixes'
          ? playlistRows
          : genreRows;
  const activeColumns = searching
    ? 1
    : tab === 'albums'
      ? albumColumns
      : tab === 'artists'
        ? 1
        : tab === 'playlists' || tab === 'mixes'
          ? playlistColumns
          : genreColumns;
  const listScrollKey = searching ? 'search' : `${tab}:${activeColumns}`;
  const listInitialOffset = searching ? 0 : savedScroll(tab, activeColumns);

  const mixActionLabel =
    mixes.state === 'loading'
      ? 'Generating…'
      : mixes.state === 'needs-password'
        ? 'Enter password'
        : mixes.state === 'error'
          ? 'Try again'
          : mixPlaylists.length > 0
            ? 'Refresh mixes'
            : 'Generate mixes';

  const runMixGeneration = () => {
    setMixPasswordDismissed(false);
    if (mixes.state === 'needs-password') return;
    if (mixes.state === 'error') {
      mixes.retry();
      return;
    }
    void mixes.generate();
  };

  const createAndOpen = async (name: string) => {
    if (!server) return;
    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await createPlaylist(server, { name });
      invalidatePlaylistQueries();
      setCreateOpen(false);
      if (created?.id) {
        router.push(`/(main)/playlist/${created.id}` as never);
      } else {
        showToast({ message: `Created “${name}”.`, tone: 'success' });
      }
    } catch (cause) {
      setCreateError(
        cause instanceof Error ? cause.message : 'Could not create the playlist.',
      );
    } finally {
      setCreateBusy(false);
    }
  };

  const pageHeader = (
    <View style={styles.pageHeader}>
      <PageHeading
        title="Library"
        subtitle={
          offline
            ? 'Downloaded music only, no server needed.'
            : 'Everything on your server, one quiet shelf.'
        }
        subtitleVariant="caption"
      />
      <OfflineNotice />
      <Input
        inputRef={searchRef}
        placeholder="Search your library"
        value={search}
        onChangeText={setSearch}
        trailing={
          search ? (
            <IconButton label="Clear library search" size={28} onPress={() => setSearch('')}>
              <X size={16} color={theme.colors.textTertiary} />
            </IconButton>
          ) : (
            <SearchIcon size={18} color={theme.colors.textTertiary} />
          )
        }
      />
      {searching ? null : (
        <>
          <View style={styles.filtersWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filters}
              style={styles.filtersScroll}
            >
              {TABS.map((item) => {
              const Icon = item.icon;
              return (
                <Pill
                  key={item.key}
                  label={item.label}
                  selected={tab === item.key}
                  onPress={() => setTab(item.key)}
                  icon={
                    <Icon
                      size={14}
                      color={
                        tab === item.key ? theme.colors.background : theme.colors.textSecondary
                      }
                    />
                  }
                />
              );
              })}
            </ScrollView>
            {width < 600 ? (
              <LinearGradient
                colors={[theme.colors.background, 'transparent']}
                start={{ x: 1, y: 0 }}
                end={{ x: 0, y: 0 }}
                style={styles.filtersFade}
                pointerEvents="none"
              />
            ) : null}
          </View>
          {tab === 'mixes' && mixMoods.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filters}
              style={styles.filtersScroll}
            >
              <Pill
                label="All mixes"
                selected={activeMix === null}
                onPress={() => setMixFilter(null)}
              />
              {mixMoods.map(([key, label]) => (
                <Pill
                  key={key}
                  label={label}
                  selected={activeMix === key}
                  onPress={() => setMixFilter(key)}
                />
              ))}
            </ScrollView>
          ) : null}
          {tab === 'mixes' ? (
            <View style={styles.mixActions}>
              <Button
                label={mixActionLabel}
                size="sm"
                icon={<Sparkles size={15} color="#fff" />}
                onPress={runMixGeneration}
                loading={mixes.state === 'loading'}
                disabled={offline || mixes.state === 'loading'}
              />
              {mixes.state === 'loading' && mixes.progress ? (
                <Text variant="caption" tone="secondary">
                  {mixes.progress}
                </Text>
              ) : null}
              {offline ? (
                <Text variant="caption" tone="secondary">
                  Connect to generate mixes from your listening history.
                </Text>
              ) : null}
              {mixes.state === 'error' && mixes.error ? (
                <ErrorNotice message={mixes.error} focus={false} />
              ) : null}
            </View>
          ) : null}
          {tab === 'playlists' && !offline ? (
            <View style={styles.playlistActions}>
              <Button
                label="New playlist"
                size="sm"
                icon={<Plus size={15} color="#fff" />}
                onPress={() => {
                  setCreateError(null);
                  setCreateOpen(true);
                }}
              />
            </View>
          ) : null}
        </>
      )}
    </View>
  );

  const renderRow = ({ item }: { item: LibraryRow }) => {
    switch (item.kind) {
      case 'browseAlbumRow':
        return (
          <View style={styles.browseAlbumRow}>
            {item.albums.map((album) => (
              <AlbumCard key={album.id} album={album} width={albumCardWidth} />
            ))}
          </View>
        );
      case 'browsePlaylistRow':
        return (
          <View style={styles.browsePlaylistRow}>
            {item.items.map((entry) =>
              entry.kind === 'favourite' ? (
                <View key="favourite" style={{ width: playlistCardWidth }}>
                  <FavouriteCard width={playlistCardWidth} />
                </View>
              ) : (
                <View key={entry.playlist.id} style={{ width: playlistCardWidth }}>
                  <PlaylistCard playlist={entry.playlist} width={playlistCardWidth} />
                </View>
              ),
            )}
          </View>
        );
      case 'browseGenreRow':
        return (
          <View style={styles.browseGenreRow}>
            {item.genres.map((genre) => (
              <View key={genre.name} style={{ width: genreCardWidth }}>
                <Pill
                  label={`${genre.name}${genre.songCount ? ` · ${genre.songCount}` : ''}`}
                  onPress={() =>
                    router.push(`/(main)/genre/${encodeURIComponent(genre.name)}` as never)
                  }
                />
              </View>
            ))}
          </View>
        );
      case 'section':
        return (
          <Text variant="title" style={styles.sectionTitle}>
            {item.title}
          </Text>
        );
      case 'song':
        return (
          <TrackRow
            track={item.track}
            index={item.index}
            onPlay={() => void playTracks(filteredSongs, item.index)}
            onMore={() => setMoreTrack(item.track)}
          />
        );
      case 'albumRow':
        return (
          <View style={[styles.grid, styles.searchRow]}>
            {item.albums.map((album) => (
              <AlbumCard key={album.id} album={album} width={albumCardWidth} />
            ))}
          </View>
        );
      case 'artist':
        return <ArtistRow artist={item.artist} />;
      case 'playlistRow':
        return (
          <View style={[styles.grid, styles.searchRow]}>
            {item.playlists.map((playlist) => (
              <PlaylistCard
                key={playlist.id}
                playlist={playlist}
                width={playlistCardWidth}
              />
            ))}
          </View>
        );
      case 'genres':
        return (
          <View style={[styles.genreGrid, styles.searchRow]}>
            {item.genres.map((genre) => (
              <Pill
                key={genre.name}
                label={`${genre.name}${genre.songCount ? ` · ${genre.songCount}` : ''}`}
                onPress={() =>
                  router.push(`/(main)/genre/${encodeURIComponent(genre.name)}` as never)
                }
              />
            ))}
          </View>
        );
      case 'notice':
        return (
          <Text variant="caption" tone="tertiary">
            {item.text}
          </Text>
        );
      case 'loading':
        return (
          <View style={styles.listSkeletons}>
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton
                key={index}
                style={{ width: '100%', height: 58, borderRadius: theme.radius.card }}
              />
            ))}
          </View>
        );
      case 'error':
        return (
          <ErrorState
            title="Search failed"
            message={
              songSearch.error instanceof Error
                ? songSearch.error.message
                : 'The server could not answer this search.'
            }
            onRetry={() => void songSearch.refetch()}
          />
        );
      case 'empty':
        return (
          <EmptyState
            title="No matches"
            message={`Nothing in your library matches “${search.trim()}”.`}
          />
        );
      case 'count':
        return (
          <Text variant="caption" tone="tertiary">
            {item.count} {item.count === 1 ? 'result' : 'results'}
          </Text>
        );
      default:
        return null;
    }
  };

  const renderListEmpty = searching ? null : tab === 'albums' ? (
    !offline && albums.isError ? (
      <ErrorState
        title="Could not load albums"
        message={
          albums.error instanceof Error
            ? albums.error.message
            : 'The server did not return the album list.'
        }
        onRetry={() => void albums.refetch()}
      />
    ) : (offline && offlineAlbumsQuery.loading) || (!offline && albums.isLoading) ? (
      <View style={styles.grid}>
        {Array.from({ length: 12 }).map((_, index) => (
          <Skeleton
            key={index}
            style={{
              width: albumCardWidth,
              height: albumCardWidth + 50,
              borderRadius: theme.radius.card,
            }}
          />
        ))}
      </View>
    ) : (
      <EmptyState
        title={offline ? 'No downloaded albums' : 'No albums'}
        message={
          offline
            ? 'Download an album from the server to see it here.'
            : 'Check the server connection or scan your library.'
        }
      />
    )
  ) : tab === 'artists' ? (
    !offline && artists.isError ? (
      <ErrorState
        title="Could not load artists"
        message={
          artists.error instanceof Error
            ? artists.error.message
            : 'The server did not return the artist list.'
        }
        onRetry={() => void artists.refetch()}
      />
    ) : (offline && offlineArtistsQuery.loading) || (!offline && artists.isLoading) ? (
      <View style={styles.listSkeletons}>
        {Array.from({ length: 10 }).map((_, index) => (
          <Skeleton
            key={index}
            style={{ width: '100%', height: 68, borderRadius: theme.radius.card }}
          />
        ))}
      </View>
    ) : (
      <EmptyState title={offline ? 'No downloaded artists' : 'No artists'} />
    )
  ) : tab === 'playlists' || tab === 'mixes' ? (
    !offline && playlists.isError ? (
      <ErrorState
        title="Could not load playlists"
        message={
          playlists.error instanceof Error
            ? playlists.error.message
            : 'The server did not return the playlist list.'
        }
        onRetry={() => void playlists.refetch()}
      />
    ) : (offline && offlinePlaylistsQuery.loading) || (!offline && playlists.isLoading) ? (
      <View style={styles.grid}>
        {Array.from({ length: 8 }).map((_, index) => (
          <Skeleton
            key={index}
            style={{
              width: playlistCardWidth,
              height: playlistCardWidth + 50,
              borderRadius: theme.radius.card,
            }}
          />
        ))}
      </View>
    ) : tab === 'mixes' ? (
      <EmptyState
        title={offline ? 'No downloaded mixes' : 'No mixes yet'}
        message={
          offline
            ? 'Download a mix while online to see it here.'
            : 'Generate mood mixes from your listening history, or open the smart playlists already on your server.'
        }
      />
    ) : (
      <EmptyState
        title={offline ? 'No downloaded playlists' : 'No playlists'}
        message={
          offline
            ? 'Download a playlist while online to see it here.'
            : 'Create a playlist here, then add tracks from an album or search.'
        }
        action={
          !offline ? (
            <Button
              label="New playlist"
              size="sm"
              icon={<Plus size={15} color="#fff" />}
              onPress={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            />
          ) : undefined
        }
      />
    )
  ) : !offline && genres.isError ? (
    <ErrorState
      title="Could not load genres"
      message={
        genres.error instanceof Error
          ? genres.error.message
          : 'The server did not return the genre list.'
      }
      onRetry={() => void genres.refetch()}
    />
  ) : (offline && offlineGenresQuery.loading) || (!offline && genres.isLoading) ? (
    <View style={styles.listSkeletons}>
      {Array.from({ length: 10 }).map((_, index) => (
        <Skeleton
          key={index}
          style={{ width: '100%', height: 56, borderRadius: theme.radius.card }}
        />
      ))}
    </View>
  ) : (
    <EmptyState
      title={offline ? 'No downloaded genres' : 'No genres'}
      message={
        offline
          ? 'Genres appear when downloaded tracks have tags.'
          : 'Navidrome exposes genres when your files have tags.'
      }
    />
  );

  const renderListFooter =
    !searching && !offline && tab === 'albums' && albums.hasNextPage ? (
      <Button
        label="Load more albums"
        size="sm"
        variant="secondary"
        loading={albums.isFetchingNextPage}
        onPress={() => void albums.fetchNextPage()}
        style={styles.loadMore}
      />
    ) : null;

  return (
    <>
      <Screen
        scroll={false}
        onBodyLayout={(event) => setBodyWidth(event.nativeEvent.layout.width)}
      >
        <VirtualList
          style={styles.fill}
          testID={!searching && tab === 'albums' ? 'album-shelf' : undefined}
          ListHeaderComponent={pageHeader}
          data={activeRows}
          keyExtractor={libraryRowKey}
          getItemType={libraryRowType}
          renderItem={renderRow}
          ListEmptyComponent={renderListEmpty}
          ListFooterComponent={renderListFooter}
          contentContainerStyle={{ paddingBottom: chromeInset + 32 }}
          initialScrollOffset={listInitialOffset}
          scrollKey={listScrollKey}
          onScrollOffset={searching ? undefined : recordScroll(tab, activeColumns)}
          onEndReached={
            !searching && tab === 'albums'
              ? () => {
                  if (albums.hasNextPage && !albums.isFetchingNextPage) {
                    void albums.fetchNextPage();
                  }
                }
              : undefined
          }
          onEndReachedThreshold={0.4}
          showsVerticalScrollIndicator={false}
        />
      </Screen>
      {moreTrack ? (
        <TrackMoreSheet track={moreTrack} onClose={() => setMoreTrack(null)} />
      ) : null}
      <PlaylistNameSheet
        visible={createOpen}
        title="New playlist"
        submitLabel="Create"
        busy={createBusy}
        error={createError}
        onClose={() => {
          setCreateOpen(false);
          setCreateError(null);
        }}
        onSubmit={(name) => void createAndOpen(name)}
      />
      <PasswordSheet
        visible={mixPasswordVisible}
        title="Server password"
        message="Navidrome needs your password once to read your listening history and build the mixes. The password is not saved."
        busy={mixes.state === 'loading'}
        error={mixes.state === 'needs-password' ? mixes.error : null}
        onClose={() => {
          setMixPasswordDismissed(true);
          mixes.clearPassword();
        }}
        onSubmit={(password) => {
          setMixPasswordDismissed(false);
          mixes.submitPassword(password);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    minHeight: 0,
  },
  pageHeader: {
    gap: 20,
    marginBottom: 20,
  },
  filtersWrap: {
    position: 'relative',
  },
  filtersScroll: {
    flexGrow: 0,
  },
  filtersFade: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 28,
  },
  filters: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: 8,
  },
  playlistActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  mixActions: {
    gap: 8,
    alignItems: 'flex-start',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
  },
  browseAlbumRow: {
    flexDirection: 'row',
    gap: GAP,
    marginBottom: GAP + 8,
  },
  browsePlaylistRow: {
    flexDirection: 'row',
    gap: GAP,
    marginBottom: GAP + 8,
  },
  browseGenreRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  genreGrid: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  listSkeletons: {
    gap: 10,
  },
  sectionTitle: {
    marginBottom: 10,
  },
  searchRow: {
    marginBottom: 16,
  },
  loadMore: {
    alignSelf: 'center',
    marginTop: 20,
  },
});
