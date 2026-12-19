import { File, UploadType } from 'expo-file-system';
import type { ServerConfig } from '@/core/models';
import {
  AUTHORIZATION_HEADER,
  NavidromeError,
  navidromeErrorMessage,
  navidromeUrl,
} from '@/core/navidrome/api';
import { logger } from '@/core/utils/logger';

const UPLOAD_TIMEOUT_MS = 60_000;

export interface CoverUploadResult {
  refreshedToken: string | null;
}

function refreshedToken(headers: Record<string, string>): string | null {
  const key = Object.keys(headers).find(
    (name) => name.toLowerCase() === AUTHORIZATION_HEADER.toLowerCase(),
  );
  if (!key) return null;
  return headers[key]?.replace(/^Bearer\s+/i, '').trim() || null;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Android needs the native multipart uploader here. React Native's fetch +
 * FormData path fails before sending a local file on some devices/proxies;
 * expo-file-system opens the file itself and reports the HTTP status.
 */
export async function uploadCover(
  server: ServerConfig,
  token: string,
  playlistId: string,
  uri: string,
): Promise<CoverUploadResult> {
  const file = new File(uri);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const result = await file.upload(
      navidromeUrl(server, `/api/playlist/${encodeURIComponent(playlistId)}/image`),
      {
        httpMethod: 'POST',
        uploadType: UploadType.MULTIPART,
        fieldName: 'image',
        mimeType: 'image/jpeg',
        headers: {
          ...server.headers,
          [AUTHORIZATION_HEADER]: `Bearer ${token}`,
        },
        signal: controller.signal,
      },
    );
    if (result.status < 200 || result.status >= 300) {
      logger.warn('Playlist cover upload rejected', {
        status: result.status,
        bytes: file.size ?? 0,
      });
      throw new NavidromeError(result.status, navidromeErrorMessage(result.status));
    }
    return { refreshedToken: refreshedToken(result.headers) };
  } catch (error) {
    if (error instanceof NavidromeError) throw error;
    logger.warn('Playlist cover upload failed', {
      error: error instanceof Error ? error.name : typeof error,
      message: message(error),
      bytes: file.size ?? 0,
    });
    if (controller.signal.aborted) {
      throw new NavidromeError(0, 'The server did not respond in time (cover upload).');
    }
    throw new NavidromeError(0, 'Could not reach the server (cover upload).');
  } finally {
    clearTimeout(timeout);
  }
}
