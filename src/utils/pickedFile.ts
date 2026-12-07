// Read a file chosen with expo-document-picker, as text or bytes, on web, iOS and Android.
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { base64ToBytes } from './base64';

export interface PickedAsset {
  uri: string;
  name?: string;
  size?: number;
  /** Web only: the browser File object */
  file?: { text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> };
}

export async function readPickedText(asset: PickedAsset): Promise<string> {
  if (asset.file) return asset.file.text();
  if (Platform.OS === 'web') return (await fetch(asset.uri)).text();
  return FileSystem.readAsStringAsync(asset.uri);
}

export async function readPickedBytes(asset: PickedAsset): Promise<Uint8Array> {
  if (asset.file) return new Uint8Array(await asset.file.arrayBuffer());
  if (Platform.OS === 'web') return new Uint8Array(await (await fetch(asset.uri)).arrayBuffer());
  const b64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
  return base64ToBytes(b64);
}
