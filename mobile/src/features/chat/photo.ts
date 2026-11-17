// Choosing a profile or group photo: a picture from the library (cropped square on phones), uploaded; resolves to its
// file id, or null when nothing was chosen.
import * as ImagePicker from 'expo-image-picker';

import type { Api } from '../../lib/api';
import { pickedFromAsset } from './record';
import { toast } from './store';
import { uploadForPost } from './upload';

export async function choosePhoto(server: string, api: Api, onBusy?: (busy: boolean) => void): Promise<string | null> {
  try {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
    if (r.canceled || !r.assets[0]) return null;
    onBusy?.(true);
    const f = await uploadForPost(server, api, pickedFromAsset(r.assets[0], `photo-${Date.now()}.jpg`));
    return f.id;
  } catch (e: any) {
    toast(e?.status === 0 ? "You're offline. Try again when connected." : e?.message || 'Something went wrong.');
    return null;
  } finally {
    onBusy?.(false);
  }
}
