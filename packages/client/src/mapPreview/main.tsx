import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { GameMap } from '@rip/shared';
import vaourMap from '../../../mapgen/maps/vaour.json';
import { MapPreview } from './MapPreview.tsx';
import '../index.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Élément #root introuvable.');
}

createRoot(root).render(
  <StrictMode>
    <MapPreview map={vaourMap as GameMap} />
  </StrictMode>,
);
