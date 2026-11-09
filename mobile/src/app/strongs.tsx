// One Strong's number: /strongs?id=G5485 (for Strong's numbers in commentary text).
import { Stack, useLocalSearchParams } from 'expo-router';

import { StrongsView } from '../features/words/Strongs';

export default function StrongsScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const clean = String(id || '').toUpperCase().replace(/^([GH])0*(?=\d)/, '$1');
  return (
    <>
      <Stack.Screen options={{ title: `Strong's ${clean}` }} />
      <StrongsView id={clean} />
    </>
  );
}
