import { Accelerometer, type AccelerometerMeasurement } from 'expo-sensors';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, Screen } from '../../components/ui';
import { useColors } from '../../theme';

const AREA = 220;
const BALL = 36;

export default function SensorsSample() {
  const c = useColors();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [running, setRunning] = useState(true);
  const [data, setData] = useState<AccelerometerMeasurement>({ x: 0, y: 0, z: 0, timestamp: 0 });

  useEffect(() => {
    Accelerometer.isAvailableAsync().then(setAvailable);
  }, []);

  useEffect(() => {
    if (!running || !available) return;
    Accelerometer.setUpdateInterval(50);
    const sub = Accelerometer.addListener(setData);
    return () => sub.remove();
  }, [running, available]);

  if (available === false) {
    return (
      <Screen>
        <Body muted>This device has no accelerometer (or you are on web or a simulator). Try it on a phone.</Body>
      </Screen>
    );
  }

  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const range = (AREA - BALL) / 2;
  const left = range + clamp(data.x) * range;
  const top = range - clamp(data.y) * range;

  return (
    <Screen>
      <Card title="Tilt to move">
        <View style={[styles.area, { borderColor: c.border }]}>
          <View style={[styles.ball, { backgroundColor: c.primary, left, top }]} />
        </View>
      </Card>
      <Card title="Readings (g)">
        {(['x', 'y', 'z'] as const).map((axis) => (
          <Text key={axis} style={[styles.reading, { color: c.text }]}>
            {axis}: {data[axis].toFixed(3)}
          </Text>
        ))}
        <Button label={running ? 'Pause' : 'Resume'} variant="outline" onPress={() => setRunning((r) => !r)} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  area: { width: AREA, height: AREA, borderRadius: 20, borderWidth: 2, alignSelf: 'center' },
  ball: { position: 'absolute', width: BALL, height: BALL, borderRadius: BALL / 2 },
  reading: { fontSize: 16, fontVariant: ['tabular-nums'] },
});
