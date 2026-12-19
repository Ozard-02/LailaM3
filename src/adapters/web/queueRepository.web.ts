import { createCoalescedJSONStorage } from '@/adapters/storage/coalesced';
import { createMemoryQueueRepository } from '@/adapters/storage/queueRepository.memory';
import type { Track } from '@/core/models';
import type { QueueState, RepeatMode } from '@/core/queue/reducer';
import type { PersistedQueue } from '@/core/storage/queueRepository';
import { appStore } from '@/services/appStorage';

interface LegacyPlayerPersisted {
  queueState: QueueState;
  volume: number;
}

const storage = createCoalescedJSONStorage<LegacyPlayerPersisted>(
  {
    getItem: (name) => appStore.get(name),
    setItem: (name, value) => appStore.set(name, value),
    removeItem: (name) => appStore.remove(name),
  },
  {
    changed: (next, previous) =>
      next.queueState !== previous.queueState || next.volume !== previous.volume,
  },
);

function tracks(value: unknown): Track[] | null {
  if (!Array.isArray(value)) return null;
  const result: Track[] = [];
  for (const item of value) {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof (item as Track).id !== 'string' ||
      typeof (item as Track).title !== 'string'
    ) {
      return null;
    }
    result.push(item as Track);
  }
  return result;
}

function queueState(value: unknown): QueueState | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Partial<QueueState>;
  const queue = tracks(raw.queue);
  const upNext = tracks(raw.upNext);
  if (!queue || !upNext) return null;
  const originalQueue =
    raw.originalQueue == null ? null : tracks(raw.originalQueue);
  if (raw.originalQueue != null && !originalQueue) return null;
  const repeat: RepeatMode =
    raw.repeat === 'all' || raw.repeat === 'one' ? raw.repeat : 'off';
  return {
    queue,
    index:
      typeof raw.index === 'number' && Number.isFinite(raw.index)
        ? Math.trunc(raw.index)
        : -1,
    upNext,
    originalQueue,
    repeat,
    shuffle: Boolean(raw.shuffle),
  };
}

export const queueRepository = createMemoryQueueRepository({
  load: async () => {
    const saved = await storage.getItem('laila.player');
    if (!saved) return null;
    const raw: unknown = saved.state;
    const value =
      typeof raw === 'object' && raw !== null && 'queueState' in raw
        ? (raw as LegacyPlayerPersisted)
        : raw;
    const state =
      typeof value === 'object' && value !== null
        ? queueState((value as LegacyPlayerPersisted).queueState ?? value)
        : null;
    if (!state) return null;
    const volume = (value as LegacyPlayerPersisted).volume;
    return {
      state,
      volume:
        typeof volume === 'number' && Number.isFinite(volume)
          ? Math.max(0, Math.min(1, volume))
          : 1,
    };
  },
  save: async (value: PersistedQueue) => {
    await storage.setItem('laila.player', {
      state: { queueState: value.state, volume: value.volume },
      version: 1,
    });
  },
});
