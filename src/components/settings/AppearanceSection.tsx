import { useState } from 'react';
import { ACCENT_PRESETS } from '@/theme/palette';
import { useTheme } from '@/theme/ThemeProvider';
import { useSettingsStore } from '@/stores/settings';
import { Button } from '@/ui/Button';
import { Input } from '@/ui/Input';
import {
  OptionGroup,
  SettingRows,
  SettingsCard,
  SwitchRow,
} from '@/ui/settings';
import { Text } from '@/ui/Text';
import {
  CHROME_SHAPES,
  PERFORMANCE_MODES,
  THEME_PREFERENCES,
} from './options';

/** Theme, accent, chrome shape and performance. */
export function AppearanceSection() {
  const theme = useTheme();
  const themePreference = useSettingsStore((state) => state.themePreference);
  const setThemePreference = useSettingsStore((state) => state.setThemePreference);
  const chromeRadius = useSettingsStore((state) => state.chromeRadius);
  const setChromeRadius = useSettingsStore((state) => state.setChromeRadius);
  const performanceModeSetting = useSettingsStore((state) => state.performanceMode);
  const setPerformanceMode = useSettingsStore((state) => state.setPerformanceMode);
  const reduceBlur = useSettingsStore((state) => state.reduceBlur);
  const toggleReduceBlur = useSettingsStore((state) => state.toggleReduceBlur);
  const accentColor = useSettingsStore((state) => state.accentColor);
  const setAccentColor = useSettingsStore((state) => state.setAccentColor);
  const [hexInput, setHexInput] = useState(accentColor ?? '');
  const [hexError, setHexError] = useState<string | null>(null);

  const accentOptions = [
    { value: null, label: 'Artwork', swatch: theme.colors.accent },
    ...ACCENT_PRESETS.map((preset) => ({
      value: preset.value,
      label: preset.name,
      swatch: preset.value,
    })),
  ];

  const chooseAccent = (color: string | null) => {
    setAccentColor(color);
    setHexInput(color ?? '');
    setHexError(null);
  };

  const applyHex = () => {
    const raw = hexInput.trim();
    const normalized = raw.startsWith('#') ? raw : `#${raw}`;
    if (!/^#[0-9a-f]{6}$/i.test(normalized)) {
      setHexError('Use a 6-digit hex colour, for example #FA2D48.');
      return;
    }
    setHexError(null);
    setHexInput(normalized.toUpperCase());
    setAccentColor(normalized);
  };

  return (
    <>
      <SettingsCard title="Look" testID="theme-preference">
        <OptionGroup
          label="Theme"
          value={themePreference}
          options={THEME_PREFERENCES}
          onChange={setThemePreference}
        />
        <OptionGroup
          label="Accent colour"
          value={accentColor}
          options={accentOptions}
          onChange={chooseAccent}
        />
        <Input
          label="Custom colour"
          placeholder="#FA2D48"
          value={hexInput}
          onChangeText={(value) => {
            setHexInput(value);
            setHexError(null);
          }}
          onSubmitEditing={applyHex}
          autoCapitalize="characters"
          maxLength={7}
          accessibilityLabel="Custom accent hex colour"
          error={hexError ?? undefined}
          hint="Any 6-digit hex; contrast is corrected automatically."
        />
        <Button
          label="Apply colour"
          variant="secondary"
          size="sm"
          onPress={applyHex}
        />
        <OptionGroup
          label="Player and tab shape"
          value={chromeRadius}
          options={CHROME_SHAPES}
          onChange={setChromeRadius}
        />
      </SettingsCard>

      <SettingsCard
        title="Performance"
        description="Cuts blur, motion and high-resolution artwork on weak devices. Auto turns it on at 2 GB of RAM or less."
        testID="performance-mode"
      >
        <OptionGroup
          value={performanceModeSetting}
          options={PERFORMANCE_MODES}
          onChange={setPerformanceMode}
        />
        <Text variant="caption" tone="tertiary">
          {performanceModeSetting === 'auto'
            ? theme.performanceMode
              ? 'Auto: on — this device has 2 GB of RAM or less.'
              : 'Auto: off — this device does not need it.'
            : theme.performanceMode
              ? 'On — reduced visuals and no backdrop blur.'
              : 'Off — the full visual experience.'}
        </Text>
        {!theme.performanceMode ? (
          <SettingRows>
            <SwitchRow
              label="Reduce blur effects"
              value={reduceBlur}
              onValueChange={toggleReduceBlur}
            />
          </SettingRows>
        ) : null}
      </SettingsCard>
    </>
  );
}
