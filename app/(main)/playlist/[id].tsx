import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Globe,
  ImagePlus,
  ListPlus,
  Lock,
  MoreHorizontal,
  Pencil,
  Pin,
  Play,
  Plus,
  Search as SearchIcon,
  Shuffle,
  Slash,
  Trash2,
  X,
} from '@/ui/icons';
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { isPlaylistExclusive, withExclusiveComment } from '@/core/exclusions';
import { canEditPlaylist } from '@/core/playlist/access';
import { filterSearch } from '@/core/search/text';
import { useSearchIndex } from '@/hooks/useSearchIndex';
import { deletePlaylist, updatePlaylist } from '@/core/subsonic/client';
import { NavidromeError } from '@/core/navidrome/api';
import { invalidateExclusions } from '@/services/exclusions';
import {
  supportsPlaylistCovers,
  PasswordRequiredError,
  withSession,
} from '@/services/navidromeAuth';
import { uploadCover } from '@/services/coverUpload';
import { pickCoverImage, prepareCoverUpload } from '@/services/coverPicker';
import { invalidatePlaylistQueries } from '@/services/query';
import { BackButton } from '@/components/BackButton';
import { ConfirmSheet } from '@/components/ConfirmSheet';
import { DownloadButton } from '@/components/DownloadButton';
import { PasswordSheet } from '@/components/PasswordSheet';
import { PlaylistNameSheet } from '@/components/PlaylistNameSheet';
import { Screen } from '@/components/Screen';
import { TrackPickerSheet } from '@/components/TrackPickerSheet';
import { VirtualTrackList } from '@/components/VirtualTrackList';
import { usePlaylist } from '@/hooks/useLibrary';
import { useOfflinePlaylist } from '@/hooks/useOfflineLibrary';
import type { Track } from '@/core/models';
import { estimateDownloadBytes } from '@/core/offline';
import { serverKey } from '@/core/queryKeys';
import { paletteCoverUrl } from '@/theme/palette';
import { useAuthStore } from '@/stores/auth';
import { useEffectiveOffline, useOfflineStore } from '@/stores/offline';
import { usePinsStore } from '@/stores/pins';
import { usePlayerStore } from '@/stores/player';
import { useBrowseStore } from '@/stores/browse';
import { useSettingsStore } from '@/stores/settings';
import { useUIStore } from '@/stores/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { ActionSheet } from '@/ui/ActionSheet';
import { Artwork } from '@/ui/Artwork';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { ErrorNotice } from '@/ui/ErrorNotice';
import { ErrorState } from '@/ui/ErrorState';
import { IconButton } from '@/ui/IconButton';
import { Input } from '@/ui/Input';
import { Skeleton } from '@/ui/Skeleton';
import { Text } from '@/ui/Text';
import { formatDurationLong, trackCount } from '@/utils/format';

/** Stable identity: a new `[]` on every render would rebuild the search index. */
const EMPTY_TRACKS: Track[] = [];
const trackValues = (track: Track) => [track.title, track.artist, track.album];

export default function PlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const theme = useTheme();
  const setArtworkFromUrl = theme.setArtworkFromUrl;
  const resetArtwork = theme.resetArtwork;
  const { width } = useWindowDimensions();
  const compact = width < 720;
  const padding = width < 600 ? 16 : 28;
  const playlist = usePlaylist(id);
  const server = useAuthStore((state) => state.server);
  const remember = useAuthStore((state) => state.remember);
  const playTracks = usePlayerStore((state) => state.playTracks);
  const playShuffled = usePlayerStore((state) => state.playShuffled);
  const addToQueue = usePlayerStore((state) => state.addToQueue);
  const downloadPlaylist = useOfflineStore((state) => state.downloadPlaylist);
  const removeCollection = useOfflineStore((state) => state.removeCollection);
  const reconcilePlaylist = useOfflineStore((state) => state.reconcilePlaylist);
  const downloadedCollection = useOfflineStore((state) =>
    Boolean(id && state.collections[id]),
  );
  const downloadQuality = useSettingsStore((state) => state.downloadQuality);
  const trashPlaylistIds = useSettingsStore((state) => state.trashPlaylistIds);
  const setTrashPlaylist = useSettingsStore((state) => state.setTrashPlaylist);
  const showToast = useUIStore((state) => state.showToast);
  const offline = useEffectiveOffline();
  const offlinePlaylistQuery = useOfflinePlaylist(offline ? id : undefined);
  const pinned = usePinsStore((state) => state.playlists.some((item) => item.id === id));
  const togglePlaylistPin = usePinsStore((state) => state.togglePlaylist);
  const offlinePlaylist = offlinePlaylistQuery.data ?? undefined;
  const [exclusiveBusy, setExclusiveBusy] = useState(false);
  const [exclusiveError, setExclusiveError] = useState<string | null>(null);
  const [shuffleError, setShuffleError] = useState<string | null>(null);
  const filter = useBrowseStore((state) =>
    id ? (state.playlistFilters[id] ?? '') : '',
  );
  const setPlaylistFilter = useBrowseStore((state) => state.setPlaylistFilter);
  const setFilter = (value: string) => {
    if (id) setPlaylistFilter(id, value);
  };
  const [moreOpen, setMoreOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [manageBusy, setManageBusy] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [coverPasswordOpen, setCoverPasswordOpen] = useState(false);
  const [coverPasswordError, setCoverPasswordError] = useState<string | null>(null);
  const [pendingCover, setPendingCover] = useState<string | null>(null);

  // Opening a downloaded playlist reconciles it with the server: new tracks
  // are queued and tracks removed upstream disappear, deleting the file only
  // when no other downloaded collection still uses it.
  useEffect(() => {
    if (offline || !downloadedCollection || !playlist.data) return;
    void reconcilePlaylist(playlist.data);
  }, [downloadedCollection, offline, playlist.data, reconcilePlaylist]);

  const activePlaylist = offline ? offlinePlaylist : playlist.data;
  useEffect(() => {
    if (activePlaylist?.coverArt && server) {
      setArtworkFromUrl(paletteCoverUrl(server, activePlaylist.coverArt));
    }
    return () => resetArtwork();
  }, [activePlaylist?.coverArt, server, setArtworkFromUrl, resetArtwork]);

  // Hooks stay above the early returns. The index is built once per playlist
  // and reused for every keystroke in the filter.
  const songs = activePlaylist?.songs ?? EMPTY_TRACKS;
  const songIndex = useSearchIndex(songs, trackValues);

  if (
    (!offline && playlist.isLoading) ||
    (offline && offlinePlaylistQuery.loading && !offlinePlaylist)
  ) {
    return (
      <Screen>
        <Skeleton style={{ width: 220, height: 220, borderRadius: theme.radius.artwork }} />
        <Skeleton style={{ width: 300, height: 34 }} />
      </Screen>
    );
  }

  if (!activePlaylist) {
    if (!offline && playlist.isError) {
      return (
        <Screen>
          <BackButton />
          <ErrorState
            title="Could not load this playlist"
            message={
              playlist.error instanceof Error
                ? playlist.error.message
                : 'The server did not return this playlist.'
            }
            onRetry={() => void playlist.refetch()}
          />
        </Screen>
      );
    }
    return (
      <Screen>
        <BackButton />
        <EmptyState
          title={offline ? 'Not downloaded' : 'Playlist unavailable'}
          message={
            offline
              ? 'Download this playlist while online to listen to it here.'
              : 'This playlist no longer exists on the server.'
          }
        />
      </Screen>
    );
  }

  const data = activePlaylist;
  const total = songs.reduce((sum, track) => sum + (track.duration ?? 0), 0);
  const downloadEstimate = estimateDownloadBytes(songs, downloadQuality);
  const query = filter.trim();
  const visibleSongs = query ? filterSearch(songIndex, query) : songs;

  const username = server?.username;
  const exclusive = username ? isPlaylistExclusive(data, username) : false;
  const visibleComment = username
    ? withExclusiveComment(data.comment, username, false)
    : data.comment;
  const canEdit = canEditPlaylist(data, username, { offline });
  const coverSupported = Boolean(server && canEdit && supportsPlaylistCovers(server));

  const performCoverAction = async (uri: string, password?: string) => {
    if (!server || coverBusy) return;
    setCoverBusy(true);
    setCoverError(null);
    setCoverPasswordError(null);
    try {
      await withSession(server, { remember, password }, async (token) => {
        const { refreshedToken } = await uploadCover(server, token, data.id, uri);
        return { result: undefined, refreshedToken };
      });
      setPendingCover(null);
      setCoverPasswordOpen(false);
      invalidatePlaylistQueries();
      await playlist.refetch();
      showToast({ message: 'Playlist cover updated on the server.', tone: 'success' });
    } catch (cause) {
      if (cause instanceof PasswordRequiredError) {
        setPendingCover(uri);
        setCoverPasswordOpen(true);
        return;
      }
      const message =
        cause instanceof Error ? cause.message : 'Could not update the playlist cover.';
      if (password !== undefined && cause instanceof NavidromeError && cause.status === 401) {
        setCoverPasswordError(message);
      } else {
        setCoverPasswordOpen(false);
        setCoverError(message);
      }
    } finally {
      setCoverBusy(false);
    }
  };

  const choosePlaylistCover = async () => {
    if (!server || coverBusy) return;
    setCoverError(null);
    try {
      const picked = await pickCoverImage();
      if (!picked) return;
      const prepared = await prepareCoverUpload(picked);
      await performCoverAction(prepared);
    } catch (cause) {
      setCoverError(
        cause instanceof Error ? cause.message : 'Could not use this image as the cover.',
      );
    }
  };

  const closeCoverPassword = () => {
    if (coverBusy) return;
    setCoverPasswordOpen(false);
    setCoverPasswordError(null);
    setPendingCover(null);
  };

  const rename = async (name: string) => {
    if (!server || !canEdit || manageBusy) return;
    setManageBusy(true);
    setManageError(null);
    try {
      await updatePlaylist(server, data.id, { name });
      invalidatePlaylistQueries();
      setRenameOpen(false);
    } catch (cause) {
      setManageError(
        cause instanceof Error ? cause.message : 'Could not rename the playlist.',
      );
    } finally {
      setManageBusy(false);
    }
  };

  const toggleVisibility = async () => {
    if (!server || !canEdit || manageBusy || data.public === undefined) return;
    setManageBusy(true);
    setManageError(null);
    try {
      await updatePlaylist(server, data.id, { public: !data.public });
      invalidatePlaylistQueries();
    } catch (cause) {
      setManageError(
        cause instanceof Error ? cause.message : 'Could not update the playlist.',
      );
    } finally {
      setManageBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!server || !canEdit || manageBusy) return;
    setManageBusy(true);
    setManageError(null);
    try {
      await deletePlaylist(server, data.id);
      await removeCollection(data.id).catch(() => undefined);
      if (pinned) togglePlaylistPin(data);
      if (trashPlaylistIds[serverKey(server)] === data.id) {
        setTrashPlaylist(serverKey(server), null);
      }
      invalidatePlaylistQueries();
      setDeleteOpen(false);
      showToast({ message: `Deleted “${data.name}”.`, tone: 'success' });
      router.back();
    } catch (cause) {
      setManageError(
        cause instanceof Error ? cause.message : 'Could not delete the playlist.',
      );
    } finally {
      setManageBusy(false);
    }
  };

  const moreItems = [
    ...(coverSupported
      ? [
          {
            label: 'Change playlist cover',
            icon: <ImagePlus size={18} color={theme.colors.textSecondary} />,
            onPress: () => {
              setMoreOpen(false);
              void choosePlaylistCover();
            },
          },
        ]
      : []),
    {
      label: 'Rename playlist',
      icon: <Pencil size={18} color={theme.colors.textSecondary} />,
      onPress: () => {
        setMoreOpen(false);
        setManageError(null);
        setRenameOpen(true);
      },
    },
    ...(data.public !== undefined
      ? [
          {
            label: data.public ? 'Make private' : 'Make public',
            icon:
              data.public ? (
                <Lock size={18} color={theme.colors.textSecondary} />
              ) : (
                <Globe size={18} color={theme.colors.textSecondary} />
              ),
            onPress: () => {
              setMoreOpen(false);
              void toggleVisibility();
            },
          },
        ]
      : []),
    {
      label: 'Delete playlist',
      icon: <Trash2 size={18} color={theme.colors.danger} />,
      onPress: () => {
        setMoreOpen(false);
        setManageError(null);
        setDeleteOpen(true);
      },
    },
  ];

  const toggleExclusive = async () => {
    if (!server || !username || exclusiveBusy) return;
    setExclusiveBusy(true);
    setExclusiveError(null);
    try {
      const comment = withExclusiveComment(data.comment, username, !exclusive);
      await updatePlaylist(server, data.id, { comment });
      invalidateExclusions(server);
      invalidatePlaylistQueries();
    } catch {
      setExclusiveError('Could not update this playlist. Try again.');
    } finally {
      setExclusiveBusy(false);
    }
  };

  const removeTrack = async (track: Track) => {
    if (!server || !canEdit) return;
    const index = songs.findIndex((item) => item.id === track.id);
    if (index < 0) return;
    setManageError(null);
    try {
      await updatePlaylist(server, data.id, { songIndexToRemove: index });
      invalidatePlaylistQueries();
      await playlist.refetch();
      showToast({ message: `Removed “${track.title}”.`, tone: 'success' });
    } catch (cause) {
      showToast({
        message:
          cause instanceof Error ? cause.message : 'Could not remove this track.',
        tone: 'error',
      });
    }
  };

  const removeTracks = async (tracksToRemove: Track[]) => {
    if (!server || !canEdit || tracksToRemove.length === 0) return;
    const indexes = tracksToRemove
      .map((track) => songs.findIndex((item) => item.id === track.id))
      .filter((index) => index >= 0)
      .sort((a, b) => b - a);
    if (!indexes.length) return;
    setManageError(null);
    try {
      for (const index of indexes) {
        await updatePlaylist(server, data.id, { songIndexToRemove: index });
      }
      invalidatePlaylistQueries();
      await playlist.refetch();
      showToast({
        message: `Removed ${indexes.length} track${indexes.length === 1 ? '' : 's'}.`,
        tone: 'success',
      });
    } catch (cause) {
      showToast({
        message:
          cause instanceof Error ? cause.message : 'Could not remove these tracks.',
        tone: 'error',
      });
    }
  };

  const header = (
    <View style={{ paddingHorizontal: padding, gap: 20 }}>
      <View style={styles.topBar}>
        <BackButton />
        <View style={styles.topActions}>
          {canEdit ? (
            <IconButton
              label={
                exclusive
                  ? 'Include playlist in shuffle'
                  : 'Exclude playlist from shuffle'
              }
              size={40}
              variant="soft"
              selected={exclusive}
              disabled={exclusiveBusy}
              onPress={() => void toggleExclusive()}
            >
              <View style={styles.exclusiveIcon}>
                <Shuffle
                  size={18}
                  color={exclusive ? theme.colors.accent : theme.colors.text}
                />
                {exclusive ? (
                  <View
                    testID="exclusive-slash"
                    pointerEvents="none"
                    style={styles.exclusiveSlash}
                  >
                    <Slash size={22} color={theme.colors.accent} strokeWidth={2.4} />
                  </View>
                ) : null}
              </View>
            </IconButton>
          ) : null}
          <IconButton
            label={pinned ? 'Unpin playlist' : 'Pin playlist'}
            size={40}
            variant="soft"
            selected={pinned}
            onPress={() => togglePlaylistPin(data)}
          >
            <Pin
              size={18}
              color={pinned ? theme.colors.accent : theme.colors.text}
              fill={pinned ? theme.colors.accent : 'transparent'}
            />
          </IconButton>
          {canEdit ? (
            <IconButton
              label="More playlist options"
              size={40}
              variant="soft"
              onPress={() => setMoreOpen(true)}
            >
              <MoreHorizontal size={20} color={theme.colors.text} />
            </IconButton>
          ) : null}
        </View>
      </View>
      <View style={[styles.header, compact && styles.headerCompact]}>
        <Artwork coverArt={data.coverArt} size={compact ? 180 : 230} radius={theme.radius.artwork} />
        <View style={styles.headerText}>
          <Text variant="label" tone="accent">
            Playlist
          </Text>
          <Text variant={compact ? 'largeTitle' : 'display'}>{data.name}</Text>
          <Text variant="body" tone="secondary">
            {trackCount(songs.length, 'track')}
            {total ? ` · ${formatDurationLong(total)}` : ''}
            {data.owner ? ` · ${data.owner}` : ''}
          </Text>
          {visibleComment ? (
            <Text variant="caption" tone="tertiary">
              {visibleComment}
            </Text>
          ) : null}
          {exclusiveError ? <ErrorNotice message={exclusiveError} /> : null}
          {shuffleError ? <ErrorNotice message={shuffleError} focus={false} /> : null}
          {manageError && !deleteOpen ? (
            <ErrorNotice message={manageError} focus={false} />
          ) : null}
          {coverError ? <ErrorNotice message={coverError} focus={false} /> : null}
          <View style={styles.actions}>
            <Button
              label="Play"
              icon={<Play size={16} color="#fff" fill="#fff" />}
              onPress={() => songs.length && void playTracks(songs, 0)}
            />
            <Button
              label="Shuffle"
              variant="secondary"
              icon={<Shuffle size={16} color={theme.colors.text} />}
              onPress={() => {
                if (!songs.length) return;
                void playShuffled(songs).then((ok) =>
                  setShuffleError(
                    ok ? null : 'Nothing to shuffle: every track here is excluded.',
                  ),
                );
              }}
            />
            <Button
              label="Queue"
              variant="ghost"
              icon={<ListPlus size={16} color={theme.colors.textSecondary} />}
              onPress={() => addToQueue(songs, 'end')}
            />
            {canEdit ? (
              <Button
                label="Add tracks"
                variant="secondary"
                icon={<Plus size={16} color={theme.colors.text} />}
                onPress={() => setPickerOpen(true)}
              />
            ) : null}
            {offline ? null : (
              <DownloadButton
                trackIds={songs.map((track) => track.id)}
                label="Download"
                onDownload={() => downloadPlaylist(data)}
                estimatedBytes={downloadEstimate}
              />
            )}
          </View>
        </View>
      </View>
      {songs.length ? (
        <Input
          containerStyle={styles.search}
          placeholder="Search in this playlist"
          value={filter}
          onChangeText={setFilter}
          trailing={
            filter ? (
              <IconButton
                label="Clear playlist search"
                size={28}
                onPress={() => setFilter('')}
              >
                <X size={16} color={theme.colors.textTertiary} />
              </IconButton>
            ) : (
              <SearchIcon size={18} color={theme.colors.textTertiary} />
            )
          }
        />
      ) : null}
      {!songs.length ? (
        <EmptyState
          title={offline ? 'No downloaded tracks' : 'Empty playlist'}
          message={offline ? 'Only downloaded tracks appear offline.' : undefined}
        />
      ) : null}
      {songs.length > 0 && visibleSongs.length === 0 ? (
        <EmptyState title="No matches" message={`Nothing in this playlist matches “${filter.trim()}”.`} />
      ) : null}
    </View>
  );

  return (
    <>
    <VirtualTrackList
      tracks={visibleSongs}
      header={header}
      onPlay={(index) => {
        const track = visibleSongs[index];
        if (track) void playTracks(songs, songs.findIndex((item) => item.id === track.id));
      }}
      onRemoveFromPlaylist={canEdit ? removeTrack : undefined}
      onRemoveTracks={canEdit ? removeTracks : undefined}
      selectable
    />
    {canEdit ? (
      <ActionSheet
        visible={moreOpen}
        title={data.name}
        items={moreItems}
        onClose={() => setMoreOpen(false)}
      />
    ) : null}
    <PlaylistNameSheet
      visible={renameOpen}
      title="Rename playlist"
      submitLabel="Rename"
      initialName={data.name}
      busy={manageBusy}
      error={renameOpen ? manageError : null}
      onClose={() => setRenameOpen(false)}
      onSubmit={(name) => void rename(name)}
    />
    <ConfirmSheet
      visible={deleteOpen}
      title="Delete playlist?"
      message={`“${data.name}” will be removed from the server. Downloaded tracks that are not in another downloaded album or playlist will also be removed from this device. This cannot be undone.`}
      confirmLabel="Delete playlist"
      danger
      busy={manageBusy}
      error={deleteOpen ? manageError : null}
      onClose={() => setDeleteOpen(false)}
      onConfirm={() => void confirmDelete()}
    />
    {canEdit ? (
      <TrackPickerSheet
        visible={pickerOpen}
        playlistId={data.id}
        existingTrackIds={songs.map((track) => track.id)}
        onClose={() => setPickerOpen(false)}
        onAdded={() => void playlist.refetch()}
      />
    ) : null}
    <PasswordSheet
      visible={coverPasswordOpen}
      message="Navidrome needs your password once to upload this playlist cover. It is not saved on this device."
      busy={coverBusy}
      error={coverPasswordError}
      onClose={closeCoverPassword}
      onSubmit={(password) => {
        if (pendingCover) void performCoverAction(pendingCover, password);
      }}
    />
    </>
  );
}

const styles = StyleSheet.create({
  search: {
    width: '100%',
    alignSelf: 'stretch',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  exclusiveIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  exclusiveSlash: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    gap: 24,
    alignItems: 'flex-end',
  },
  headerCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  headerText: {
    flex: 1,
    gap: 8,
    minWidth: 0,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
    marginTop: 8,
  },
});
