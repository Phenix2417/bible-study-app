# Sampler

A small Expo (SDK 58) app that shows common mobile features, one screen each. It uses Expo Router: routes live in
`src/app/`, and the list of samples is in `src/samples.ts`.

| Sample | What it shows |
| --- | --- |
| Core components | `TextInput`, buttons with state, `Switch`, `ActivityIndicator`, `Alert`, `Modal` |
| Animations | `Animated` spring, timing with easing, and a loop, all on the native driver |
| Gestures | Drag a card with `PanResponder`; it springs back when released |
| Gradients | `expo-linear-gradient` |
| Haptics | `expo-haptics` impact, notification and selection feedback |
| Clipboard | `expo-clipboard` copy and paste |
| Image picker | `expo-image-picker` library and camera, with the camera permission request |
| Accelerometer | `expo-sensors`; tilt the phone to roll a ball |
| Long list | `FlatList` with 1,000 rows, search and pull to refresh |

The **About** tab shows the app version and device details (`expo-constants`, `expo-device`).

## Run it

```bash
cd sampler
npm install
npx expo start
```

Scan the QR code with **Expo Go** on your phone, or press `a` (Android emulator), `i` (iOS simulator) or `w` (web).
Haptics, the accelerometer and the camera only work on a real phone.

## Add a sample

1. Create `src/app/samples/<name>.tsx` with a default-exported screen.
2. Add `{ route: '<name>', title, icon, description }` to `src/samples.ts`. It then appears in the list and gets
   its header title.

## Checks

```bash
npx tsc --noEmit
```
