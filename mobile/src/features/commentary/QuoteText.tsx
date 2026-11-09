// Commentary quotes in notes (“quote” — Matthew Henry on John 1:1–5, as a highlight or note made on commentary text
// writes them): shown as links that open the commentary at the quoted words (web app: noteBodyNodes, quoteLinks).
import { router } from 'expo-router';
import { Alert, Platform, Text, View, type TextStyle } from 'react-native';

import { t, useLang } from '../../lib/i18n';
import { useColors } from '../../theme';
import { bookFromName, quoteRefs, type QuoteRef } from './text';

/** Open the commentary a quote is from, at the quoted words. */
export function openQuotedCommentary(q: QuoteRef) {
  const book = bookFromName(q.bookName);
  if (!book) {
    const msg = t("Couldn't find where this was quoted.");
    if (Platform.OS === 'web') window.alert(msg);
    else Alert.alert(msg);
    return;
  }
  router.push({
    pathname: '/commentary',
    params: { book, chapter: String(q.chapter), ...(q.from ? { verse: String(q.from) } : null), qname: q.name, qfrom: String(q.from), qtext: q.text },
  });
}

/** A note's text with each commentary quote as a link to where it was quoted. */
export function NoteBodyText({ body, style, numberOfLines }: { body: string; style?: TextStyle | TextStyle[]; numberOfLines?: number }) {
  const c = useColors();
  useLang();
  const qs = quoteRefs(body);
  if (!qs.length) return <Text style={style} numberOfLines={numberOfLines}>{body}</Text>;
  const out: (string | React.ReactElement)[] = [];
  let last = 0;
  qs.forEach((q, i) => {
    out.push(body.slice(last, q.index));
    out.push(
      <Text key={i} accessibilityRole="link" accessibilityHint={t(`Open in ${q.name}`)} onPress={() => openQuotedCommentary(q)} style={{ color: c.primary, textDecorationLine: 'underline' }}>
        “{q.text}”
      </Text>,
    );
    out.push(body.slice(q.index + q.quoteLength, q.index + q.length));
    last = q.index + q.length;
  });
  out.push(body.slice(last));
  return <Text style={style} numberOfLines={numberOfLines}>{out.filter((x) => x !== '')}</Text>;
}

/** In the note editor (a plain text box): the quotes in it listed as links below it. */
export function QuoteLinks({ body }: { body: string }) {
  const c = useColors();
  useLang();
  const qs = quoteRefs(body);
  if (!qs.length) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.muted, fontSize: 13, fontWeight: '700' }}>{t('Quoted from commentary')}</Text>
      {qs.map((q, i) => (
        <Text key={i} style={{ color: c.text, fontSize: 15 }}>
          <Text accessibilityRole="link" onPress={() => openQuotedCommentary(q)} style={{ color: c.primary, textDecorationLine: 'underline' }}>
            “{q.text.length > 120 ? `${q.text.slice(0, 120)}…` : q.text}”
          </Text>
          {` — ${q.name}`}
        </Text>
      ))}
    </View>
  );
}
