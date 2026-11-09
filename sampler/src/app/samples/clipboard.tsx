import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';

import { Body, Button, Card, Row, Screen } from '../../components/ui';
import { useColors } from '../../theme';

export default function ClipboardSample() {
  const c = useColors();
  const [text, setText] = useState('Hello from Sampler 👋');
  const [pasted, setPasted] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  return (
    <Screen>
      <Card title="Copy">
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          style={[styles.input, { color: c.text, borderColor: c.border }]}
        />
        <Button
          label="Copy to clipboard"
          onPress={async () => {
            await Clipboard.setStringAsync(text);
            setStatus('Copied.');
          }}
        />
        {status ? <Body muted>{status}</Body> : null}
      </Card>
      <Card title="Paste">
        <Row>
          <Button
            label="Read clipboard"
            variant="outline"
            onPress={async () => setPasted(await Clipboard.getStringAsync())}
          />
        </Row>
        <Body muted={!pasted}>{pasted === null ? 'Nothing read yet.' : pasted || '(the clipboard is empty)'}</Body>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 16, minHeight: 70, textAlignVertical: 'top' },
});
