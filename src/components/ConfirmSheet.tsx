import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { BottomSheetModal } from '@/ui/BottomSheetModal';
import { Button } from '@/ui/Button';
import { Text } from '@/ui/Text';

export interface ConfirmSheetProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

/** Small destructive confirmation sheet used by delete actions. */
export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  error,
  onClose,
  onConfirm,
}: ConfirmSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      dismissLabel="Dismiss confirmation"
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
      <Text variant="body" tone="secondary">
        {message}
      </Text>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button label="Cancel" variant="ghost" onPress={onClose} disabled={busy} />
        <Button
          label={confirmLabel}
          variant={danger ? 'danger' : 'primary'}
          onPress={onConfirm}
          disabled={busy}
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
