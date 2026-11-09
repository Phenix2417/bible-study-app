export type Sample = {
  route: string;
  title: string;
  icon: string;
  description: string;
};

/** Every demo in the app. Each `route` is a screen file in src/app/samples/. */
export const samples: Sample[] = [
  { route: 'components', title: 'Core components', icon: '🧩', description: 'Buttons, inputs, switches, alerts and modals' },
  { route: 'animations', title: 'Animations', icon: '🎞️', description: 'Spring, timing and looping with the Animated API' },
  { route: 'gestures', title: 'Gestures', icon: '👆', description: 'Drag a card around with PanResponder' },
  { route: 'gradients', title: 'Gradients', icon: '🌈', description: 'Linear gradients with expo-linear-gradient' },
  { route: 'haptics', title: 'Haptics', icon: '📳', description: 'Impact, notification and selection feedback' },
  { route: 'clipboard', title: 'Clipboard', icon: '📋', description: 'Copy and paste text' },
  { route: 'image-picker', title: 'Image picker', icon: '🖼️', description: 'Choose a photo or take one with the camera' },
  { route: 'sensors', title: 'Accelerometer', icon: '🧭', description: 'Live motion data; tilt the phone to move the ball' },
  { route: 'list', title: 'Long list', icon: '📜', description: 'FlatList with 1,000 rows, search and pull to refresh' },
];
