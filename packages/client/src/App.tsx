import { useEffect, useRef } from 'react';
import type { BuildingLayer, GameMap } from '@rip/shared';
import vaourBuildings from '../../mapgen/maps/vaour-buildings.json';
import vaourMap from '../../mapgen/maps/vaour.json';
import { Hud } from './hud/Hud.tsx';
import { MapScene } from './scene/MapScene.ts';
import { hudCssVariables } from './theme.ts';

/** `?vue=complete` ouvre la carte entière (vue stratégique), sinon la vue de jeu sur Vaour. */
const initialView =
  new URLSearchParams(window.location.search).get('vue') === 'complete' ? 'strategic' : 'game';

export function App() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const scene = new MapScene();
    let cancelled = false;
    void scene
      .mount(element, {
        map: vaourMap as GameMap,
        buildings: vaourBuildings as unknown as BuildingLayer,
        initialView,
      })
      .then(() => {
        // Repère pour le script de capture : la scène a rendu sa première image.
        if (!cancelled) element.dataset.ready = 'true';
      });
    return () => {
      cancelled = true;
      delete element.dataset.ready;
      scene.destroy();
    };
  }, []);
  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-anthracite"
      style={hudCssVariables()}
    >
      <div ref={host} className="absolute inset-0" data-testid="map" />
      <Hud />
    </main>
  );
}
