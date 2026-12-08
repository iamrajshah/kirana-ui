import { KeyboardNavigation } from '@components/keyboardNavigation';
import React, { Suspense, lazy, useEffect } from 'react';
import { Route, Switch } from 'react-router';
import { IonApp, IonContent, IonPage, setupIonicReact } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Provider } from 'react-redux';
import { store } from '@core/store';
import { useAuthBootstrap } from '@core/auth/useAuthBootstrap';
import { isNativeAndroid } from '@core/auth/deviceIdentity';
import { ROUTES } from '@core/constants';
import { mainLayoutPaths } from '@core/navigation/protectedRoutes';
import { RootRouteRedirect } from '@core/navigation/RootRouteRedirect';
import { PrivateRoute } from '@layouts/PrivateRoute';
import ToastContainer from '@components/ToastContainer';
import { ThemeProvider } from './contexts/ThemeContext';
import i18n from './core/i18n';

/* Core CSS required for Ionic components to work properly */
import '@ionic/react/css/core.css';

/* Basic CSS for apps built with Ionic */
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';

/* Optional CSS utils that can be commented out */
import '@ionic/react/css/padding.css';
import '@ionic/react/css/float-elements.css';
import '@ionic/react/css/text-alignment.css';
import '@ionic/react/css/text-transformation.css';
import '@ionic/react/css/flex-utils.css';
import '@ionic/react/css/display.css';

/* Theme variables */
import './theme/variables.css';

/* Tailwind CSS */
import './index.css';

/* i18n */
import './core/i18n';

const CounterPage = lazy(() => import('./features/offline/CounterPage'));

setupIonicReact({
  mode: 'md', // Material Design mode for consistency
});

const MainLayout = lazy(() =>
  import('@layouts/MainLayout').then((module) => ({ default: module.MainLayout }))
);
const LoginPage = lazy(() =>
  import('@features/login/LoginPage').then((module) => ({ default: module.LoginPage }))
);
const PlatformLoginPage = lazy(() =>
  import('@features/platform/PlatformLoginPage').then((module) => ({
    default: module.PlatformLoginPage,
  }))
);
const PlatformTenantsPage = lazy(() =>
  import('@features/platform/PlatformTenantsPage').then((module) => ({
    default: module.PlatformTenantsPage,
  }))
);
const LegalPage = lazy(() =>
  import('@features/legal/LegalPage').then((module) => ({ default: module.LegalPage }))
);
const PublicHelpPage = lazy(() =>
  import('@features/legal/PublicHelpPage').then((module) => ({ default: module.PublicHelpPage }))
);

const CounterStatus = React.lazy(() =>
  import('./features/offline/CounterStatus').then((m) => ({ default: m.CounterStatus }))
);

const App: React.FC = () => {
  const { ready: authReady, failed: authFailed, retry: retryAuth } = useAuthBootstrap();
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const followVisibleBackButton = (event: Event) => {
      const button = Array.from(document.querySelectorAll<HTMLElement>('ion-back-button')).find(
        (element) =>
          element.getClientRects().length &&
          !element.closest('.ion-page-hidden, [aria-hidden="true"]') &&
          !element.hasAttribute('disabled')
      );
      if (!button) return;
      // Overlays and menus keep their Ionic priorities. Use the visible route's
      // in-app Back control ahead of Ionic's raw browser-history fallback.
      (
        event as CustomEvent<{ register: (priority: number, action: () => void) => void }>
      ).detail.register(1, () => button.click());
    };
    document.addEventListener('ionBackButton', followVisibleBackButton);
    return () => document.removeEventListener('ionBackButton', followVisibleBackButton);
  }, []);

  useEffect(() => {
    // Load saved language from localStorage
    const savedLanguage = localStorage.getItem('i18nextLng');
    if (savedLanguage && savedLanguage !== i18n.language) {
      i18n.changeLanguage(savedLanguage);
    }
  }, []);

  if (authFailed) {
    return (
      <IonApp>
        <IonPage>
          <IonContent className="session-recovery">
            <div className="session-recovery__panel" role="alert">
              <p>{i18n.t('auth.secureSessionUnavailable')}</p>
              <button type="button" className="mt-4 rounded border px-4 py-2" onClick={retryAuth}>
                {i18n.t('common.retry')}
              </button>
            </div>
          </IonContent>
        </IonPage>
      </IonApp>
    );
  }

  if (!authReady) {
    return (
      <IonApp>
        <div className="workspace-state" role="status">
          {i18n.t('common.loading')}
        </div>
      </IonApp>
    );
  }

  return (
    <Provider store={store}>
      <ThemeProvider>
        <IonApp>
          <KeyboardNavigation />
          <Suspense
            fallback={
              <div className="workspace-state" role="status">
                {i18n.t('common.loading')}
              </div>
            }
          >
            <IonReactRouter>
              <Suspense fallback={null}>
                <CounterStatus />
              </Suspense>
              <Switch>
                <Route
                  exact
                  path="/offline-counter"
                  render={() => (
                    <PrivateRoute commercialFeature="BILLING">
                      <CounterPage />
                    </PrivateRoute>
                  )}
                />
                <Route exact path={ROUTES.LOGIN} component={LoginPage} />
                <Route exact path={ROUTES.PLATFORM_LOGIN} component={PlatformLoginPage} />
                <Route exact path={ROUTES.PLATFORM_TENANTS} component={PlatformTenantsPage} />
                <Route
                  exact
                  path={ROUTES.PRIVACY}
                  render={() => <LegalPage document="privacy" />}
                />
                <Route exact path={ROUTES.TERMS} render={() => <LegalPage document="terms" />} />
                <Route
                  exact
                  path={ROUTES.SUPPORT}
                  render={() => <PublicHelpPage page="support" />}
                />
                <Route
                  exact
                  path={ROUTES.ACCOUNT_DELETION}
                  render={() => <PublicHelpPage page="deletion" />}
                />
                <Route exact path="/" component={RootRouteRedirect} />
                <Route
                  exact
                  path={mainLayoutPaths}
                  render={() => (
                    <PrivateRoute>
                      <MainLayout />
                    </PrivateRoute>
                  )}
                />
              </Switch>
            </IonReactRouter>
          </Suspense>
          <ToastContainer />
        </IonApp>
      </ThemeProvider>
    </Provider>
  );
};

export default App;
