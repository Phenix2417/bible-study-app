import { useColorScheme } from 'react-native';

const light = {
  background: '#F4F5F7',
  card: '#FFFFFF',
  text: '#15171A',
  muted: '#646A73',
  border: '#E2E4E8',
  primary: '#3B5BDB',
  onPrimary: '#FFFFFF',
};

const dark: typeof light = {
  background: '#0E0F12',
  card: '#1A1C21',
  text: '#F1F2F4',
  muted: '#9AA0AA',
  border: '#2A2D34',
  primary: '#7C95F5',
  onPrimary: '#0E0F12',
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}
