import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { DeviceAccessNotice } from '@core/commercial/DeviceAccessNotice';
import { SessionLifecycleSync } from './SessionLifecycleSync';

const state = vi.hoisted(() => ({
  session: vi.fn(),
  commercial: vi.fn(),
  access: undefined as unknown,
}));
vi.mock('@hooks/useAppSelector', () => ({ useAppSelector: () => state.access }));
vi.mock('@core/api/lifecycleApi', () => ({
  useGetSessionContextQuery: () => ({ refetch: state.session }),
}));
vi.mock('@core/api/subscriptionApi', () => ({
  useGetCommercialAccessQuery: () => ({ refetch: state.commercial }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  state.access = undefined;
});
it('revalidates both the current staff session and subscription only when the POS returns online and is visible', () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const view = render(<SessionLifecycleSync />);
  const visibilityChanged = () => document.dispatchEvent(new Event('visibilitychange'));
  act(() => {
    visibilityChanged();
  });
  online.mockReturnValue(true);
  visible.mockReturnValue('hidden');
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  expect(state.session).not.toHaveBeenCalled();
  expect(state.commercial).not.toHaveBeenCalled();
  visible.mockReturnValue('visible');
  act(() => {
    visibilityChanged();
    window.dispatchEvent(new Event('online'));
  });
  expect(state.session).toHaveBeenCalledTimes(2);
  expect(state.commercial).toHaveBeenCalledTimes(2);
  view.unmount();
  act(() => {
    visibilityChanged();
    window.dispatchEvent(new Event('online'));
  });
  expect(state.session).toHaveBeenCalledTimes(2);
  expect(state.commercial).toHaveBeenCalledTimes(2);
});
it.each([
  ['/products/17', 'READ_ONLY', 'FULL', true],
  ['/products/17', 'FULL', 'FULL', false],
  ['/products/17', 'HIDDEN', 'FULL', false],
  ['/products/17', 'FULL', 'READ_ONLY', true],
  ['/products/17', 'READ_ONLY', 'HIDDEN', false],
  ['/unrecognised', 'READ_ONLY', 'READ_ONLY', false],
])(
  'explains device access on %s under feature %s and counter %s',
  (route, feature, core, shouldWarn) => {
    state.access = {
      deviceProfile: 'WEB',
      deviceAccess: { profiles: { WEB: { PRODUCTS: feature, CORE_POS: core } } },
    };
    const view = render(
      <MemoryRouter initialEntries={[String(route)]}>
        <DeviceAccessNotice />
      </MemoryRouter>
    );
    expect(Boolean(screen.queryByRole('status'))).toBe(shouldWarn);
    view.unmount();
  }
);
