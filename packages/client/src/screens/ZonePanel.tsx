import {
  BATTALION_TYPES,
  decodeRuns,
  dominantType,
  pathTurns,
  totalMen,
  type BattalionType,
  type GameView,
  type SimZoneMap,
  type ZoneType,
} from '@rip/shared';
import { moveOrder, type RoomClient } from '../net/useRoomClient.ts';
import { BattlePanel } from './BattlePanel.tsx';

const TERRAIN: Record<ZoneType, string> = {
  bridge: 'Pont',
  river: 'Rivière',
  place: 'Lieu',
  builtUp: 'Bâti dense',
  steep: 'Terrain escarpé',
  forest: 'Forêt',
  hill: 'Colline',
  road: 'Route',
  plain: 'Plaine',
};
const UNITS: Record<BattalionType, string> = {
  infantry: 'Infanterie',
  cavalry: 'Cavalerie',
  scouts: 'Éclaireurs',
  engineers: 'Génie',
  artillery: 'Artillerie',
};

export function ZonePanel({
  map,
  view,
  client,
  zone,
  selectedId,
  onSelectBattalion,
}: {
  map: SimZoneMap;
  view: GameView;
  client: RoomClient;
  zone: number | null;
  selectedId: number | null;
  onSelectBattalion: (id: number | null) => void;
}) {
  const selected = view.battalions.find((b) => b.id === selectedId);
  const owner = zone === null ? 0 : (decodeRuns(view.ownerRuns, map.zoneType.length)?.[zone] ?? 0);
  const ownHere = view.battalions.filter((b) => b.zone === zone);
  const places = map.places.filter((p) => p.zone === zone);
  const buildings = view.buildings.filter((b) => b.zone === zone);
  const pending = client.game?.pending.find((p) => p.type === 'move' && p.battalion === selectedId);
  const path = pending?.type === 'move' ? pending.path : selected?.path;

  return (
    <aside
      aria-label="Zones et bataillons"
      className="absolute right-2 top-2 bottom-2 w-72 max-w-[45vw] overflow-y-auto rounded-lg bg-neutral-950/95 p-3 text-sm shadow-lg"
    >
      <h2 className="font-bold">Mes bataillons</h2>
      {view.battalions.length === 0 && <p>Aucun bataillon disponible.</p>}
      <ul className="my-2 space-y-1">
        {view.battalions.map((b) => (
          <li key={b.id}>
            <button
              type="button"
              aria-pressed={b.id === selectedId}
              className={`w-full rounded p-2 text-left ${b.id === selectedId ? 'bg-emerald-800' : 'bg-neutral-800 hover:bg-neutral-700'}`}
              onClick={() => {
                onSelectBattalion(b.id);
              }}
            >
              Bataillon {b.id} · {totalMen(b.men)} hommes · zone {b.zone}
            </button>
          </li>
        ))}
      </ul>
      {selected && (
        <section aria-label="Fiche du bataillon" className="border-t border-neutral-700 py-2">
          <h3 className="font-semibold">Bataillon {selected.id}</h3>
          <p>
            Zone {selected.zone} · {totalMen(selected.men)} hommes
          </p>
          <ul>
            {BATTALION_TYPES.filter((type) => selected.men[type] > 0).map((type) => (
              <li key={type}>
                {UNITS[type]} : {selected.men[type]}
              </li>
            ))}
          </ul>
          <p>
            {selected.routed
              ? 'En déroute'
              : selected.disorganized
                ? 'Désorganisé'
                : 'Opérationnel'}
          </p>
          <p>Expérience : {selected.experience}</p>
          {path !== undefined && path.length > 0 && (
            <>
              <p>Itinéraire : {path.join(' → ')}</p>
              <p>Durée estimée : {pathTurns(map, path, dominantType(selected.men))} tours</p>
            </>
          )}
          <button
            type="button"
            className="mt-2 rounded bg-neutral-700 px-2 py-1"
            onClick={() => {
              onSelectBattalion(null);
            }}
          >
            Désélectionner
          </button>
        </section>
      )}
      {selected && (
        <BattlePanel
          view={view}
          battalion={selected}
          pending={client.game?.pending ?? []}
          client={client}
        />
      )}
      <section className="border-t border-neutral-700 py-2" aria-label="Fiche de zone">
        {zone === null ? (
          <p>Cliquez sur une case pour consulter sa fiche.</p>
        ) : (
          <>
            <h3 className="font-semibold">Zone {zone}</h3>
            <p>Terrain : {TERRAIN[map.zoneType[zone] ?? 'plain']}</p>
            <p>
              Propriétaire : {owner === 0 ? 'Neutre' : (view.players[owner - 1]?.id ?? 'Inconnu')}
            </p>
            <p>{map.passable[zone] === 1 ? 'Franchissable' : 'Infranchissable sans aménagement'}</p>
            {places.map((p) => (
              <p key={`${p.name}-${String(p.cell)}`}>Lieu : {p.name}</p>
            ))}
            <p>Bâtiments connus : {buildings.length}</p>
            <p>Vos bataillons dans cette zone : {ownHere.length}</p>
            {selected && selected.zone !== zone && !view.over && (
              <button
                type="button"
                disabled={client.status !== 'online'}
                className="mt-2 rounded bg-emerald-700 px-3 py-2 font-semibold disabled:opacity-50"
                onClick={() => {
                  client.send(moveOrder(selected.id, zone, selected.fleeThreshold));
                }}
              >
                Déplacer ici
              </button>
            )}
          </>
        )}
      </section>
    </aside>
  );
}
