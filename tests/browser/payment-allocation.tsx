import React from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter } from 'react-router-dom';
import { IonApp, setupIonicReact } from '@ionic/react';
import { store } from '../../src/core/store';
import '../../src/core/i18n';
import { ThemeProvider } from '../../src/contexts/ThemeContext';
import { PaymentPage } from '../../src/features/payments/PaymentPage';
import '@ionic/react/css/core.css';
import '../../src/theme/variables.css';
import '../../src/index.css';

setupIonicReact({ mode: 'md' });
createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <ThemeProvider>
      <BrowserRouter>
        <IonApp>
          <PaymentPage />
        </IonApp>
      </BrowserRouter>
    </ThemeProvider>
  </Provider>
);
