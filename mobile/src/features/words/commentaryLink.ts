// Connects the commentary page to the word tools: a word selected in commentary text opens the dictionary panel,
// and a Strong's number tapped there opens its entry. Imported once at start-up (src/app/_layout.tsx).
import { router } from 'expo-router';

import { setCommentaryDictionary } from '../commentary/dictionaryHook';
import { openDictionary } from './open';

setCommentaryDictionary((req) => {
  if (req.strongs) {
    router.push({ pathname: '/strongs', params: { id: req.strongs } });
    return;
  }
  const { book, chapter, verse } = req.context;
  openDictionary({ words: [req.word], book, chapter, verse, lang: req.lang });
});
