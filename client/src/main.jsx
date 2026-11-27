import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { installApiErrorMessages } from './utils/apiErrors.js';
import './style.css';
import './theme.css';
import './components/controls.css';
import './components/badges.css';
import './workspace.css';
import './records.css';
import './motion.css';

// Readable messages for unreachable servers and unreadable responses, everywhere in the app.
installApiErrorMessages();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

