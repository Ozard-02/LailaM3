import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { BottomSheetModal } from '@/ui/BottomSheetModal';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { Text } from '@/ui/Text';

export interface PasswordSheetProps {
  visible: boolean;
  title?: string;
  message?: string;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (password: string) => void;
}

/**
 * One-time server password prompt. The password is used to obtain a JWT and is
 * never persisted; it is cleared as soon as the sheet closes.
 */
export function PasswordSheet({
  visible,
  title = 'Server password',
  message = 'Enter your Navidrome password to get a secure session token. It is not saved on this device.',
  busy = false,
  error,
  onClose,
  onSubmit,
}: PasswordSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [password, setPassword] = useState('');
  const [lastVisible, setLastVisible] = useState(visible);

  if (visible !== lastVisible) {
    setLastVisible(visible);
    if (visible) setPassword('');
  }

  const submit = () => {
    if (!password || busy) return;
    onSubmit(password);
  };

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      dismissLabel="Close password prompt"
      style={[
        styles.sheet,
        {
          backgroundColor: theme.colors.elevated,
          borderColor: theme.colors.border,
          paddingBottom: insets.bottom + 16,
        },
      ]}
    >
      <Text variant="title">{title}</Text>
      <Text variant="caption" tone="secondary">
        {message}
      </Text>
      <Input
        label="Password"
        placeholder="your password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoFocus
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
        error={error ?? undefined}
      />
      <View style={styles.actions}>
        <Button label="Cancel" variant="ghost" onPress={onClose} disabled={busy} />
        <Button
          label="Continue"
          onPress={submit}
          disabled={!password || busy}
          loading={busy}
        />
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: 1,
    paddingTop: 18,
    paddingHorizontal: 18,
    gap: 14,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
});
