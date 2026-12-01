import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { isMapId } from '@rip/shared';
import { HOME_MAP, MAP_BUNDLES } from '../maps.ts';
import { MapPreview } from './MapPreview.tsx';
import '../index.css';

/** `map.html?carte=gresigne` : une autre carte que Vaour (jalon M10-bis). */
const asked = new URLSearchParams(window.location.search).get('carte');
const id = isMapId(asked) ? asked : HOME_MAP;

const root = document.getElementById('root');
if (!root) {
  throw new Error('Élément #root introuvable.');
}

createRoot(root).render(
  <StrictMode>
    <MapPreview map={MAP_BUNDLES[id].map} />
  </StrictMode>,
);
