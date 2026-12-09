/**
 * Text files the app keeps on the device: in the app's documents folder on a phone, or in
 * browser storage on the web (passage logs, the operation log).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

const WEB_FILE_PREFIX = 'passage_log_file:';

/** Where log files are kept: a file on the device, or browser storage on Web */
export interface LogStorage {
  read(fileName: string): Promise<string | null>;
  write(fileName: string, text: string): Promise<void>;
  /** Full path / location shown to the user */
  location(fileName: string): string;
}

export const deviceLogStorage: LogStorage = {
  async read(fileName) {
    if (Platform.OS === 'web' || !FileSystem.documentDirectory) return AsyncStorage.getItem(WEB_FILE_PREFIX + fileName);
    try {
      return await FileSystem.readAsStringAsync(FileSystem.documentDirectory + fileName);
    } catch {
      return null;
    }
  },
  async write(fileName, text) {
    if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
      await AsyncStorage.setItem(WEB_FILE_PREFIX + fileName, text);
      return;
    }
    await FileSystem.writeAsStringAsync(FileSystem.documentDirectory + fileName, text);
  },
  location(fileName) {
    if (Platform.OS === 'web' || !FileSystem.documentDirectory) return `browser storage: ${fileName}`;
    return FileSystem.documentDirectory + fileName;
  },
};

