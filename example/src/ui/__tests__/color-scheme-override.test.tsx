import { act, create } from 'react-test-renderer';
import { Appearance } from 'react-native';

import { useColorScheme } from '../color-scheme';
import { useColorScheme as useWebColorScheme } from '../color-scheme.web';
import {
  ColorSchemeOverride,
  useNativeColorScheme,
} from '../color-scheme-override';

type Out = { value: string | null | undefined };

function NativeProbe({ out }: { out: Out }) {
  out.value = useColorScheme();
  return null;
}

function WebProbe({ out }: { out: Out }) {
  out.value = useWebColorScheme();
  return null;
}

beforeEach(() => {
  jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('light');
});

afterEach(() => jest.restoreAllMocks());

test.each([
  ['native', NativeProbe],
  ['web', WebProbe],
])('an override wins over the system scheme on %s', (_name, Probe) => {
  const out: Out = { value: undefined };
  act(() => {
    create(
      <ColorSchemeOverride value="dark">
        <Probe out={out} />
      </ColorSchemeOverride>
    );
  });
  expect(out.value).toBe('dark');
});

test.each([
  ['native', NativeProbe],
  ['web', WebProbe],
])('without an override the system scheme shows on %s', (_name, Probe) => {
  const out: Out = { value: undefined };
  act(() => {
    create(<Probe out={out} />);
  });
  expect(out.value).toBe('light');
});

function NativeSchemeProbe() {
  useNativeColorScheme('dark');
  return null;
}

test('a forced native scheme applies while mounted and goes back to the system after', () => {
  const set = jest
    .spyOn(Appearance, 'setColorScheme')
    .mockImplementation(() => {});
  let tree: ReturnType<typeof create> | undefined;
  act(() => {
    tree = create(<NativeSchemeProbe />);
  });
  expect(set).toHaveBeenLastCalledWith('dark');
  act(() => tree?.unmount());
  expect(set).toHaveBeenLastCalledWith('auto');
});
