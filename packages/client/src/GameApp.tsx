/**
 * Application cliente V2 (GDD v2 « Rendu ») : route entre l'accueil, le salon et la partie.
 * Chaque écran reçoit le client de connexion ; seul le serveur fait autorité.
 */
import { useRoomClient } from './net/useRoomClient.ts';
import { Home } from './screens/Home.tsx';
import { Lobby } from './screens/Lobby.tsx';
import { Partie } from './screens/Partie.tsx';

type Screen = 'accueil' | 'salon' | 'partie';

export function GameApp() {
  const client = useRoomClient();
  const screen: Screen =
    client.game !== null ? 'partie' : client.room !== null ? 'salon' : 'accueil';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-anthracite text-neutral-100">
      {screen === 'accueil' && <Home client={client} />}
      {screen === 'salon' && client.room !== null && <Lobby client={client} room={client.room} />}
      {screen === 'partie' && client.game !== null && <Partie client={client} />}
    </div>
  );
}
