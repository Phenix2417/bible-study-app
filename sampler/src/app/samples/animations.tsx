import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { Body, Button, Card, Row, Screen } from '../../components/ui';
import { useColors } from '../../theme';

export default function AnimationsSample() {
  const c = useColors();
  const scale = useRef(new Animated.Value(1)).current;
  const slide = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const slidOut = useRef(false);
  const [spinning, setSpinning] = useState(true);

  useEffect(() => {
    if (!spinning) return;
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 1500, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => {
      loop.stop();
      spin.setValue(0);
    };
  }, [spinning, spin]);

  const bounce = () => {
    scale.setValue(0.6);
    Animated.spring(scale, { toValue: 1, friction: 3, tension: 120, useNativeDriver: true }).start();
  };

  const toggleSlide = () => {
    slidOut.current = !slidOut.current;
    const to = slidOut.current ? 1 : 0;
    Animated.timing(slide, { toValue: to, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const translateX = slide.interpolate({ inputRange: [0, 1], outputRange: [0, 200] });

  return (
    <Screen>
      <Card title="Spring">
        <View style={styles.stage}>
          <Animated.View style={[styles.box, { backgroundColor: c.primary, transform: [{ scale }] }]} />
        </View>
        <Button label="Bounce" onPress={bounce} />
      </Card>

      <Card title="Timing with easing">
        <View style={[styles.track, { backgroundColor: c.border }]}>
          <Animated.View style={[styles.dot, { backgroundColor: c.primary, transform: [{ translateX }] }]} />
        </View>
        <Button label="Slide" onPress={toggleSlide} />
      </Card>

      <Card title="Loop">
        <View style={styles.stage}>
          <Animated.Text style={[styles.spinner, { transform: [{ rotate }] }]}>⚙️</Animated.Text>
        </View>
        <Row>
          <Button label={spinning ? 'Stop' : 'Start'} variant="outline" onPress={() => setSpinning((s) => !s)} />
        </Row>
        <Body muted>All three run on the native thread (useNativeDriver), so they stay smooth while JS is busy.</Body>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stage: { height: 120, alignItems: 'center', justifyContent: 'center' },
  box: { width: 80, height: 80, borderRadius: 18 },
  track: { height: 44, borderRadius: 22, width: 244, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  dot: { width: 40, height: 40, borderRadius: 20 },
  spinner: { fontSize: 64 },
});
