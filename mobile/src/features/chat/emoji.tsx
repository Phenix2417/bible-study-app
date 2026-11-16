// The emoji panel under the box (WeChat's 😊 button): tap one to put it where the cursor is; ⌫ takes the last
// character (or emoji) away. The ones used most recently come first.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { Icon, T } from './ui';

export const EMOJI = (
  '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🤭 🤫 🤥 😶 😐 😑 😬 🙄 😯 😦 😧 😮 😲 🥱 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕 ' +
  '👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 👏 🙌 👐 🤲 🤝 🙏 💪 ✍️ ' +
  '❤️ 🧡 💛 💚 💙 💜 🤍 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 ✨ ⭐ 🌟 🔥 💯 ✅ ❌ ❓ ❗ 🎉 🎊 🎁 🎂 🌹 🌸 🌷 🌻 🍀 ☀️ 🌙 ☁️ 🌈 ☔ ❄️ ' +
  '📖 📚 ✝️ ⛪ 🕊️ 🙇 🙋 🤷 🤦 👀 💡 📌 📝 ⏰ 🎵 ☕ 🍵 🍰 🍎 🍉 🍚 🍜 🥟 🍻'
).split(' ');
const RECENT_KEY = 'chat.emoji.recent';

/** Take the last character away (a whole emoji, with its modifiers, at once). */
export function backspace(s: string) {
  const Seg = (Intl as any).Segmenter;
  if (Seg) {
    const parts = [...new Seg(undefined, { granularity: 'grapheme' }).segment(s)];
    return parts.slice(0, -1).map((p: any) => p.segment).join('');
  }
  return Array.from(s).slice(0, -1).join('');
}

export function EmojiPanel({ onPick, onBackspace, bottom }: { onPick: (e: string) => void; onBackspace: () => void; bottom: number }) {
  useLang();
  const c = useColors();
  const [recent, setRecent] = useState<string[]>([]);
  const [w, setW] = useState(0);
  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY).then((r) => r && setRecent(JSON.parse(r))).catch(() => {});
  }, []);
  const pick = (e: string) => {
    onPick(e);
    const next = [e, ...recent.filter((x) => x !== e)].slice(0, 8);
    setRecent(next);
    AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
  };
  const per = Math.max(7, Math.floor((w || 360) / 46));
  const size = w ? w / per : 44;
  const cell = (e: string, k: string) => (
    <Pressable key={k} accessibilityRole="button" accessibilityLabel={e} onPress={() => pick(e)} style={({ pressed }) => [styles.cell, { width: size, height: 44 }, pressed && { backgroundColor: c.surface }]}>
      <T style={styles.emoji}>{e}</T>
    </Pressable>
  );
  return (
    <View testID="emoji-panel" style={[styles.panel, { borderTopColor: c.border, paddingBottom: bottom }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <ScrollView style={{ maxHeight: 236 }} keyboardShouldPersistTaps="always">
        {recent.length ? (
          <>
            <T style={[styles.head, { color: c.muted }]}>{t('Recently used')}</T>
            <View style={styles.grid}>{recent.map((e, i) => cell(e, `r${i}`))}</View>
            <T style={[styles.head, { color: c.muted }]}>{t('All emoji')}</T>
          </>
        ) : null}
        <View style={styles.grid}>{EMOJI.map((e, i) => cell(e, `e${i}`))}</View>
      </ScrollView>
      <Pressable testID="emoji-backspace" accessibilityRole="button" accessibilityLabel={t('Delete')} onPress={onBackspace} style={[styles.del, { backgroundColor: c.card, borderColor: c.border }]}>
        <Icon name="backspace" size={22} color={c.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderTopWidth: 1, paddingTop: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  emoji: { fontSize: 26, lineHeight: 34 },
  head: { fontSize: 12, marginTop: 4, marginBottom: 2, marginLeft: 4 },
  del: { position: 'absolute', right: 6, bottom: 8, width: 52, height: 40, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 6px rgba(0,0,0,0.15)' },
});
