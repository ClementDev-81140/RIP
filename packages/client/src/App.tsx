/**
 * Application client V2 (GDD v2 « Rendu ») : connexion au serveur V2 et rendu du damier de zones.
 * Le composant monte la scène de damier et la met à jour à chaque vue de partie reçue.
 */
import { useEffect, useRef } from 'react';
import { ZoneScene } from './scene/ZoneScene.ts';
import { loadMap } from './maps.ts';
import { useRoomClient } from './net/useRoomClient.ts';

/** Identifiant de la carte de départ (Vaour). */
const HOME_MAP = 'vaour' as const;

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ZoneScene | null>(null);
  const client = useRoomClient({ name: 'Joueur' });

  // Monte la scène de damier une fois.
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const scene = new ZoneScene({ map: loadMap(HOME_MAP) });
    sceneRef.current = scene;
    void scene.mount(element);
    return () => {
      scene.destroy();
      sceneRef.current = null;
    };
  }, []);

  // Met à jour la scène à chaque vue de partie reçue.
  useEffect(() => {
    if (client.game === null) return;
    sceneRef.current?.setGameView(client.game.view);
  }, [client.game]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-anthracite">
      <div ref={host} className="absolute inset-0" data-testid="map" />
    </main>
  );
}
