import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, StyleSheet } from 'react-native';

import { Body, Button, Card, Row, Screen } from '../../components/ui';

export default function ImagePickerSample() {
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [message, setMessage] = useState('');

  const pick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', allowsEditing: true, quality: 0.8 });
    if (!result.canceled) setAsset(result.assets[0]);
  };

  const shoot = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setMessage('Camera permission was not granted. You can allow it in Settings.');
      return;
    }
    setMessage('');
    const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, quality: 0.8 });
    if (!result.canceled) setAsset(result.assets[0]);
  };

  return (
    <Screen>
      <Card>
        <Row>
          <Button label="Choose a photo" onPress={pick} />
          <Button label="Take a photo" variant="outline" onPress={shoot} />
        </Row>
        {message ? <Body muted>{message}</Body> : null}
      </Card>
      {asset ? (
        <Card title="Selected image">
          <Image source={{ uri: asset.uri }} style={[styles.image, { aspectRatio: asset.width / asset.height || 1 }]} />
          <Body muted>
            {asset.width} × {asset.height}
            {asset.fileName ? ` · ${asset.fileName}` : ''}
          </Body>
        </Card>
      ) : (
        <Body muted>No image yet.</Body>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  image: { width: '100%', borderRadius: 10 },
});
