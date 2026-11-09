// A player or post from another site, on the web: an iframe (as public/app.js).
import { createElement } from 'react';
import { View, type ViewStyle } from 'react-native';

export function Frame({ src, style }: { src: string; style?: ViewStyle }) {
  return (
    <View style={[{ overflow: 'hidden', borderRadius: 12, backgroundColor: '#000' }, style]}>
      {createElement('iframe', {
        src,
        title: 'Video',
        loading: 'lazy',
        allowFullScreen: true,
        referrerPolicy: 'strict-origin-when-cross-origin',
        allow: 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
        style: { width: '100%', height: '100%', border: 0, display: 'block' },
      })}
    </View>
  );
}
