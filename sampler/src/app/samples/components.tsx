import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Body, Button, Card, Row, Screen } from '../../components/ui';
import { useColors } from '../../theme';

export default function ComponentsSample() {
  const c = useColors();
  const [name, setName] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [count, setCount] = useState(0);

  return (
    <Screen>
      <Card title="Text input">
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Your name"
          placeholderTextColor={c.muted}
          style={[styles.input, { color: c.text, borderColor: c.border }]}
        />
        <Body muted>{name ? `Hello, ${name}!` : 'Type something above.'}</Body>
      </Card>

      <Card title="Buttons and state">
        <Text style={[styles.count, { color: c.text }]}>{count}</Text>
        <Row>
          <Button label="− 1" variant="outline" onPress={() => setCount((n) => n - 1)} />
          <Button label="+ 1" onPress={() => setCount((n) => n + 1)} />
          <Button label="Reset" variant="outline" onPress={() => setCount(0)} disabled={count === 0} />
        </Row>
      </Card>

      <Card title="Switch">
        <View style={styles.between}>
          <Body>Notifications {enabled ? 'on' : 'off'}</Body>
          <Switch value={enabled} onValueChange={setEnabled} trackColor={{ true: c.primary }} />
        </View>
      </Card>

      <Card title="Activity indicator">
        <Row>
          <Button
            label={loading ? 'Loading…' : 'Load for 2 seconds'}
            disabled={loading}
            onPress={() => {
              setLoading(true);
              setTimeout(() => setLoading(false), 2000);
            }}
          />
          {loading ? <ActivityIndicator color={c.primary} /> : null}
        </Row>
      </Card>

      <Card title="Alert and modal">
        <Row>
          <Button
            label="Show alert"
            onPress={() =>
              Alert.alert('Hello', 'This is a native alert.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'OK' },
              ])
            }
          />
          <Button label="Open modal" variant="outline" onPress={() => setModalOpen(true)} />
        </Row>
      </Card>

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.sheet, { backgroundColor: c.card }]}>
            <Text style={[styles.sheetTitle, { color: c.text }]}>A modal sheet</Text>
            <Body muted>Modals slide over the current screen. Close it with the button or the back gesture.</Body>
            <Button label="Close" onPress={() => setModalOpen(false)} />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  count: { fontSize: 40, fontWeight: '700', textAlign: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { padding: 24, paddingBottom: 40, gap: 14, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetTitle: { fontSize: 20, fontWeight: '700' },
});
