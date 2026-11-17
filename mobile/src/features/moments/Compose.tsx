// Writing a Moments post: words, up to 9 photos or videos (from the library or the camera). Friends see it.
// A page of its own (app/moments/compose.tsx), as WeChat's 发表文字 — not a pop-up panel: on Android a panel with a box
// to type in didn't show at all once the keyboard came up.
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { pickedFromAsset } from '../chat/record';
import { Field, FilledBtn, Icon, T, TitleBar } from '../chat/ui';
import type { PickedFile } from '../chat/upload';
import { getLang, t, useLang } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';
import { oops, putPost } from './store';
import { startPostUploads } from './uploads';
import type { Post } from './types';

export const openCompose = () => router.push('/moments/compose');

export function ComposePage() {
  useLang();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const onDone = () => (router.canGoBack() ? router.back() : router.navigate('/moments'));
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
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {/* The Post button in the title bar, as WeChat's 发表: always in view, never under the keyboard. */}
      <TitleBar title={t('New post')} onBack={onDone} backLabel="Cancel"
        menu={<FilledBtn testID="moment-post-send" small label={t('Post')} disabled={!!status || (!text.trim() && !picked.length)} onPress={post} style={{ marginRight: 8 }} />} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 + insets.bottom }} keyboardShouldPersistTaps="handled">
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
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: 76, height: 76, borderRadius: 8 },
  add: { alignItems: 'center', justifyContent: 'center' },
  x: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
});
