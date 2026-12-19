import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BackButton } from '@/components/BackButton';
import { Screen } from '@/components/Screen';
import { runStorageSpike, type StorageSpikeResult } from '@/services/storageSpike';
import { useTheme } from '@/theme/ThemeProvider';
import { Button } from '@/ui/Button';
import { ErrorNotice } from '@/ui/ErrorNotice';
import { Surface } from '@/ui/Surface';
import { Text } from '@/ui/Text';

/**
 * Dev-only M0 harness. Open with `laila://dev/storage-spike`; it uses a
 * throwaway SQLite file and never touches the real offline index.
 */
export default function StorageSpikeScreen() {
  const theme = useTheme();
  const { rows: rowsParam } = useLocalSearchParams<{ rows?: string }>();
  const autoRan = useRef(false);
  const running = useRef(false);
  const [runningRows, setRunningRows] = useState<number | null>(null);
  const [phase, setPhase] = useState('');
  const [result, setResult] = useState<StorageSpikeResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (rows: number) => {
    if (running.current) return;
    running.current = true;
    setRunningRows(rows);
    setPhase('starting');
    setError(null);
    setResult(null);
    try {
      setResult(await runStorageSpike(rows, setPhase));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Storage spike failed.');
    } finally {
      running.current = false;
      setRunningRows(null);
      setPhase('');
    }
  };

  useEffect(() => {
    if (autoRan.current) return;
    const rows = Number(rowsParam);
    if (rows !== 20_000 && rows !== 100_000) return;
    autoRan.current = true;
    const timer = setTimeout(() => void run(rows), 0);
    return () => clearTimeout(timer);
  }, [rowsParam]);

  return (
    <Screen
      title="Storage spike"
      subtitle="M0 · expo-sqlite · throwaway database"
      right={<BackButton />}
    >
      <View style={styles.body}>
        <Text tone="secondary">
          Runs 20k or 100k synthetic tracks through WAL/FULL, prepared statements,
          collection/queue writes, FTS5, quick_check and VACUUM INTO. Results are
          also written to the native log.
        </Text>
        <View style={styles.actions}>
          <Button
            label="Run 20k"
            onPress={() => void run(20_000)}
            loading={runningRows === 20_000}
            disabled={runningRows !== null}
          />
          <Button
            label="Run 100k"
            variant="secondary"
            onPress={() => void run(100_000)}
            loading={runningRows === 100_000}
            disabled={runningRows !== null}
          />
        </View>
        {phase ? <Text tone="secondary">Running: {phase}…</Text> : null}
        {error ? <ErrorNotice message={error} /> : null}
        {result ? (
          <Surface bordered style={{ padding: 16, gap: 6 }}>
            <Text variant="headline">Result · {result.rows.toLocaleString()} rows</Text>
            <Text selectable style={styles.json}>
              {JSON.stringify(result, null, 2)}
            </Text>
          </Surface>
        ) : null}
        <Text variant="caption" tone="tertiary">
          {theme.mode} · press Back when finished; the spike deletes its DB.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 16,
    paddingBottom: 32,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  json: {
    fontFamily: 'monospace',
    fontSize: 11,
    lineHeight: 16,
  },
});
