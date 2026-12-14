import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import { ROUTES } from './core/constants';

const fixture = vi.hoisted(() => ({
  path: '/',
  ready: true,
  failed: false,
  nativeAndroid: false,
  retry: vi.fn(),
  language: vi.fn(),
}));
vi.mock('@core/auth/useAuthBootstrap', () => ({
  useAuthBootstrap: () => ({ ready: fixture.ready, failed: fixture.failed, retry: fixture.retry }),
}));
vi.mock('@core/auth/deviceIdentity', () => ({ isNativeAndroid: () => fixture.nativeAndroid }));
vi.mock('./core/i18n', () => ({
  default: { t: (s: string) => s, language: 'en', changeLanguage: fixture.language },
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (s: string) => s }) }));
vi.mock('@core/store', () => ({
  store: { getState: () => ({}), subscribe: () => () => undefined, dispatch: vi.fn() },
}));
vi.mock('@ionic/react', () => {
  const Shell = ({ children }: PropsWithChildren) => <>{children}</>;
  return { IonApp: Shell, IonPage: Shell, IonContent: Shell, setupIonicReact: vi.fn() };
});
vi.mock('@ionic/react-router', async () => {
  const { MemoryRouter } = await vi.importActual<typeof import('react-router')>('react-router');
  return {
    IonReactRouter: ({ children }: PropsWithChildren) => (
      <MemoryRouter initialEntries={[fixture.path]}>{children}</MemoryRouter>
    ),
  };
});
vi.mock('./contexts/ThemeContext', () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock('@components/ToastContainer', () => ({ default: () => null }));
vi.mock('@components/keyboardNavigation', () => ({ KeyboardNavigation: () => null }));
vi.mock('@core/navigation/RootRouteRedirect', () => ({
  RootRouteRedirect: () => <p>Choose shop</p>,
}));
vi.mock('@layouts/PrivateRoute', () => ({
  PrivateRoute: ({
    children,
    commercialFeature,
  }: PropsWithChildren<{ commercialFeature?: string }>) => (
    <section aria-label={commercialFeature || 'Staff session'}>{children}</section>
  ),
}));
vi.mock('@layouts/MainLayout', () => ({ MainLayout: () => <p>Staff workspace</p> }));
vi.mock('@features/login/LoginPage', () => ({ LoginPage: () => <p>Staff login</p> }));
vi.mock('@features/platform/PlatformLoginPage', () => ({
  PlatformLoginPage: () => <p>Platform login</p>,
}));
vi.mock('@features/platform/PlatformTenantsPage', () => ({
  PlatformTenantsPage: () => <p>Platform tenants</p>,
}));
vi.mock('./features/offline/CounterStatus', () => ({ CounterStatus: () => null }));
vi.mock('./features/offline/CounterPage', () => ({ default: () => <p>Offline counter</p> }));
vi.mock('@core/api/lifecycleApi', () => ({
  useGetPublicProductQuery: () => ({ data: undefined }),
}));

beforeEach(() => {
  fixture.ready = true;
  fixture.failed = false;
  fixture.nativeAndroid = false;
  fixture.path = '/';
  localStorage.clear();
  vi.clearAllMocks();
});
afterEach(cleanup);

it('waits for secure storage and retries a failed bootstrap without showing staff content', () => {
  fixture.ready = false;
  const view = render(<App />);
  expect(screen.getByRole('status').textContent).toBe('common.loading');
  fixture.failed = true;
  view.rerender(<App />);
  expect(screen.getByRole('alert').textContent).toContain('auth.secureSessionUnavailable');
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(fixture.retry).toHaveBeenCalledOnce();
  expect(screen.queryByLabelText('Staff session')).toBeNull();
});

it.each([
  ['/', 'Choose shop'],
  [ROUTES.LOGIN, 'Staff login'],
  [ROUTES.PLATFORM_LOGIN, 'Platform login'],
  [ROUTES.PLATFORM_TENANTS, 'Platform tenants'],
  [ROUTES.DASHBOARD, 'Staff workspace'],
  [ROUTES.PRIVACY, 'legal.privacyTitle'],
  [ROUTES.TERMS, 'legal.termsTitle'],
  [ROUTES.SUPPORT, 'account.support'],
  [ROUTES.ACCOUNT_DELETION, 'legal.deletionTitle'],
])('renders the appropriate entry point for %s', async (path, content) => {
  fixture.path = path;
  render(<App />);
  expect(await screen.findByText(content)).toBeTruthy();
  if (path === ROUTES.DASHBOARD)
    expect(screen.getByRole('region', { name: 'Staff session' })).toBeTruthy();
});

it('restores the saved language and registers only the visible enabled Android back button', async () => {
  fixture.nativeAndroid = true;
  fixture.ready = false;
  localStorage.setItem('i18nextLng', 'mr');
  const hidden = document.createElement('div');
  hidden.setAttribute('aria-hidden', 'true');
  const ignored = document.createElement('ion-back-button');
  hidden.appendChild(ignored);
  const disabled = document.createElement('ion-back-button');
  disabled.setAttribute('disabled', '');
  const visible = document.createElement('ion-back-button');
  const clicked = vi.fn();
  visible.addEventListener('click', clicked);
  const buttons = [ignored, disabled, visible];
  buttons.forEach((el) => Object.defineProperty(el, 'getClientRects', { value: () => [{}] }));
  document.body.append(hidden, disabled, visible);
  try {
    const view = render(<App />);
    expect(fixture.language).toHaveBeenCalledWith('mr');
    const register = vi.fn((_priority: number, action: () => void) => action());
    const event = new CustomEvent('ionBackButton', { detail: { register } });
    document.dispatchEvent(event);
    expect(register).toHaveBeenCalledWith(1, expect.any(Function));
    expect(clicked).toHaveBeenCalledOnce();
    visible.remove();
    document.dispatchEvent(event);
    expect(register).toHaveBeenCalledTimes(1);
    document.body.append(visible);
    view.unmount();
    document.dispatchEvent(event);
    expect(register).toHaveBeenCalledTimes(1);
  } finally {
    hidden.remove();
    disabled.remove();
    visible.remove();
  }
});
