import { useEffect, useRef } from 'react';
import { isMapId } from '@rip/shared';
import { HOME_MAP, MAP_BUNDLES } from './maps.ts';
import { Hud } from './hud/Hud.tsx';
import { MapScene } from './scene/MapScene.ts';
import { hudCssVariables } from './theme.ts';

import { GameApp } from './GameApp.tsx';

const params = new URLSearchParams(window.location.search);
/** `?demo` : démonstration du rendu (jalon M3), utilisée par les captures. */
const demo = params.has('demo');
/** `?vue=complete` ouvre la carte entière (vue stratégique), sinon la vue de jeu sur le lieu clé. */
const initialView = params.get('vue') === 'complete' ? 'strategic' : 'game';
/** `?demo&carte=saint-antonin` : la démonstration sur une autre carte que Vaour (jalon M10-bis). */
const demoMap = params.get('carte');
const demoBundle = MAP_BUNDLES[isMapId(demoMap) ? demoMap : HOME_MAP];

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
        map: demoBundle.map,
        buildings: demoBundle.buildings,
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
