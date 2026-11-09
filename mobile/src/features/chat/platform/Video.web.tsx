// A video sent in chat, on the web: the browser's own player.
import { createElement } from 'react';
import { View, type ViewStyle } from 'react-native';

export function ChatVideo({ uri, style }: { uri: string; style?: ViewStyle }) {
  return (
    <View style={[{ overflow: 'hidden', borderRadius: 10, backgroundColor: '#000' }, style]}>
      {createElement('video', {
        src: `${uri}#t=0.1`,
        controls: true,
        playsInline: true,
        preload: 'metadata',
        style: { width: '100%', height: '100%', display: 'block', objectFit: 'contain' },
      })}
    </View>
  );
}
