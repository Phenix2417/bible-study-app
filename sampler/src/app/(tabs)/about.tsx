import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { Body, Card, Screen } from '../../components/ui';
import { useColors } from '../../theme';

function InfoRow({ label, value }: { label: string; value: string | number | null | undefined }) {
  const c = useColors();
  return (
    <View style={[styles.row, { borderColor: c.border }]}>
      <Text style={{ color: c.muted }}>{label}</Text>
      <Text style={[styles.value, { color: c.text }]}>{value ?? '—'}</Text>
    </View>
  );
}

export default function AboutScreen() {
  const { width, height, scale } = useWindowDimensions();
  return (
    <Screen>
      <Card title="Sampler">
        <Body>A small Expo app that shows common mobile features, one screen each.</Body>
        <InfoRow label="App version" value={Constants.expoConfig?.version} />
        <InfoRow label="Expo SDK" value={Constants.expoConfig?.sdkVersion} />
      </Card>
      <Card title="This device">
        <InfoRow label="Model" value={Device.modelName} />
        <InfoRow label="Brand" value={Device.brand} />
        <InfoRow label="OS" value={`${Device.osName ?? Platform.OS} ${Device.osVersion ?? ''}`.trim()} />
        <InfoRow label="Physical device" value={Device.isDevice ? 'Yes' : 'No (simulator or web)'} />
        <InfoRow label="Screen" value={`${Math.round(width)} × ${Math.round(height)} pt @${scale}x`} />
        <InfoRow
          label="Memory"
          value={Device.totalMemory ? `${(Device.totalMemory / 1024 ** 3).toFixed(1)} GB` : null}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  value: { flexShrink: 1, textAlign: 'right', fontWeight: '500' },
});
