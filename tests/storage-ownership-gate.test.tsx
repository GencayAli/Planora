import { render } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';

import { StorageOwnershipGate } from '../src/storage/StorageOwnershipGate';

it('leaves the native composition available without Web Locks', async () => {
  expect(Platform.OS).not.toBe('web');
  const view = await render(
    <StorageOwnershipGate>
      <Text>Native startup child</Text>
    </StorageOwnershipGate>,
  );
  expect(view.getByText('Native startup child')).toBeTruthy();
});
