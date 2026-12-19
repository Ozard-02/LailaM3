import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { serverKey } from '@/core/queryKeys';
import { useAuthStore } from '@/stores/auth';
import { useSegueStore, type SegueStatus } from '@/stores/segue';
import { resolveHubUrl, useSettingsStore } from '@/stores/settings';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { SettingRow, SettingRows, SettingsCard } from '@/ui/settings';
import { Text } from '@/ui/Text';

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function segueLabel(status: SegueStatus): string {
  switch (status) {
    case 'connected':
      return 'Connected';
    case 'connecting':
      return 'Searching…';
    case 'nohub':
      return 'Not found';
    case 'error':
      return 'Connection failed';
    case 'idle':
    case 'disconnected':
      return 'Not connected';
  }
}

function SegueHubEditor({
  serverKeyValue,
  initialUrl,
}: {
  serverKeyValue: string;
  initialUrl: string;
}) {
  const setHubUrlForServer = useSettingsStore((state) => state.setHubUrlForServer);
  const [value, setValue] = useState(initialUrl);
  const [saved, setSaved] = useState(false);
  const dirty = value.trim() !== initialUrl.trim();

  const save = () => {
    setHubUrlForServer(serverKeyValue, value);
    setSaved(true);
  };

  return (
    <View style={styles.editor}>
      <Input
        label="Hub URL"
        placeholder="https://music.example.com/connect"
        value={value}
        onChangeText={(next) => {
          setValue(next);
          setSaved(false);
        }}
        onSubmitEditing={save}
        autoCapitalize="none"
        keyboardType="url"
        accessibilityLabel="Segue hub URL"
        hint="Leave empty to auto-discover at /connect/. Saved for this server only."
      />
      <View style={styles.actions}>
        <Button
          label="Save hub URL"
          variant="secondary"
          size="sm"
          disabled={!dirty}
          onPress={save}
        />
        {saved ? (
          <Text variant="caption" tone="tertiary">
            Saved for this server.
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Navidrome and Segue status for the active server/device. */
export function ServicesCard() {
  const server = useAuthStore((state) => state.server);
  const segueStatus = useSegueStore((state) => state.status);
  const hub = useSegueStore((state) => state.hub);
  const hubUrl = useSettingsStore((state) => state.hubUrl);
  const hubUrlByServer = useSettingsStore((state) => state.hubUrlByServer);
  const [advanced, setAdvanced] = useState(false);

  const activeKey = serverKey(server);
  const manualHubUrl = resolveHubUrl({ hubUrl, hubUrlByServer }, activeKey);
  const discoveryFailed = segueStatus === 'nohub' || segueStatus === 'error';
  const showHubEditor = Boolean(server) && (advanced || discoveryFailed);

  const segueDescription = server
    ? segueStatus === 'connected' && hub
      ? `Uses your Navidrome login · ${hostOf(hub.httpUrl)}`
      : discoveryFailed
        ? 'Uses your Navidrome login · no hub found at /connect/'
        : 'Uses your Navidrome login; no separate account.'
    : 'Connect a server first.';

  return (
    <SettingsCard
      title="Services"
      description="Segue reuses your Navidrome login and keeps no separate account."
      testID="services"
    >
      <SettingRows>
        <SettingRow
          label="Navidrome"
          value={server ? 'Connected' : 'Not connected'}
          description={server ? `${hostOf(server.url)} · ${server.username}` : undefined}
        />
        <SettingRow
          label="Segue"
          value={segueLabel(segueStatus)}
          description={segueDescription}
        />
      </SettingRows>

      {server && !discoveryFailed ? (
        <View style={styles.advancedRow}>
          <Button
            label={advanced ? 'Hide advanced' : 'Advanced'}
            size="sm"
            variant="ghost"
            onPress={() => setAdvanced((value) => !value)}
          />
        </View>
      ) : null}

      {showHubEditor ? (
        <>
          {discoveryFailed ? (
            <Text variant="caption" tone="secondary">
              Auto-discovery failed. Enter a hub URL only if your proxy publishes it
              somewhere other than /connect/.
            </Text>
          ) : null}
          <SegueHubEditor
            key={activeKey}
            serverKeyValue={activeKey}
            initialUrl={manualHubUrl}
          />
        </>
      ) : null}
    </SettingsCard>
  );
}

const styles = StyleSheet.create({
  advancedRow: {
    alignItems: 'flex-start',
  },
  editor: {
    gap: 8,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
});
