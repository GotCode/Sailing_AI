// In-memory expo-file-system mock: lets export functions run and exposes what they wrote.
export const documentDirectory = 'file:///test-documents/';
export const writtenFiles = new Map<string, string>();

export async function writeAsStringAsync(path: string, contents: string): Promise<void> {
  writtenFiles.set(path, contents);
}

export async function readAsStringAsync(path: string): Promise<string> {
  const contents = writtenFiles.get(path);
  if (contents === undefined) throw new Error(`File not found: ${path}`);
  return contents;
}
