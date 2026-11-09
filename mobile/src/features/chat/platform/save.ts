// Save a chat file, on phones: download it, then the system's share sheet (Save to Files, Photos, another app…).
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Linking } from 'react-native';

export async function saveFile(url: string, name: string) {
  try {
    const dir = new Directory(Paths.cache, 'chat-files');
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = new File(dir, name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || 'file');
    if (dest.exists) dest.delete();
    const file = await File.downloadFileAsync(url, dest);
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { dialogTitle: name });
    else await Linking.openURL(url);
  } catch {
    await Linking.openURL(url); // the browser downloads it instead
  }
}
