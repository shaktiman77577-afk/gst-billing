import { Redirect } from 'expo-router';

// Only holds the place of the "+" button in the tab bar (see _layout.tsx).
export default function CreateTab() {
  return <Redirect href="/home" />;
}
