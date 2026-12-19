import { Search as SearchIcon, X } from '@/ui/icons';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AlbumGrid } from '@/components/AlbumGrid';
import { ArtistRow } from '@/components/ArtistRow';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/ui/SectionHeader';
import { TrackMoreSheet } from '@/components/TrackMoreSheet';
import { TrackRow } from '@/components/TrackRow';
import { useAlbumPages, useArtists, useSearch } from '@/hooks/useLibrary';
import { useOfflineAlbums, useOfflineArtists, useOfflineSearch } from '@/hooks/useOfflineLibrary';
import type { Album, Artist, Track } from '@/core/models';
import { filterSearch } from '@/core/search/text';
import { useSearchIndex } from '@/hooks/useSearchIndex';
import { useBrowseStore } from '@/stores/browse';
import { useEffectiveOffline } from '@/stores/offline';
import { usePlayerStore } from '@/stores/player';
import { useTheme } from '@/theme/ThemeProvider';
import { EmptyState } from '@/ui/EmptyState';
import { ErrorState } from '@/ui/ErrorState';
import { IconButton } from '@/ui/IconButton';
import { Input } from '@/ui/Input';
import { Pill } from '@/ui/Pill';
import { Skeleton } from '@/ui/Skeleton';
import { Button } from '@/ui/Button';
import { Text } from '@/ui/Text';

const albumValues = (album: Album) => [album.name, album.artist];
const artistValues = (artist: Artist) => [artist.name];

export default function SearchScreen() {
  const theme = useTheme();
  const input = useBrowseStore((state) => state.searchInput);
  const query = useBrowseStore((state) => state.searchQuery);
  const deep = useBrowseStore((state) => state.searchDeep);
  const setInput = useBrowseStore((state) => state.setSearchInput);
  const setQuery = useBrowseStore((state) => state.setSearchQuery);
  const setDeep = useBrowseStore((state) => state.setSearchDeep);
  const recentSearches = useBrowseStore((state) => state.recentSearches);
  const addRecentSearch = useBrowseStore((state) => state.addRecentSearch);
  const [moreTrack, setMoreTrack] = useState<Track | null>(null);
  const offline = useEffectiveOffline();
  const search = useSearch(offline ? '' : query);
  const offlineSongs = useOfflineSearch(query, offline);
  const offlineAlbumsQuery = useOfflineAlbums(offline);
  const offlineArtistsQuery = useOfflineArtists(offline);
  const playTracks = usePlayerStore((state) => state.playTracks);
  const deepAlbums = useAlbumPages('alphabeticalByName', 500, { enabled: deep });
  const deepArtists = useArtists({ enabled: deep });

  useEffect(() => {
    const timer = setTimeout(() => setQuery(input), 320);
    return () => clearTimeout(timer);
  }, [input, setQuery]);

  useEffect(() => {
    if (query.trim().length < 2 || search.isLoading) return;
    const timer = setTimeout(() => addRecentSearch(query), 900);
    return () => clearTimeout(timer);
  }, [addRecentSearch, query, search.isLoading]);

  // Pinyin cannot be answered by search3; when the user asks for a deep scan,
  // walk the album pages once, then let React Query cache the result.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = deepAlbums;
  useEffect(() => {
    if (!deep || !hasNextPage || isFetchingNextPage) return;
    void fetchNextPage();
  }, [deep, fetchNextPage, hasNextPage, isFetchingNextPage]);

  const offlineAlbumIndex = useSearchIndex(offlineAlbumsQuery.data, albumValues);
  const offlineArtistIndex = useSearchIndex(offlineArtistsQuery.data, artistValues);
  const offlineResult = useMemo(
    () => ({
      songs: offlineSongs.data,
      albums: filterSearch(offlineAlbumIndex, query),
      artists: filterSearch(offlineArtistIndex, query),
    }),
    [offlineSongs.data, offlineAlbumIndex, offlineArtistIndex, query],
  );
  const result = offline ? offlineResult : search.data;
  const searchLoading = offline
    ? offlineSongs.loading || offlineAlbumsQuery.loading || offlineArtistsQuery.loading
    : search.isLoading;
  const deepAlbumData = useMemo(
    () => (deep ? (deepAlbums.data?.pages.flat() ?? []) : []),
    [deep, deepAlbums.data],
  );
  const deepArtistData = useMemo(
    () => (deep ? (deepArtists.data ?? []) : []),
    [deep, deepArtists.data],
  );
  const deepAlbumIndex = useSearchIndex(deepAlbumData, albumValues);
  const deepArtistIndex = useSearchIndex(deepArtistData, artistValues);
  const allDeepAlbumMatches = filterSearch(deepAlbumIndex, query);
  const allDeepArtistMatches = filterSearch(deepArtistIndex, query);
  // Keep a broad pinyin query from mounting hundreds of cards inside the
  // Search screen's ScrollView; the user can refine instead.
  const deepAlbumMatches = allDeepAlbumMatches.slice(0, 100);
  const deepArtistMatches = allDeepArtistMatches.slice(0, 100);
  const deepTruncated = allDeepAlbumMatches.length > 100 || allDeepArtistMatches.length > 100;
  const deepLoading =
    deep && (deepAlbums.isLoading || deepAlbums.isFetchingNextPage || deepArtists.isLoading);
  const hasResults = Boolean(
    result &&
      (result.albums.length || result.artists.length || result.songs.length),
  );
  const hasDeepResults = deepAlbumMatches.length > 0 || deepArtistMatches.length > 0;
  const totalResults =
    (result?.songs.length ?? 0) +
    (result?.albums.length ?? 0) +
    (result?.artists.length ?? 0) +
    deepAlbumMatches.length +
    deepArtistMatches.length;

  const resetDeep = () => setDeep(false);
  const clearSearch = () => {
    setInput('');
    setQuery('');
    setDeep(false);
  };

  return (
    <Screen title="Search" subtitle="Find a record, a song, a name.">
      <Input
        placeholder="Search your library"
        value={input}
        onChangeText={(value) => {
          setInput(value);
          resetDeep();
        }}
        autoFocus={false}
        trailing={
          input ? (
            <IconButton label="Clear search" size={28} onPress={clearSearch}>
              <X size={16} color={theme.colors.textTertiary} />
            </IconButton>
          ) : (
            <SearchIcon size={18} color={theme.colors.textTertiary} />
          )
        }
      />

      {!query && recentSearches.length ? (
        <View style={styles.recent}>
          <SectionHeader title="Recent searches" />
          <View style={styles.recentRow}>
            {recentSearches.map((item) => (
              <Pill
                key={item}
                label={item}
                onPress={() => {
                  setInput(item);
                  setQuery(item);
                  setDeep(false);
                }}
              />
            ))}
            <Button
              label="Clear"
              size="sm"
              variant="ghost"
              onPress={() => useBrowseStore.getState().clearRecentSearches()}
            />
          </View>
        </View>
      ) : null}

      {!query && !recentSearches.length ? (
        <EmptyState
          title="Search your library"
          message="Albums, artists and songs. Results update as you type."
          icon={<SearchIcon size={30} color={theme.colors.textTertiary} />}
        />
      ) : null}

      {query && hasResults && !deep && !offline ? (
        <View style={styles.scanRow}>
          <Text variant="caption" tone="tertiary" style={styles.scanHint}>
            Server results only match metadata. Scan the album list for accents,
            pinyin and initials.
          </Text>
          <Button
            label="Scan all albums locally"
            size="sm"
            variant="ghost"
            onPress={() => setDeep(true)}
          />
        </View>
      ) : null}

      {!offline && search.isError ? (
        <ErrorState
          title="Search failed"
          message={
            search.error instanceof Error
              ? search.error.message
              : 'The server could not answer this search.'
          }
          onRetry={() => void search.refetch()}
        />
      ) : null}

      {searchLoading ? (
        <View style={styles.skeletons}>
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} style={{ width: '100%', height: 58, borderRadius: theme.radius.card }} />
          ))}
        </View>
      ) : null}

      {query &&
      result &&
      !search.isError &&
      !searchLoading &&
      !hasResults &&
      !hasDeepResults ? (
        <EmptyState
          title={deepLoading ? 'Searching all albums…' : 'No matches'}
          message={
            deepLoading
              ? 'Pinyin and transliterated titles need a local scan of the library.'
              : deep
                ? `Nothing found for “${query}”, including pinyin and initials.`
                : `Nothing found for “${query}”. The server cannot search pinyin, transliterated titles or lyrics.`
          }
          action={
            !deep && !deepLoading ? (
              <Button
                label="Search all albums by pinyin"
                size="sm"
                variant="secondary"
                onPress={() => setDeep(true)}
              />
            ) : null
          }
        />
      ) : null}

      {deepLoading ? (
        <View style={styles.skeletons}>
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} style={{ width: '100%', height: 58, borderRadius: theme.radius.card }} />
          ))}
        </View>
      ) : null}

      {deep && (deepAlbums.isError || deepArtists.isError) ? (
        <ErrorState
          title="Could not scan the library"
          message="The album pages could not be loaded. Check the server and try again."
          onRetry={() => {
            void deepAlbums.refetch();
            void deepArtists.refetch();
          }}
        />
      ) : null}

      {deepTruncated ? (
        <Text variant="caption" tone="tertiary">
          Showing the first 100 local matches. Refine the query to narrow the scan.
        </Text>
      ) : null}

      {deepAlbumMatches.length ? (
        <View>
          <SectionHeader title="Albums (local pinyin scan)" />
          <AlbumGrid albums={deepAlbumMatches} />
        </View>
      ) : null}

      {deepArtistMatches.length ? (
        <View>
          <SectionHeader title="Artists (local pinyin scan)" />
          {deepArtistMatches.map((artist) => (
            <ArtistRow key={artist.id} artist={artist} />
          ))}
        </View>
      ) : null}

      {result?.songs.length ? (
        <View>
          <SectionHeader title="Songs" />
          <View>
            {result.songs.map((track, index) => (
              <TrackRow
                key={track.id}
                track={track}
                index={index}
                onPlay={() => void playTracks(result.songs, index)}
                onMore={() => setMoreTrack(track)}
              />
            ))}
          </View>
        </View>
      ) : null}

      {result?.albums.length ? (
        <View>
          <SectionHeader title="Albums" />
          <AlbumGrid albums={result.albums} />
        </View>
      ) : null}

      {result?.artists.length ? (
        <View>
          <SectionHeader title="Artists" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.artistRow}>
              {result.artists.map((artist) => (
                <View key={artist.id} style={{ width: 280 }}>
                  <ArtistRow artist={artist} />
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      ) : null}

      {totalResults > 0 ? (
        <Text variant="caption" tone="tertiary">
          {totalResults} results
          {hasDeepResults ? ' · local pinyin scan' : ''}
        </Text>
      ) : null}

      {moreTrack ? (
        <TrackMoreSheet track={moreTrack} onClose={() => setMoreTrack(null)} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  skeletons: {
    gap: 10,
  },
  artistRow: {
    flexDirection: 'row',
    gap: 16,
  },
  scanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  scanHint: {
    flex: 1,
    minWidth: 220,
  },
  recent: {
    gap: 10,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
});
