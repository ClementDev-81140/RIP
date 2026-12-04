import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GameApp } from './GameApp.tsx';
import './index.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Élément #root introuvable.');
}

createRoot(root).render(
  <StrictMode>
    <GameApp />
  </StrictMode>,
);
