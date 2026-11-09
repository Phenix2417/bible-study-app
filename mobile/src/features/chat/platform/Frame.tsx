// A player or post from another site, on phones: a WebView showing the site's embed page.
import { Linking, View, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';

export function Frame({ src, style }: { src: string; style?: ViewStyle }) {
  return (
    <View style={[{ overflow: 'hidden', borderRadius: 12, backgroundColor: '#000' }, style]}>
      <WebView
        source={{ uri: src }}
        style={{ flex: 1, backgroundColor: '#000' }}
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mediaPlaybackRequiresUserAction
        // A link tapped inside the player (the video's title, "Watch on YouTube") opens in the browser, not in the bubble.
        onShouldStartLoadWithRequest={(r) => {
          if (!r.isTopFrame || r.url === src || r.url === 'about:blank' || r.navigationType !== 'click') return true;
          Linking.openURL(r.url).catch(() => {});
          return false;
        }}
      />
    </View>
  );
}
