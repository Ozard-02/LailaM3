import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowRight, Lock, Plus, Server, User, X } from '@/ui/icons';
import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/ui/Button';
import { ErrorNotice } from '@/ui/ErrorNotice';
import { IconButton } from '@/ui/IconButton';
import { Input } from '@/ui/Input';
import { Surface } from '@/ui/Surface';
import { Text } from '@/ui/Text';
import {
  useAuthStore,
  type BatchConnectResult,
} from '@/stores/auth';
import { useTheme } from '@/theme/ThemeProvider';

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

interface ServerRow {
  id: number;
  url: string;
}

export default function MultiLoginScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const adding = add === '1';
  const insets = useSafeAreaInsets();
  const connectMany = useAuthStore((state) => state.connectMany);
  const connecting = useAuthStore((state) => state.connecting);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [servers, setServers] = useState<ServerRow[]>([{ id: 0, url: '' }]);
  const nextId = useRef(1);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<BatchConnectResult[]>([]);

  const updateServer = (id: number, url: string) => {
    setResults([]);
    setServers((current) =>
      current.map((row) => (row.id === id ? { ...row, url } : row)),
    );
  };

  const addServer = () => {
    setResults([]);
    setServers((current) => [...current, { id: nextId.current++, url: '' }]);
  };

  const removeServer = (id: number) => {
    setResults([]);
    setServers((current) => current.filter((row) => row.id !== id));
  };

  const submit = async () => {
    setError(null);
    setResults([]);
    const urls = servers.map((row) => row.url.trim()).filter(Boolean);
    if (!username.trim() || !password) {
      setError('Enter the username and password once for all servers.');
      return;
    }
    if (urls.length === 0) {
      setError('Enter at least one server URL.');
      return;
    }
    const unique = Array.from(new Set(urls));
    const outcome = await connectMany(
      { urls: unique, username, password },
      { remember },
    );
    setResults(outcome);
    if (outcome.length > 0 && outcome.every((item) => item.ok)) {
      if (adding) router.back();
      else router.replace('/(main)');
    }
  };

  const succeeded = results.filter((item) => item.ok).length;

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <LinearGradient
        colors={[theme.colors.accentSoft, 'transparent']}
        style={StyleSheet.absoluteFill}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 0.9 }}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            {
              paddingTop: insets.top + 24,
              paddingBottom: insets.bottom + 32,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Surface
            variant="raised"
            bordered
            radius={theme.radius.card}
            style={styles.card}
            testID="multi-login-card"
          >
            <Text variant="title">Multiple servers</Text>
            <Text variant="caption" tone="secondary">
              Use one username and password for several servers. Each server gets its
              own saved session; the password is never stored.
            </Text>
            <Text variant="caption" tone="tertiary">
              Uses username + password sign-in. API keys are per server and must be
              added one at a time.
            </Text>

            <Input
              label="Username"
              placeholder="your username"
              value={username}
              onChangeText={setUsername}
              autoComplete="username"
              textContentType="username"
              accessibilityLabel="Username"
              trailing={<User size={18} color={theme.colors.textTertiary} />}
            />
            <Input
              label="Password"
              placeholder="your password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              accessibilityLabel="Password"
              trailing={<Lock size={18} color={theme.colors.textTertiary} />}
              hint="Used once to derive a token for each server. It is never stored."
            />

            <View style={styles.serversHeader}>
              <Text variant="caption" tone="secondary">
                Servers
              </Text>
              <Button
                label="Add another server"
                size="sm"
                variant="ghost"
                icon={<Plus size={14} color={theme.colors.text} />}
                onPress={addServer}
              />
            </View>

            <View style={styles.servers}>
              {servers.map((row, index) => (
                <View key={row.id} style={styles.serverRow}>
                  <Input
                    label={index === 0 ? 'Server URL' : `Server URL ${index + 1}`}
                    placeholder="https://music.example.com"
                    value={row.url}
                    onChangeText={(value) => updateServer(row.id, value)}
                    keyboardType="url"
                    autoComplete="url"
                    textContentType="URL"
                    accessibilityLabel={
                      index === 0 ? 'Server URL' : `Server URL ${index + 1}`
                    }
                    trailing={<Server size={18} color={theme.colors.textTertiary} />}
                    containerStyle={styles.serverInput}
                  />
                  {servers.length > 1 ? (
                    <IconButton
                      label={`Remove server URL ${index + 1}`}
                      size={34}
                      variant="soft"
                      onPress={() => removeServer(row.id)}
                    >
                      <X size={16} color={theme.colors.textSecondary} />
                    </IconButton>
                  ) : null}
                </View>
              ))}
            </View>

            <Button
              label="Remember these servers"
              size="sm"
              variant={remember ? 'secondary' : 'ghost'}
              onPress={() => setRemember((value) => !value)}
              icon={
                <View
                  style={[
                    styles.check,
                    {
                      backgroundColor: remember
                        ? theme.colors.accent
                        : 'transparent',
                      borderColor: remember
                        ? theme.colors.accent
                        : theme.colors.borderStrong,
                    },
                  ]}
                />
              }
            />
            <Text variant="caption" tone="tertiary">
              {remember
                ? 'A remembered session stores a separate replayable token for each server on this device. Do not use it on a shared device.'
                : 'Without remember, the tokens stay in memory and each server asks for its secret again after a reload.'}
            </Text>

            {error ? <ErrorNotice message={error} /> : null}

            {results.length > 0 ? (
              <View style={styles.results}>
                <Text variant="caption" tone="secondary">
                  {`Connected to ${succeeded} of ${results.length} server${
                    results.length === 1 ? '' : 's'
                  }.`}
                </Text>
                {results.map((item) => (
                  <Text
                    key={item.url}
                    variant="caption"
                    tone={item.ok ? 'secondary' : 'danger'}
                  >
                    {hostOf(item.url)} —{' '}
                    {item.ok
                      ? `Connected${item.serverType ? ` · ${item.serverType}` : ''}`
                      : item.error}
                  </Text>
                ))}
              </View>
            ) : null}

            <Button
              label={adding ? 'Add servers' : 'Connect to servers'}
              size="lg"
              fullWidth
              loading={connecting}
              onPress={() => void submit()}
              icon={<ArrowRight size={18} color="#fff" />}
            />
            <Button
              label="Back"
              size="sm"
              variant="ghost"
              onPress={() => {
                if (adding) router.back();
                else router.replace('/login');
              }}
            />
          </Surface>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 14,
    padding: 24,
  },
  serversHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  servers: {
    gap: 10,
  },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  serverInput: {
    flex: 1,
  },
  check: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
  },
  results: {
    gap: 4,
  },
});
