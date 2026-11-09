import { useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';

import { Body, Screen } from '../../components/ui';
import { useColors } from '../../theme';

export default function GesturesSample() {
  const c = useColors();
  const position = useRef(new Animated.ValueXY()).current;
  const [state, setState] = useState('Idle');

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => setState('Dragging'),
      onPanResponderMove: Animated.event([null, { dx: position.x, dy: position.y }], { useNativeDriver: false }),
      onPanResponderRelease: (_, g) => {
        setState(`Released at ${Math.round(g.dx)}, ${Math.round(g.dy)} — snapping back`);
        Animated.spring(position, { toValue: { x: 0, y: 0 }, friction: 5, useNativeDriver: false }).start(() =>
          setState('Idle'),
        );
      },
    }),
  ).current;

  return (
    <Screen scroll={false}>
      <Body muted>Drag the card anywhere. Let go and it springs back.</Body>
      <View style={styles.area}>
        <Animated.View
          {...responder.panHandlers}
          style={[
            styles.card,
            { backgroundColor: c.primary, transform: position.getTranslateTransform() },
          ]}>
          <Text style={[styles.label, { color: c.onPrimary }]}>Drag me</Text>
        </Animated.View>
      </View>
      <Body>{state}</Body>
    </Screen>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { width: 140, height: 140, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 17, fontWeight: '700' },
});
