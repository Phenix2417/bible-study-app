// The dictionary for selected words: /dictionary?words=["In","the","beginning"]&book=genesis&chapter=1&verse=1
// (open it with openDictionary() from src/features/words).
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { t, useLang } from '../lib/i18n';
import { WordPanel } from '../features/words/WordPanel';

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
      <WordPanel key={words.join(' ')} words={words} book={params.book || null} />
    </>
  );
}
