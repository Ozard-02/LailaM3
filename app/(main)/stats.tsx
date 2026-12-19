import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PasswordSheet } from '@/components/PasswordSheet';
import { Screen } from '@/components/Screen';
import { SectionHeader } from '@/ui/SectionHeader';
import { computeStats } from '@/core/stats/compute';
import { formatEstimatedTime, resolveStatsPeriod } from '@/core/stats/period';
import type {
  RankedItem,
  StatsPeriodKind,
  StatsSummary,
} from '@/core/stats/types';
import { useListeningHistory } from '@/hooks/useListeningHistory';
import type { HistoryProgress } from '@/services/navidromeHistory';
import { useAuthStore } from '@/stores/auth';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { Artwork } from '@/ui/Artwork';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { ErrorState } from '@/ui/ErrorState';
import { Pill } from '@/ui/Pill';
import { Skeleton } from '@/ui/Skeleton';
import { Sparkles } from '@/ui/icons';
import { Surface } from '@/ui/Surface';
import { Text } from '@/ui/Text';
import { trackCount } from '@/utils/format';

const PERIODS: { kind: StatsPeriodKind; label: string }[] = [
  { kind: 'year', label: 'This year' },
  { kind: 'last30', label: 'Last 30 days' },
  { kind: 'all', label: 'All time' },
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatCount(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function hourLabel(hour: number | null): string {
  if (hour === null) return '—';
  return `${String(hour).padStart(2, '0')}:00`;
}

function progressLabel(progress: HistoryProgress): string {
  const phase = progress.phase === 'history' ? 'Loading plays' : 'Resolving tracks';
  const count =
    progress.total === null
      ? formatCount(progress.loaded)
      : `${formatCount(progress.loaded)} of ${formatCount(progress.total)}`;
  return `${phase}… ${count}`;
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statCell}>
      <Text variant="headline">{value}</Text>
      <Text variant="caption" tone="secondary">
        {label}
      </Text>
    </View>
  );
}

function Hero({ summary }: { summary: StatsSummary }) {
  const theme = useTheme();
  return (
    <Surface style={styles.hero} bordered>
      <View style={styles.heroTop}>
        <View>
          <Text variant="label" tone="tertiary">
            Plays
          </Text>
          <Text variant="display" headingLevel={null} testID="stats-plays">
            {formatCount(summary.plays)}
          </Text>
        </View>
        <Sparkles size={26} color={theme.colors.accent} />
      </View>
      <View style={styles.heroStats}>
        <StatCell label="Listening time" value={formatEstimatedTime(summary.estimatedMs)} />
        <StatCell label="Artists" value={formatCount(summary.uniqueArtists)} />
        <StatCell label="Active days" value={formatCount(summary.activeDays)} />
        <StatCell label="Longest streak" value={`${summary.longestStreak} d`} />
        {summary.precisePlays > 0 ? (
          <StatCell label="Skips" value={formatCount(summary.skippedPlays)} />
        ) : null}
      </View>
      {summary.precisePlays > 0 ? (
        <Text variant="caption" tone="tertiary">
          {formatCount(summary.precisePlays)} precise{' '}
          {summary.precisePlays === 1 ? 'play' : 'plays'} from playback reports.
        </Text>
      ) : null}
    </Surface>
  );
}

function RankedList({
  items,
  kind,
}: {
  items: RankedItem[];
  kind: 'artist' | 'track' | 'album';
}) {
  if (items.length === 0) return null;
  return (
    <View style={styles.rankedList}>
      {items.map((item, index) => {
        const sublabel = kind === 'artist' ? undefined : item.sublabel;
        const plays = trackCount(item.plays, 'play');
        const label = `${index + 1}. ${item.label}${sublabel ? `, ${sublabel}` : ''}, ${plays}`;
        return (
          <View
            key={item.key}
            style={styles.rankedRow}
            accessible
            accessibilityLabel={label}
          >
            <Text variant="caption" tone="tertiary" style={styles.rank}>
              {index + 1}
            </Text>
            <Artwork coverArt={item.coverArt} size={44} />
            <View style={styles.rankedText}>
              <Text variant="callout" numberOfLines={1}>
                {item.label}
              </Text>
              {sublabel ? (
                <Text variant="caption" tone="secondary" numberOfLines={1}>
                  {sublabel}
                </Text>
              ) : null}
            </View>
            <Text variant="caption" tone="secondary">
              {item.plays}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function Bars({
  values,
  labels,
  peak,
  ariaLabel,
}: {
  values: number[];
  labels: string[];
  peak: number | null;
  ariaLabel: string;
}) {
  const theme = useTheme();
  const max = Math.max(1, ...values);
  return (
    <View accessible accessibilityLabel={ariaLabel}>
      <View style={styles.bars}>
        {values.map((value, index) => (
          <View key={`${labels[index]}-${index}`} style={styles.barColumn}>
            <View
              style={[
                styles.bar,
                {
                  height: value > 0 ? Math.max(4, Math.round((value / max) * 56)) : 2,
                  backgroundColor:
                    peak === index ? theme.colors.accent : theme.colors.elevated2,
                },
              ]}
            />
            <Text variant="label" tone="tertiary" style={styles.barLabel}>
              {labels[index]}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function GenreBars({ items }: { items: RankedItem[] }) {
  const theme = useTheme();
  if (items.length === 0) return null;
  const max = Math.max(1, ...items.map((item) => item.plays));
  return (
    <View style={styles.genreList}>
      {items.map((item) => (
        <View key={item.key} style={styles.genreRow}>
          <View style={styles.genreHeader}>
            <Text variant="callout" numberOfLines={1} style={styles.genreLabel}>
              {item.label}
            </Text>
            <Text variant="caption" tone="secondary">
              {item.plays}
            </Text>
          </View>
          <View style={[styles.genreTrack, { backgroundColor: theme.colors.elevated2 }]}>
            <View
              style={[
                styles.genreFill,
                {
                  width: `${Math.max(4, Math.round((item.plays / max) * 100))}%`,
                  backgroundColor: theme.colors.accent,
                },
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

function Personality({ summary }: { summary: StatsSummary }) {
  return (
    <Surface style={styles.personality} bordered>
      <Text variant="label" tone="tertiary">
        Your type
      </Text>
      <Text variant="title">{summary.personality.title}</Text>
      <Text variant="body" tone="secondary">
        {summary.personality.copy}
      </Text>
    </Surface>
  );
}

function LoadingState({ message }: { message: string }) {
  return (
    <View style={styles.loading} testID="stats-loading">
      <Text variant="callout" tone="secondary">
        {message}
      </Text>
      <Skeleton style={{ width: '100%', height: 140, borderRadius: radius.card }} />
      <Skeleton style={{ width: '100%', height: 220, borderRadius: radius.card }} />
      <Skeleton style={{ width: '100%', height: 180, borderRadius: radius.card }} />
    </View>
  );
}

export default function StatsScreen() {
  const theme = useTheme();
  const server = useAuthStore((state) => state.server);
  const [kind, setKind] = useState<StatsPeriodKind>('year');
  const period = useMemo(() => resolveStatsPeriod(kind), [kind]);
  const history = useListeningHistory(period);
  const [passwordDismissed, setPasswordDismissed] = useState(false);

  const summary = useMemo(
    () =>
      history.state.status === 'ready'
        ? computeStats(history.state.plays)
        : null,
    [history.state],
  );

  const passwordVisible =
    history.state.status === 'needs-password' && !passwordDismissed;

  if (!server) return null;

  const type = server.serverType?.toLowerCase();
  if (type && type !== 'navidrome') {
    return (
      <Screen title="Your listening" subtitle="Navidrome only.">
        <EmptyState
          title="Navidrome only"
          message="Listening history comes from Navidrome's native scrobble API."
          icon={<Sparkles size={28} color={theme.colors.textTertiary} />}
        />
      </Screen>
    );
  }

  if (history.state.status === 'unsupported') {
    return (
      <Screen title="Your listening" subtitle="Server history required.">
        <EmptyState
          title="Update Navidrome"
          message="Listening history is available from Navidrome 0.64 or newer. Update the server and try again."
          icon={<Sparkles size={28} color={theme.colors.textTertiary} />}
        />
      </Screen>
    );
  }

  const passwordMessage =
    'Navidrome needs your password once to read your listening history. The password is not saved; a remembered session may keep the token on this device.';

  return (
    <Screen
      title="Your listening"
      subtitle={`${period.label} · from Navidrome's scrobble history`}
    >
      <View style={styles.pills}>
        {PERIODS.map((item) => (
          <Pill
            key={item.kind}
            label={item.label}
            selected={kind === item.kind}
            onPress={() => setKind(item.kind)}
          />
        ))}
      </View>

      {history.state.status === 'idle' || history.state.status === 'loading' ? (
        <LoadingState
          message={
            history.state.status === 'loading' && history.state.progress
              ? progressLabel(history.state.progress)
              : 'Opening your listening history…'
          }
        />
      ) : null}

      {history.state.status === 'needs-password' ? (
        <EmptyState
          title="Unlock listening history"
          message="Enter your Navidrome password once to read the scrobble history. It is only used to obtain a session token."
          icon={<Sparkles size={28} color={theme.colors.textTertiary} />}
          action={
            <Button
              label="Enter password"
              size="sm"
              onPress={() => setPasswordDismissed(false)}
            />
          }
        />
      ) : null}

      {history.state.status === 'error' ? (
        <ErrorState
          title="Could not load listening history"
          message={history.state.message}
          onRetry={history.retry}
        />
      ) : null}

      {history.state.status === 'ready' && summary ? (
        <View style={styles.content} testID="stats-ready">
          {summary.plays === 0 && summary.partialPlays === 0 ? (
            <EmptyState
              title="No scrobbles yet"
              message="Play something, or check that EnableScrobbleHistory is on in Navidrome. History starts at the first scrobble."
              icon={<Sparkles size={28} color={theme.colors.textTertiary} />}
            />
          ) : (
            <>
              <Hero summary={summary} />
              <Personality summary={summary} />

              {summary.topArtists.length > 0 ? (
                <View>
                  <SectionHeader title="Top artists" />
                  <RankedList items={summary.topArtists} kind="artist" />
                </View>
              ) : null}

              {summary.topTracks.length > 0 ? (
                <View>
                  <SectionHeader title="Top tracks" />
                  <RankedList items={summary.topTracks} kind="track" />
                </View>
              ) : null}

              {summary.topAlbums.length > 0 ? (
                <View>
                  <SectionHeader title="Top albums" />
                  <RankedList items={summary.topAlbums} kind="album" />
                </View>
              ) : null}

              {summary.devices.length > 0 ? (
                <View>
                  <SectionHeader title="Devices" />
                  <RankedList items={summary.devices} kind="artist" />
                </View>
              ) : null}

              {summary.topGenres.length > 0 ? (
                <View>
                  <SectionHeader title="Genres" />
                  <GenreBars items={summary.topGenres} />
                </View>
              ) : null}

              <View>
                <SectionHeader title="Listening clock" />
                <Bars
                  values={summary.hours}
                  labels={Array.from({ length: 24 }, (_, hour) =>
                    hour % 3 === 0 ? String(hour) : '',
                  )}
                  peak={summary.peakHour}
                  ariaLabel={`Listening clock. Peak hour ${hourLabel(summary.peakHour)}.`}
                />
                <Text variant="caption" tone="secondary" style={styles.barsCaption}>
                  Peak: {hourLabel(summary.peakHour)}
                  {summary.peakWeekday !== null
                    ? ` · ${WEEKDAYS[summary.peakWeekday]}`
                    : ''}
                </Text>
              </View>

              <View>
                <SectionHeader title="Months" />
                <Bars
                  values={summary.months}
                  labels={MONTHS}
                  peak={summary.peakMonth}
                  ariaLabel={`Plays by month. Peak month ${
                    summary.peakMonth !== null ? MONTH_NAMES[summary.peakMonth] : 'none'
                  }.`}
                />
              </View>

              <View style={styles.notes}>
                {history.state.truncated ? (
                  <Text variant="caption" tone="secondary">
                    Showing up to 20,000 plays. Choose a shorter period for the full
                    picture.
                  </Text>
                ) : null}
                {summary.unresolvedPlays > 0 ? (
                  <Text variant="caption" tone="secondary">
                    {formatCount(summary.unresolvedPlays)} plays are no longer in the
                    library and are left out of the top lists.
                  </Text>
                ) : null}
                {history.state.preciseError ? (
                  <Text variant="caption" tone="secondary">
                    Precise playback data could not be loaded; showing scrobble
                    history only.
                  </Text>
                ) : null}
                {summary.partialPlays > 0 ? (
                  <Text variant="caption" tone="secondary">
                    {formatCount(summary.partialPlays)} short sessions are included in
                    listening time but not counted as plays.
                  </Text>
                ) : null}
                <Text variant="caption" tone="tertiary">
                  {summary.precisePlays > 0
                    ? `Listening time is exact for ${formatCount(
                        summary.precisePlays,
                      )} plays from playback reports.${
                        summary.plays > summary.precisePlays
                          ? ` ${formatCount(
                              summary.plays - summary.precisePlays,
                            )} scrobble-only plays use track length.`
                          : ''
                      }`
                    : 'Estimated time is the sum of track lengths, not exact listening time. Connect a Segue hub with precise playback sessions for exact minutes, skips and devices.'}
                </Text>
              </View>
            </>
          )}
        </View>
      ) : null}

      <PasswordSheet
        visible={passwordVisible}
        title="Server password"
        message={passwordMessage}
        error={history.state.status === 'needs-password' ? history.state.error : null}
        onClose={() => {
          setPasswordDismissed(true);
          history.clearPassword();
        }}
        onSubmit={(password) => {
          setPasswordDismissed(false);
          history.submitPassword(password);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  content: {
    gap: 24,
    paddingBottom: 32,
  },
  hero: {
    padding: 20,
    gap: 18,
    borderRadius: radius.card,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  heroStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
  },
  statCell: {
    minWidth: 92,
    gap: 2,
  },
  personality: {
    padding: 18,
    gap: 6,
    borderRadius: radius.card,
  },
  rankedList: {
    gap: 2,
  },
  rankedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  rank: {
    width: 18,
    textAlign: 'center',
  },
  rankedText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  genreList: {
    gap: 12,
  },
  genreRow: {
    gap: 5,
  },
  genreHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  genreLabel: {
    flex: 1,
  },
  genreTrack: {
    height: 8,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  genreFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    height: 76,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  bar: {
    width: '100%',
    borderRadius: 3,
  },
  barLabel: {
    fontSize: 9,
    letterSpacing: 0,
  },
  barsCaption: {
    marginTop: 8,
  },
  notes: {
    gap: 6,
  },
  loading: {
    gap: 14,
  },
});
