import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

export async function pickCoverImage(): Promise<string | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Photo access is needed to choose a playlist cover.');
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.9,
  });
  if (result.canceled) return null;
  return result.assets[0]?.uri ?? null;
}

/**
 * Prepare a picked image for a server-side playlist cover. The picker already
 * crops to a square; this caps the upload size.
 */
export async function prepareCoverUpload(uri: string): Promise<string> {
  const resized = await manipulateAsync(
    uri,
    [{ resize: { width: 1200 } }],
    { compress: 0.9, format: SaveFormat.JPEG },
  );
  return resized.uri;
}
