import { Text, View } from 'react-native';

import { t } from '../../lib/i18n';
import { useColors } from '../../theme';

// Placeholder: being ported from the web app.
export default function ShelfTab() {
  const c = useColors();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background }}>
      <Text style={{ color: c.muted }}>{t('Shelf')}</Text>
    </View>
  );
}
