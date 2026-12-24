import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './styles/fonts.css';
import './theme/garageflow.css';
import './styles/app.css';
import './styles/motion.css';
import './styles/public.css';
import { Theme } from '@astryxdesign/core/theme';
import { garageflowTheme } from './theme/garageflow.js';
import { App } from './App.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={garageflowTheme} mode="light">
      <App />
    </Theme>
  </StrictMode>
);
