import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';
import { BottomSheetModal } from './BottomSheetModal';
import { Check } from './icons';
import { PressableScale } from './PressableScale';
import { SettingRow } from './settings/SettingRow';
import { Text } from './Text';

export interface SelectOption<T> {
  value: T;
  label: string;
  hint?: string;
}

export interface SelectRowProps<T> {
  label: string;
  /** Current option hint, shown under the label. */
  description?: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * Settings row: label, current value and a chevron. Tapping it opens a bottom
 * sheet with the options, each with an optional hint and a check on the
 * selected one. Used for long option lists where a pill row takes too much
 * space; short toggles stay as pills.
 */
export function SelectRow<T>({
  label,
  description,
  value,
  options,
  onChange,
  disabled = false,
  testID,
}: SelectRowProps<T>) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => Object.is(option.value, value));
  const selectedLabel = selected?.label ?? String(value);

  const choose = (next: T) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <>
      <SettingRow
        label={label}
        description={description}
        value={selectedLabel}
        kind="select"
        onPress={() => {
          if (!disabled) setOpen(true);
        }}
        disabled={disabled}
        expanded={open}
        testID={testID}
        accessibilityState={{ expanded: open, disabled }}
      />

      <BottomSheetModal
        visible={open}
        onClose={() => setOpen(false)}
        dismissLabel={`Close ${label}`}
        style={[
          styles.sheet,
          {
            backgroundColor: theme.colors.elevated,
            borderColor: theme.colors.border,
            paddingBottom: insets.bottom + 16,
          },
        ]}
      >
        <Text variant="headline" style={styles.title}>
          {label}
        </Text>
        <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
          {options.map((option) => {
            const isSelected = Object.is(option.value, value);
            return (
              <PressableScale
                key={String(option.value)}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityHint={option.hint}
                accessibilityState={{ selected: isSelected }}
                onPress={() => choose(option.value)}
              >
                <View
                  style={[styles.option, { borderBottomColor: theme.colors.border }]}
                >
                  <View style={styles.optionText}>
                    <Text variant="callout" tone={isSelected ? 'accent' : 'primary'}>
                      {option.label}
                    </Text>
                    {option.hint ? (
                      <Text variant="caption" tone="tertiary">
                        {option.hint}
                      </Text>
                    ) : null}
                  </View>
                  {isSelected ? (
                    <Check size={18} color={theme.colors.accent} />
                  ) : (
                    <View style={styles.checkSpacer} />
                  )}
                </View>
              </PressableScale>
            );
          })}
        </ScrollView>
      </BottomSheetModal>
    </>
  );
}

const styles = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: 1,
    paddingTop: 18,
    paddingHorizontal: 18,
    gap: 10,
    maxHeight: '78%',
  },
  title: {
    marginBottom: 4,
  },
  list: {
    flexGrow: 0,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optionText: {
    flex: 1,
    gap: 2,
  },
  checkSpacer: {
    width: 18,
  },
});
