import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import BookReader, { type OpenAt } from '../../features/shelf/BookReader';
import PdfReader from '../../features/shelf/PdfReader';
import { bookById, loadLibrary, startShelf } from '../../features/shelf/store';
import { t } from '../../lib/i18n';
import { useApp } from '../../state/AppState';
import { useColors } from '../../theme';

// A shelf book in its reader: an EPUB, MOBI or text in the book reader, a PDF in the PDF reader. ?at= a place to open
// at (from the shelf's notes or bookmarks) instead of where you left off.
export default function BookScreen() {
  const { id, at } = useLocalSearchParams<{ id: string; at?: string }>();
  const app = useApp();
  const c = useColors();
  const [b, setB] = useState(() => bookById(id));
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (b || !app.user?.id) return;
    startShelf(app.user.id)
      .then(() => bookById(id) || loadLibrary({ api: app.api, server: app.server }).then(() => bookById(id)))
      .catch(() => bookById(id))
      .then((x) => (x ? setB(x) : setMissing(true)));
  }, [id, app.user?.id]);
  let place: OpenAt | null = null;
  try { place = at ? JSON.parse(at) : null; } catch { /* none */ }
  return (
    <>
      <Stack.Screen options={{ headerShown: false, title: b?.title || t('Book') }} />
      {b ? (b.format === 'pdf' ? <PdfReader b={b} at={place} /> : <BookReader b={b} at={place} />) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background }}>
          {missing ? <Text style={{ color: c.muted }}>{t('That book is no longer on your shelf.')}</Text> : <ActivityIndicator color={c.primary} />}
        </View>
      )}
    </>
  );
}
