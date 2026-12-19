import { StyleSheet, View } from 'react-native';
import { Pill } from '@/ui/Pill';
import { Text } from '@/ui/Text';

export interface PillOption<T> {
  value: T;
  label: string;
  /** Optional colour dot, used by the accent swatches. */
  swatch?: string;
}

export interface OptionGroupProps<T> {
  label?: string;
  value: T;
  options: readonly PillOption<T>[];
  onChange: (value: T) => void;
  testID?: string;
}

/** Short, self-explanatory choices (2-4): theme, shape, performance, accent. */
export function OptionGroup<T>({
  label,
  value,
  options,
  onChange,
  testID,
}: OptionGroupProps<T>) {
  return (
    <View style={styles.group} testID={testID}>
      {label ? (
        <Text variant="caption" tone="secondary">
          {label}
        </Text>
      ) : null}
      <View style={styles.options}>
        {options.map((option) => (
          <Pill
            key={String(option.value)}
            label={option.label}
            selected={Object.is(option.value, value)}
            onPress={() => onChange(option.value)}
            icon={
              option.swatch ? (
                <View style={[styles.swatch, { backgroundColor: option.swatch }]} />
              ) : undefined
            }
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: 6,
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  swatch: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
});
