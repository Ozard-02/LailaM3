import { Check, Search as SearchIcon, X } from '@/ui/icons';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Track } from '@/core/models';
import { updatePlaylist } from '@/core/subsonic/client';
import { useSearch } from '@/hooks/useLibrary';
import { invalidatePlaylistQueries } from '@/services/query';
import { useAuthStore } from '@/stores/auth';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { Artwork } from '@/ui/Artwork';
import { BottomSheetModal } from '@/ui/BottomSheetModal';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';
import { Input } from '@/ui/Input';
import { PressableScale } from '@/ui/PressableScale';
import { Text } from '@/ui/Text';

export interface TrackPickerSheetProps {
  visible: boolean;
  playlistId: string;
  existingTrackIds: string[];
  onClose: () => void;
  onAdded?: () => void;
}

/**
 * Search the library and append tracks to one playlist. The first version is
 * deliberately search-only; album and artist browsing can become additional
 * sources later.
 */
export function TrackPickerSheet({
  visible,
  playlistId,
  existingTrackIds,
  onClose,
  onAdded,
}: TrackPickerSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const server = useAuthStore((state) => state.server);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastVisible, setLastVisible] = useState(visible);
  const search = useSearch(query);

  if (visible !== lastVisible) {
    setLastVisible(visible);
    if (visible) {
      setInput('');
      setQuery('');
      setSelected(new Set());
      setError(null);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setQuery(input), 320);
    return () => clearTimeout(timer);
  }, [input]);

  const existing = useMemo(() => new Set(existingTrackIds), [existingTrackIds]);
  const results = useMemo(
    () =>
      (search.data?.songs ?? [])
        .filter((track) => !existing.has(track.id))
        .slice(0, 50),
    [existing, search.data],
  );

  const toggle = (track: Track) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(track.id)) next.delete(track.id);
      else next.add(track.id);
      return next;
    });
  };

  const submit = async () => {
    if (!server || busy || selected.size === 0) return;
    const tracks = results.filter((track) => selected.has(track.id));
    if (!tracks.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const track of tracks) {
        await updatePlaylist(server, playlistId, { songIdToAdd: track.id });
      }
      invalidatePlaylistQueries();
      onAdded?.();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add these tracks.');
    } finally {
      setBusy(false);
    }
  };

  const count = selected.size;

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      dismissLabel="Dismiss track picker"
      style={[
        styles.sheet,
        {
          backgroundColor: theme.colors.elevated,
          borderColor: theme.colors.border,
          paddingBottom: insets.bottom + 16,
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text variant="title">Add tracks</Text>
          <Text variant="caption" tone="secondary">
            Search the library, then pick one or more songs.
          </Text>
        </View>
        <IconButton label="Close track picker" size={38} variant="soft" onPress={onClose}>
          <X size={18} color={theme.colors.text} />
        </IconButton>
      </View>

      <Input
        placeholder="Search songs"
        value={input}
        onChangeText={setInput}
        autoFocus
        trailing={
          input ? (
            <IconButton label="Clear song search" size={28} onPress={() => setInput('')}>
              <X size={16} color={theme.colors.textTertiary} />
            </IconButton>
          ) : (
            <SearchIcon size={18} color={theme.colors.textTertiary} />
          )
        }
      />

      <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
        {search.isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={theme.colors.textSecondary} />
          </View>
        ) : null}
        {!query ? (
          <Text variant="caption" tone="tertiary" style={styles.hint}>
            Type at least two characters to search the server.
          </Text>
        ) : null}
        {query && !search.isLoading && results.length === 0 ? (
          <Text variant="caption" tone="tertiary" style={styles.hint}>
            {search.isError
              ? 'The server could not answer this search.'
              : 'No songs found, or they are already in this playlist.'}
          </Text>
        ) : null}
        {results.map((track) => {
          const checked = selected.has(track.id);
          return (
            <PressableScale
              key={track.id}
              accessibilityRole="checkbox"
              accessibilityLabel={`Add ${track.title}${
                track.album ? ` from ${track.album}` : ''
              } to the playlist`}
              accessibilityState={{ checked }}
              aria-checked={checked}
              haptic={false}
              onPress={() => toggle(track)}
              style={[
                styles.row,
                {
                  borderColor: checked ? theme.colors.accent : theme.colors.border,
                  backgroundColor: checked ? theme.colors.accentSoft : 'transparent',
                },
              ]}
            >
              <View
                style={[
                  styles.check,
                  {
                    borderColor: checked ? theme.colors.accent : theme.colors.border,
                    backgroundColor: checked ? theme.colors.accent : 'transparent',
                  },
                ]}
              >
                {checked ? (
                  <Check size={13} color={theme.colors.background} />
                ) : null}
              </View>
              <Artwork
                coverArt={track.coverArt}
                size={38}
                radius={theme.radius.artwork}
              />
              <View style={styles.rowText}>
                <Text variant="callout" numberOfLines={1}>
                  {track.title}
                </Text>
                <Text variant="caption" tone="secondary" numberOfLines={1}>
                  {[track.artist, track.album].filter(Boolean).join(' — ') || 'Unknown'}
                </Text>
              </View>
            </PressableScale>
          );
        })}
      </ScrollView>

      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}

      <View style={styles.actions}>
        <Button label="Cancel" variant="ghost" onPress={onClose} disabled={busy} />
        <Button
          label={count ? `Add ${count} track${count === 1 ? '' : 's'}` : 'Add tracks'}
          onPress={() => void submit()}
          disabled={count === 0 || busy}
          loading={busy}
        />
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    maxHeight: '82%',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: 1,
    paddingTop: 18,
    paddingHorizontal: 18,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  list: {
    flexGrow: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  check: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    gap: 1,
    minWidth: 0,
  },
  loading: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  hint: {
    paddingVertical: 10,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
});
