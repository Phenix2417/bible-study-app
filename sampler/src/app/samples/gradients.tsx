import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text } from 'react-native';

import { Screen } from '../../components/ui';

const gradients = [
  { name: 'Sunset', colors: ['#FF7E5F', '#FEB47B'], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
  { name: 'Ocean', colors: ['#2E3192', '#1BFFFF'], start: { x: 0, y: 0 }, end: { x: 1, y: 0 } },
  { name: 'Forest', colors: ['#134E5E', '#71B280'], start: { x: 0, y: 1 }, end: { x: 0, y: 0 } },
  { name: 'Aurora', colors: ['#00C9FF', '#92FE9D', '#F9F871'], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
  { name: 'Night', colors: ['#0F2027', '#203A43', '#2C5364'], start: { x: 0.5, y: 0 }, end: { x: 0.5, y: 1 } },
] as const;

export default function GradientsSample() {
  return (
    <Screen>
      {gradients.map((g) => (
        <LinearGradient key={g.name} colors={g.colors} start={g.start} end={g.end} style={styles.swatch}>
          <Text style={styles.name}>{g.name}</Text>
          <Text style={styles.stops}>{g.colors.join('  →  ')}</Text>
        </LinearGradient>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  swatch: { height: 120, borderRadius: 16, padding: 16, justifyContent: 'flex-end' },
  name: { color: '#fff', fontSize: 20, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.3)', textShadowRadius: 4 },
  stops: { color: '#fff', fontSize: 12, opacity: 0.9 },
});
