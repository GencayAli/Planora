import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { PaperPattern } from '../src/prototype/PaperPattern';

const colors = ['#E5EEE7', '#E9DFCE', '#DCE8F5'];

describe.each(colors)('PaperPattern with color %s', (color) => {
  it('covers measured canvas sizes without stretching line spacing', async () => {
    const view = await render(<PaperPattern style="blank" color={color} />);
    expect(view.toJSON()).toBeNull();

    await view.rerender(<PaperPattern style="lined" color={color} />);
    await fireEvent(view.getByTestId('paper-pattern'), 'layout', {
      nativeEvent: { layout: { width: 980, height: 530 } },
    });
    expect(view.getAllByTestId('paper-horizontal-line')).toHaveLength(16);
    expect(() => view.getByTestId('paper-vertical-line')).toThrow();

    await view.rerender(<PaperPattern style="grid" color={color} />);
    const verticals = view.getAllByTestId('paper-vertical-line');
    expect(verticals).toHaveLength(32);
    expect(verticals.map((line) => StyleSheet.flatten(line.props.style).left)).toEqual(
      Array.from({ length: 32 }, (_, index) => 26 + index * 30),
    );
    expect(StyleSheet.flatten(verticals[0]?.props.style)?.backgroundColor).toBe(color);
    expect(view.getByTestId('paper-pattern').props.pointerEvents).toBe('none');

    await fireEvent(view.getByTestId('paper-pattern'), 'layout', {
      nativeEvent: { layout: { width: 360, height: 700 } },
    });
    expect(view.getAllByTestId('paper-vertical-line')).toHaveLength(12);
    expect(view.getAllByTestId('paper-horizontal-line')).toHaveLength(22);
    expect(
      view
        .getAllByTestId('paper-horizontal-line')
        .map((line) => StyleSheet.flatten(line.props.style).top),
    ).toEqual(Array.from({ length: 22 }, (_, index) => 52 + index * 30));

    await view.rerender(<PaperPattern style="blank" color={color} />);
    expect(view.toJSON()).toBeNull();
  });
});
