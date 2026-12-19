import { PressableScale } from '@/ui/PressableScale';
import { Toggle } from '@/ui/Toggle';
import { SettingRowShell, SettingRowText } from './SettingRow';

export interface SwitchRowProps {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

/** Boolean setting with a real switch role and checked state. */
export function SwitchRow({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
  testID,
}: SwitchRowProps) {
  return (
    <PressableScale
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled }}
      aria-checked={value}
      disabled={disabled}
      testID={testID}
      onPress={() => onValueChange(!value)}
    >
      <SettingRowShell style={{ opacity: disabled ? 0.55 : 1 }}>
        <SettingRowText label={label} description={description} />
        <Toggle value={value} disabled={disabled} />
      </SettingRowShell>
    </PressableScale>
  );
}
