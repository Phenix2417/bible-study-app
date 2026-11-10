// The dictionary for selected words: /dictionary?words=["In","the","beginning"]&book=genesis&chapter=1&verse=1
// (a link to it; the app itself opens the dictionary as a bubble over the text: openDictionary() from src/features/words).
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { t, useLang } from '../lib/i18n';
import { View } from 'react-native';

import { Bubble } from '../features/words/bubble';

export default function DictionaryScreen() {
  useLang();
  const params = useLocalSearchParams<{ words?: string; book?: string; word?: string }>();
  const words = useMemo(() => {
    try {
      const list = JSON.parse(params.words || '[]');
      if (Array.isArray(list) && list.length) return list.map(String);
    } catch {
      /* a plain word */
    }
    return String(params.words || params.word || '').split(/\s+/).filter(Boolean);
  }, [params.words, params.word]);
  return (
    <>
      <Stack.Screen options={{ title: t('Dictionary') }} />
      <View style={{ flex: 1 }}>
        <Bubble key={words.join(' ')} words={words} book={params.book || null} />
      </View>
    </>
  );
}
