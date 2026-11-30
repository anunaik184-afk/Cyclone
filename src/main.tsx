import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nextProvider} from 'react-i18next';
import App from './App.tsx';
import i18n from './i18n';
import './index.css';

(
  window as Window & {
    gm_authFailure?: () => void;
  }
).gm_authFailure = () => {
  window.dispatchEvent(new Event('gmp-auth-failure'));
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <App />
    </I18nextProvider>
  </StrictMode>,
);
