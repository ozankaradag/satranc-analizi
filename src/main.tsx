import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import './styles/app.css';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Uygulama kök öğesi (#root) bulunamadı.');
}

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
