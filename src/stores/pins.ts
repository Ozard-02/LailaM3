import { create } from 'zustand';
import type { Album, Playlist } from '@/core/models';
import { samePinSet, type PersistedPins } from '@/core/storage/pinsRepository';
import { logger } from '@/core/utils/logger';
import { pinsRepository } from '@/services/pinsRepository';
import { registerFlusher } from '@/services/persistFlush';

export interface PinsState {
  albums: Album[];
  playlists: Playlist[];
  favourites: boolean;
  toggleAlbum: (album: Album) => void;
  togglePlaylist: (playlist: Playlist) => void;
  toggleFavourites: () => void;
}

function persisted(state: PinsState): PersistedPins {
  return {
    albums: state.albums,
    playlists: state.playlists,
    favourites: state.favourites,
  };
}

export const usePinsStore = create<PinsState>()((set) => ({
  albums: [],
  playlists: [],
  favourites: false,
  toggleAlbum: (album) =>
    set((state) => ({
      albums: state.albums.some((item) => item.id === album.id)
        ? state.albums.filter((item) => item.id !== album.id)
        : [{ ...album, songs: undefined }, ...state.albums],
    })),
  togglePlaylist: (playlist) =>
    set((state) => ({
      playlists: state.playlists.some((item) => item.id === playlist.id)
        ? state.playlists.filter((item) => item.id !== playlist.id)
        : [{ ...playlist, songs: undefined }, ...state.playlists],
    })),
  toggleFavourites: () => set((state) => ({ favourites: !state.favourites })),
}));

const isTest = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
if (!isTest) {
  let ready = false;
  let writeChain: Promise<void> = Promise.resolve();

  void pinsRepository
    .load()
    .then((saved) => {
      if (!saved) return;
      const current = usePinsStore.getState();
      if (current.albums.length || current.playlists.length || current.favourites) {
        return;
      }
      usePinsStore.setState({
        albums: saved.albums,
        playlists: saved.playlists,
        favourites: saved.favourites,
      });
    })
    .catch((error) => {
      logger.warn('Could not load pinned items', { error });
    })
    .finally(() => {
      ready = true;
    });

  usePinsStore.subscribe((state, previous) => {
    if (!ready) return;
    const before = persisted(previous);
    const after = persisted(state);
    if (samePinSet(before, after)) return;
    writeChain = writeChain
      .catch(() => undefined)
      .then(() => pinsRepository.save(before, after))
      .catch((error) => {
        logger.warn('Could not save pinned items', { error });
      });
  });

  registerFlusher({ flush: () => writeChain });
}
