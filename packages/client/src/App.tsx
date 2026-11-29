import { useEffect, useRef } from 'react';
import type { BuildingLayer, GameMap } from '@rip/shared';
import vaourBuildings from '../../mapgen/maps/vaour-buildings.json';
import vaourMap from '../../mapgen/maps/vaour.json';
import { Hud } from './hud/Hud.tsx';
import { MapScene } from './scene/MapScene.ts';
import { hudCssVariables } from './theme.ts';

import { GameApp } from './GameApp.tsx';

const params = new URLSearchParams(window.location.search);
/** `?demo` : démonstration du rendu (jalon M3), utilisée par les captures. */
const demo = params.has('demo');
/** `?vue=complete` ouvre la carte entière (vue stratégique), sinon la vue de jeu sur Vaour. */
const initialView = params.get('vue') === 'complete' ? 'strategic' : 'game';

export function App() {
  return demo ? <DemoApp /> : <GameApp />;
}

/** Rendu de démonstration : territoires, bataillons et HUD fictifs (fixtures M3). */
function DemoApp() {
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
        demo: true,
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
