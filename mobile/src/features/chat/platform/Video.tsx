// A video sent in chat, on phones: expo-video's player with its controls (full screen and picture in picture).
import { useVideoPlayer, VideoView } from 'expo-video';
import { View, type ViewStyle } from 'react-native';

export function ChatVideo({ uri, style }: { uri: string; style?: ViewStyle }) {
  const player = useVideoPlayer(uri);
  return (
    <View style={[{ overflow: 'hidden', borderRadius: 10, backgroundColor: '#000' }, style]}>
      <VideoView player={player} style={{ flex: 1 }} nativeControls contentFit="contain" allowsPictureInPicture />
    </View>
  );
}
