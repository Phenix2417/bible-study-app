// Writing a Moments post: words, up to 9 photos or videos (from the library or the camera). Friends see it.
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, View } from 'react-native';

import { pickedFromAsset } from '../chat/record';
import { SheetTitle, openSheet } from '../chat/overlay';
import { Field, FilledBtn, Icon, T } from '../chat/ui';
import type { PickedFile } from '../chat/upload';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { oops, putPost } from './store';
import { startPostUploads } from './uploads';
import type { Post } from './types';

export const openCompose = () => openSheet((close) => <Compose onDone={close} />, { label: 'New post' });

function Compose({ onDone }: { onDone: () => void }) {
  useLang();
  const c = useColors();
  const { api, server } = useApp();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const room = 9 - picked.length;
  const add = (assets: ImagePicker.ImagePickerAsset[]) =>
    setPicked((list) => [...list, ...assets.map((a, i) => pickedFromAsset(a, `${a.type === 'video' ? 'video' : 'photo'}-${Date.now()}-${i}.${a.type === 'video' ? 'mp4' : 'jpg'}`))].slice(0, 9));
  const library = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: room, quality: 0.85 });
      if (!r.canceled) add(r.assets);
    } catch (e) { oops(e); }
  };
  const camera = async () => {
    try {
      if (Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return oops({ message: t('Allow the camera for this app to take photos.') });
      const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (!r.canceled) add(r.assets);
    } catch (e) { oops(e); }
  };
  // Posted at once; the pictures follow in the background (uploads.ts), shown on the post meanwhile.
  const post = async () => {
    if (!text.trim() && !picked.length) return;
    setStatus(t('Posting…'));
    try {
      const p = (await api<{ post: Post }>('POST', '/api/moments', { body: text.trim(), pending: picked.length })).post;
      putPost(p);
      if (picked.length) startPostUploads(api, server, p, picked);
      onDone();
    } catch (e) {
      oops(e);
      setStatus(null);
    }
  };
  return (
    <>
      {/* The Post button by the title, as WeChat's 发表: always in view, never under the keyboard. */}
      <View style={styles.head}>
        <View style={{ flex: 1 }}><SheetTitle>{t('New post')}</SheetTitle></View>
        <FilledBtn testID="moment-post-send" small label={t('Post')} disabled={!!status || (!text.trim() && !picked.length)} onPress={post} style={{ marginBottom: 16 }} />
      </View>
      <Field testID="moment-text" value={text} onChangeText={setText} multiline autoFocus maxLength={5000} placeholder={t('What’s on your mind?')} style={{ minHeight: 110, textAlignVertical: 'top' }} />
      <View style={styles.grid}>
        {picked.map((f, i) => (
          <View key={`${f.uri}${i}`}>
            {f.type.startsWith('video') ? (
              <View style={[styles.tile, { backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }]}><Icon name="play" size={28} color="#fff" /></View>
            ) : (
              <Image source={{ uri: f.uri }} style={[styles.tile, { backgroundColor: c.surface }]} />
            )}
            <Pressable accessibilityLabel={t('Remove')} onPress={() => setPicked((l) => l.filter((_, j) => j !== i))} style={styles.x}>
              <Icon name="close" size={14} color="#fff" />
            </Pressable>
          </View>
        ))}
        {room > 0 ? (
          <>
            <Pressable testID="moment-add-photos" accessibilityRole="button" accessibilityLabel={t('Photos & videos')} onPress={library} style={[styles.tile, styles.add, { backgroundColor: c.surface }]}>
              <Icon name="image" size={26} color={c.muted} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Camera')} onPress={camera} style={[styles.tile, styles.add, { backgroundColor: c.surface }]}>
              <Icon name="camera" size={26} color={c.muted} />
            </Pressable>
          </>
        ) : null}
      </View>
      {status ? <T style={{ color: c.muted, fontSize: 13, marginTop: 8 }}>{status}</T> : null}
    </>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: 76, height: 76, borderRadius: 8 },
  add: { alignItems: 'center', justifyContent: 'center' },
  x: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
});
