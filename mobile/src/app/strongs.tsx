// One Strong's number: /strongs?id=G5485 (for Strong's numbers in commentary text).
import { Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { StrongsView, cleanStrongsId } from '../features/words/Strongs';

export default function StrongsScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const clean = cleanStrongsId(String(id || ''));
  return (
    <>
      <Stack.Screen options={{ title: `Strong's ${clean}` }} />
      <View style={{ paddingHorizontal: 20, paddingTop: 10 }}>
        <StrongsView id={clean} />
      </View>
    </>
  );
}
