import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { BottomSheetModal } from '@/ui/BottomSheetModal';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import { Text } from '@/ui/Text';

export interface PlaylistNameSheetProps {
  visible: boolean;
  title: string;
  submitLabel: string;
  initialName?: string;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (name: string) => void;
}

/** Create or rename a playlist with one name field. */
export function PlaylistNameSheet({
  visible,
  title,
  submitLabel,
  initialName = '',
  busy = false,
  error,
  onClose,
  onSubmit,
}: PlaylistNameSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(initialName);
  const [lastVisible, setLastVisible] = useState(visible);

  if (visible !== lastVisible) {
    setLastVisible(visible);
    if (visible) setName(initialName);
  }

  const trimmed = name.trim();
  const submit = () => {
    if (!trimmed || busy) return;
    onSubmit(trimmed);
  };

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      dismissLabel={`Dismiss ${title.toLowerCase()}`}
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
      <Input
        label="Playlist name"
        placeholder="Road trip"
        value={name}
        onChangeText={setName}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={submit}
        maxLength={80}
        error={error ?? undefined}
      />
      <View style={styles.actions}>
        <Button label="Cancel" variant="ghost" onPress={onClose} disabled={busy} />
        <Button
          label={submitLabel}
          onPress={submit}
          disabled={!trimmed || busy}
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
