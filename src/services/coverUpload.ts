import type { ServerConfig } from '@/core/models';
import { uploadPlaylistCover } from '@/core/navidrome/api';

export interface CoverUploadResult {
  refreshedToken: string | null;
}

/** Web path: turn the selected file URI into a Blob and POST the form. */
export async function uploadCover(
  server: ServerConfig,
  token: string,
  playlistId: string,
  uri: string,
): Promise<CoverUploadResult> {
  const form = new FormData();
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Could not read the selected image.');
  form.append('image', await response.blob(), 'cover.jpg');
  const refreshedToken = await uploadPlaylistCover(server, token, playlistId, form);
  return { refreshedToken };
}
