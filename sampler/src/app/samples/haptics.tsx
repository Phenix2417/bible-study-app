import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { Body, Button, Card, Row, Screen } from '../../components/ui';

export default function HapticsSample() {
  return (
    <Screen>
      {Platform.OS === 'web' ? <Body muted>Haptics only work on a phone.</Body> : null}
      <Card title="Impact">
        <Row>
          {(['Light', 'Medium', 'Heavy', 'Soft', 'Rigid'] as const).map((style) => (
            <Button
              key={style}
              label={style}
              variant="outline"
              onPress={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle[style])}
            />
          ))}
        </Row>
      </Card>
      <Card title="Notification">
        <Row>
          {(['Success', 'Warning', 'Error'] as const).map((type) => (
            <Button
              key={type}
              label={type}
              variant="outline"
              onPress={() => Haptics.notificationAsync(Haptics.NotificationFeedbackType[type])}
            />
          ))}
        </Row>
      </Card>
      <Card title="Selection">
        <Body muted>The light tick used when scrolling through a picker.</Body>
        <Button label="Tick" onPress={() => Haptics.selectionAsync()} />
      </Card>
    </Screen>
  );
}
