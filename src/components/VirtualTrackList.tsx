import type { ReactElement } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Download, ListMusic, ListPlus, ListX, Play, X } from '@/ui/icons';
import { useBottomChromeInset } from '@/hooks/useBottomChromeInset';
import type { Track } from '@/core/models';
import { isOfflineNow, useOfflineStore } from '@/stores/offline';
import { usePlayerStore } from '@/stores/player';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { Text } from '@/ui/Text';
import { AddToPlaylistSheet } from './AddToPlaylistSheet';
import { TrackMoreSheet } from './TrackMoreSheet';
import { TrackRow } from './TrackRow';
import { VirtualList } from './VirtualList';

export interface VirtualTrackListProps {
  tracks: Track[];
  header: ReactElement;
  footer?: ReactElement | null;
  onPlay: (index: number) => void;
  /** Album the list belongs to, so "Open album" is not offered inside it. */
  parentAlbumId?: string;
  /** Removes a track when the list is a playlist the user can edit. */
  onRemoveFromPlaylist?: (track: Track) => void | Promise<void>;
  /** Batch removal used by selection mode inside an editable playlist. */
  onRemoveTracks?: (tracks: Track[]) => void | Promise<void>;
  /** Enables the Select action and long-press entry into selection mode. */
  selectable?: boolean;
}

/**
 * Virtualised track list for long playlists. Renders only the visible window;
 * the header is part of the same scroll container, so the screen does not nest
 * a ScrollView around a FlatList.
 */
export function VirtualTrackList({
  tracks,
  header,
  footer,
  onPlay,
  parentAlbumId,
  onRemoveFromPlaylist,
  onRemoveTracks,
  selectable = false,
}: VirtualTrackListProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const chromeInset = useBottomChromeInset();
  const { width } = useWindowDimensions();
  const padding = width < 600 ? 16 : 28;
  const playTracks = usePlayerStore((state) => state.playTracks);
  const addToQueue = usePlayerStore((state) => state.addToQueue);
  const downloadTracks = useOfflineStore((state) => state.downloadTracks);
  const [moreTrack, setMoreTrack] = useState<Track | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[] | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const activeSelectedIds = useMemo(() => {
    if (!selectionMode) return selectedIds;
    const ids = new Set(tracks.map((track) => track.id));
    return new Set([...selectedIds].filter((id) => ids.has(id)));
  }, [selectedIds, selectionMode, tracks]);

  const selectedTracks = useMemo(
    () => tracks.filter((track) => activeSelectedIds.has(track.id)),
    [activeSelectedIds, tracks],
  );

  const enterSelection = useCallback((track?: Track) => {
    setSelectionMode(true);
    setSelectedIds(track ? new Set([track.id]) : new Set());
  }, []);

  const exitSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // A playlist can change under the selection (removal, refetch). Stale ids are
  // filtered when deriving the selection; no effect is needed here.
  useEffect(() => {
    if (!selectionMode) return;
    if (Platform.OS === 'web') {
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') exitSelection();
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      exitSelection();
      return true;
    });
    return () => subscription.remove();
  }, [exitSelection, selectionMode]);

  // Opening the per-track menu only changes local state. Keep the list props
  // stable so it does not reconcile every mounted row for that.
  const keyExtractor = useCallback((item: Track, index: number) => `${item.id}-${index}`, []);
  const renderItem = useCallback(
    ({ item, index }: { item: Track; index: number }) => (
      <View style={{ paddingHorizontal: padding }}>
        <TrackRow
          track={item}
          index={index}
          onPlay={() => onPlay(index)}
          onMore={() => setMoreTrack(item)}
          onSelect={selectable ? () => enterSelection(item) : undefined}
          selectionMode={selectionMode}
          selected={activeSelectedIds.has(item.id)}
          onToggleSelected={() => toggleSelected(item.id)}
        />
      </View>
    ),
    [
      activeSelectedIds,
      enterSelection,
      onPlay,
      padding,
      selectable,
      selectionMode,
      toggleSelected,
    ],
  );
  const contentContainerStyle = useMemo(
    () => ({
      paddingTop: insets.top + 18,
      paddingBottom: chromeInset + 32 + (selectionMode ? 76 : 0),
    }),
    [chromeInset, insets.top, selectionMode],
  );
  const listHeader = useMemo(
    () =>
      selectable && !selectionMode ? (
        <>
          {header}
          <View style={[styles.selectRow, { paddingHorizontal: padding }]}>
            <Button
              label="Select"
              size="sm"
              variant="ghost"
              onPress={() => enterSelection()}
            />
          </View>
        </>
      ) : (
        header
      ),
    [enterSelection, header, padding, selectable, selectionMode],
  );

  const addSelectedToPlaylist = () => {
    if (!selectedTracks.length) return;
    setPlaylistTracks(selectedTracks);
  };

  const removeSelected = () => {
    if (!selectedTracks.length || !onRemoveTracks) return;
    const selected = selectedTracks;
    exitSelection();
    void onRemoveTracks(selected);
  };

  return (
    <>
      <VirtualList
        data={tracks}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        ListFooterComponent={footer}
        contentContainerStyle={contentContainerStyle}
        showsVerticalScrollIndicator={false}
      />
      {selectionMode ? (
        <View
          style={[
            styles.selectionBar,
            {
              bottom: chromeInset + 12,
              backgroundColor: theme.colors.elevated,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Text variant="caption" tone="secondary">
            {selectedTracks.length} selected
          </Text>
          <View style={styles.selectionActions}>
            <IconButton
              label="Play selected tracks"
              disabled={selectedTracks.length === 0}
              onPress={() => playTracks(selectedTracks, 0)}
            >
              <Play size={17} color={theme.colors.text} fill={theme.colors.text} />
            </IconButton>
            <IconButton
              label="Add selected tracks to the queue"
              disabled={selectedTracks.length === 0}
              onPress={() => addToQueue(selectedTracks, 'end')}
            >
              <ListPlus size={18} color={theme.colors.text} />
            </IconButton>
            <IconButton
              label="Add selected tracks to a playlist"
              disabled={selectedTracks.length === 0}
              onPress={addSelectedToPlaylist}
            >
              <ListMusic size={18} color={theme.colors.text} />
            </IconButton>
            {Platform.OS !== 'web' && !isOfflineNow() ? (
              <IconButton
                label="Download selected tracks"
                disabled={selectedTracks.length === 0}
                onPress={() => downloadTracks(selectedTracks)}
              >
                <Download size={18} color={theme.colors.text} />
              </IconButton>
            ) : null}
            {onRemoveTracks ? (
              <IconButton
                label="Remove selected tracks from the playlist"
                disabled={selectedTracks.length === 0}
                onPress={removeSelected}
              >
                <ListX size={18} color={theme.colors.danger} />
              </IconButton>
            ) : null}
            <IconButton label="Exit selection" onPress={exitSelection}>
              <X size={18} color={theme.colors.text} />
            </IconButton>
          </View>
        </View>
      ) : null}
      {moreTrack ? (
        <TrackMoreSheet
          track={moreTrack}
          parentAlbumId={parentAlbumId}
          onRemoveFromPlaylist={
            onRemoveFromPlaylist
              ? () => onRemoveFromPlaylist(moreTrack)
              : undefined
          }
          onClose={() => setMoreTrack(null)}
        />
      ) : null}
      {playlistTracks ? (
        <AddToPlaylistSheet
          tracks={playlistTracks}
          onClose={() => {
            setPlaylistTracks(null);
            exitSelection();
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  selectRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingBottom: 6,
  },
  selectionBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 20,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectionActions: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
  },
});
