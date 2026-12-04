/**
 * Application cliente V2 (GDD v2 « Rendu ») : route entre l'accueil, le salon et la partie.
 * Chaque écran reçoit le client de connexion ; seul le serveur fait autorité.
 */
import { useEffect, useState } from 'react';
import { useSettings } from './settings.ts';
import { playSound } from './audio/sounds.ts';
import { SettingsPanel } from './screens/SettingsPanel.tsx';
import { useRoomClient } from './net/useRoomClient.ts';
import { Home } from './screens/Home.tsx';
import { Lobby } from './screens/Lobby.tsx';
import { Partie } from './screens/Partie.tsx';

type Screen = 'accueil' | 'salon' | 'partie';

export function GameApp() {
  const client = useRoomClient();
  const settings = useSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    document.documentElement.style.fontSize = `${String([100, 115, 130][settings.textSize] ?? 100)}%`;
    return () => {
      document.documentElement.style.fontSize = '';
    };
  }, [settings.textSize]);
  const screen: Screen =
    client.game !== null ? 'partie' : client.room !== null ? 'salon' : 'accueil';

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-anthracite text-neutral-100"
      data-reduced-motion={settings.reducedMotion ? '' : undefined}
      onClickCapture={(event) => {
        if (event.target instanceof Element && event.target.closest('button')) playSound('click');
      }}
    >
      {screen === 'accueil' && <Home client={client} />}
      {screen === 'salon' && client.room !== null && <Lobby client={client} room={client.room} />}
      {screen === 'partie' && client.game !== null && <Partie client={client} />}
      <button
        type="button"
        className="absolute bottom-2 right-2 z-40 rounded bg-neutral-800 px-3 py-2 text-sm"
        onClick={() => {
          setSettingsOpen(true);
        }}
      >
        Réglages
      </button>
      {settingsOpen && (
        <SettingsPanel
          onClose={() => {
            setSettingsOpen(false);
          }}
        />
      )}
    </div>
  );
}
