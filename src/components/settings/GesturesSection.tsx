import { useState } from 'react';
import { usePlaylists } from '@/hooks/useLibrary';
import { serverKey } from '@/core/queryKeys';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { SelectRow } from '@/ui/SelectRow';
import { SettingRow, SettingRows, SettingsCard } from '@/ui/settings';
import { TrashPlaylistSheet } from '@/components/TrashPlaylistSheet';
import { SWIPE_ACTIONS } from './options';

/** Swipe actions and the playlist used by the queue trash. */
export function GesturesSection() {
  const server = useAuthStore((state) => state.server);
  const swipeLeftAction = useSettingsStore((state) => state.swipeLeftAction);
  const swipeRightAction = useSettingsStore((state) => state.swipeRightAction);
  const setSwipeAction = useSettingsStore((state) => state.setSwipeAction);
  const trashPlaylistIds = useSettingsStore((state) => state.trashPlaylistIds);
  const playlists = usePlaylists();
  const [trashOpen, setTrashOpen] = useState(false);
  const trashPlaylistName = server
    ? playlists.data?.find((playlist) => playlist.id === trashPlaylistIds[serverKey(server)])
        ?.name
    : undefined;

  return (
    <>
      <SettingsCard
        title="Swipe actions"
        description="Swipe right on a song to reveal the left action; swipe left to reveal the right one. The action is applied when you pass the threshold."
      >
        <SettingRows>
          <SelectRow
            label="Swipe right"
            value={swipeRightAction}
            options={SWIPE_ACTIONS}
            onChange={(action) => setSwipeAction('right', action)}
            testID="swipe-right"
          />
          <SelectRow
            label="Swipe left"
            value={swipeLeftAction}
            options={SWIPE_ACTIONS}
            onChange={(action) => setSwipeAction('left', action)}
            testID="swipe-left"
          />
        </SettingRows>
      </SettingsCard>

      <SettingsCard
        title="Queue trash"
        description="Swipe left on a queue row to move it to Trash. The playlist is automatically excluded from shuffle and radio."
      >
        <SettingRows>
          <SettingRow
            label="Trash playlist"
            value={trashPlaylistName ?? 'Not set'}
            onPress={() => setTrashOpen(true)}
          />
        </SettingRows>
      </SettingsCard>

      <TrashPlaylistSheet visible={trashOpen} onClose={() => setTrashOpen(false)} />
    </>
  );
}
