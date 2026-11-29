import { Text, View } from 'react-native';

export function StorageNotice({ message }: { message: string }) {
  return (
    <View
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}
      accessibilityLiveRegion="polite"
    >
      <Text style={{ maxWidth: 420, textAlign: 'center' }}>{message}</Text>
    </View>
  );
}
