import { useState } from 'react';
import { refreshExcludedSongIds } from '@/services/exclusions';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { ErrorNotice } from '@/ui/ErrorNotice';
import { SelectRow } from '@/ui/SelectRow';
import { SettingRow, SettingRows, SettingsCard, SwitchRow } from '@/ui/settings';
import { STREAM_QUALITIES } from './options';

/** Streaming quality, player details and queue-end behaviour. */
export function PlaybackSection() {
  const server = useAuthStore((state) => state.server);
  const quality = useSettingsStore((state) => state.quality);
  const setQuality = useSettingsStore((state) => state.setQuality);
  const showCodecBadge = useSettingsStore((state) => state.showCodecBadge);
  const toggleCodecBadge = useSettingsStore((state) => state.toggleCodecBadge);
  const continueWithRadio = useSettingsStore((state) => state.continueWithRadio);
  const toggleContinueWithRadio = useSettingsStore((state) => state.toggleContinueWithRadio);
  const [exclusionState, setExclusionState] = useState<'idle' | 'loading' | 'done' | 'error'>(
    'idle',
  );

  const qualityHint = STREAM_QUALITIES.find((item) => item.value === quality)?.hint;

  const refreshExclusions = async () => {
    if (!server || exclusionState === 'loading') return;
    setExclusionState('loading');
    try {
      await refreshExcludedSongIds(server);
      setExclusionState('done');
      setTimeout(() => setExclusionState('idle'), 2500);
    } catch {
      setExclusionState('error');
    }
  };

  return (
    <>
      <SettingsCard
        title="Streaming"
        description="Quality applies to new streams; the server transcodes only when asked."
      >
        <SettingRows>
          <SelectRow
            label="Streaming quality"
            description={qualityHint}
            value={quality}
            options={STREAM_QUALITIES}
            onChange={setQuality}
            testID="streaming-quality"
          />
          <SwitchRow
            label="Codec badge in player"
            value={showCodecBadge}
            onValueChange={toggleCodecBadge}
          />
        </SettingRows>
      </SettingsCard>

      <SettingsCard title="Queue">
        <SettingRows>
          <SwitchRow
            label="Continue with radio"
            description="Keep playing random library songs when the queue ends. Shuffle exclusions still apply."
            value={continueWithRadio}
            onValueChange={toggleContinueWithRadio}
          />
          <SettingRow
            label="Shuffle exclusions"
            kind="command"
            value={
              exclusionState === 'loading'
                ? 'Refreshing…'
                : exclusionState === 'done'
                  ? 'Updated'
                  : exclusionState === 'error'
                    ? 'Failed'
                    : 'Refresh'
            }
            onPress={() => void refreshExclusions()}
          />
        </SettingRows>
        {exclusionState === 'error' ? (
          <ErrorNotice message="Could not refresh shuffle exclusions. Check the server and try again." />
        ) : null}
      </SettingsCard>
    </>
  );
}
