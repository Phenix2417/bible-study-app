// A player or post from another site, on phones: a WebView showing the site's embed page. X and Instagram posts take
// the height they say (or measure) they are, and a TikTok video the shape of the video (embedSize.ts).
import { useState } from 'react';
import { Linking, View, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';

import { FIT_SCRIPT, type Fit } from '../embedSize';

export function Frame({ src, style, fit }: { src: string; style?: ViewStyle; fit?: Fit }) {
  const [height, setHeight] = useState<number | null>(null);
  const width = typeof style?.width === 'number' ? style.width : 0;
  return (
    <View style={[{ overflow: 'hidden', borderRadius: 12, backgroundColor: '#000' }, style, height ? { height } : null]}>
      <WebView
        source={{ uri: src }}
        style={{ flex: 1, backgroundColor: '#000' }}
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mediaPlaybackRequiresUserAction
        injectedJavaScriptBeforeContentLoaded={fit ? FIT_SCRIPT : undefined}
        // (A post — X, Instagram, TikTok — laid out at the bubble's own width. Android otherwise lays a page without a
        // viewport tag out ~980 wide and shrinks it to fit: an X post showed tiny in a corner of a tall black box.)
        scalesPageToFit={!fit}
        onMessage={(e: { nativeEvent: { data: string } }) => {
          if (!fit) return;
          let d: any = null;
          try {
            d = JSON.parse(e.nativeEvent.data);
          } catch {
            return;
          }
          if (fit !== 'tiktok' && d?.fit > 50 && d.fit < 3000) setHeight(Math.ceil(d.fit));
          // (A TikTok video: its own shape, from wide to tall.)
          if (fit === 'tiktok' && width && d?.fitRatio > 0) setHeight(Math.round(width * Math.max(0.56, Math.min(16 / 9, d.fitRatio))));
        }}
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
