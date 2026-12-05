/** Décisions V2 à partir de la seule vue autorisée du bot (GDD v2 « Inactifs et bots »). */
import {
  decodeRuns,
  dominantType,
  findPath,
  gameConfig,
  totalMen,
  type BotProfile,
  type GameView,
  type Order,
  type SimZoneMap,
} from '@rip/shared';

export type BotRole = 'guardian' | BotProfile;

/** Propose des ordres ordinaires ; le serveur les valide avant résolution. */
export function decide(map: SimZoneMap, view: GameView, role: BotRole): Order[] {
  if (!view.own || view.over) return [];
  const index = view.own.index;
  const player = view.players[index];
  const owners = decodeRuns(view.ownerRuns, map.size);
  if (!player || !owners || player.eliminatedTurn >= 0) return [];
  const orders: Order[] = [];
  const reserved = new Set<number>();

  for (const battalion of view.battalions) {
    if (battalion.inBattle) {
      const men = totalMen(battalion.men);
      const fraction = battalion.battleStartMen > 0 ? men / battalion.battleStartMen : 1;
      const choice =
        role === 'guardian' || role.personality === 'pacifist' || role.personality === 'strategist'
          ? 'hold'
          : fraction < battalion.fleeThreshold && role.personality !== 'warmonger'
            ? 'flee'
            : 'attack';
      orders.push({ type: 'battleChoice', player: player.id, battalion: battalion.id, choice });
      continue;
    }
    // Un gardien n'attaque ni ne conquiert ; il conserve les déplacements déjà engagés.
    if (role === 'guardian' || battalion.routed || battalion.path.length > 0) continue;
    const candidates = Array.from({ length: map.size }, (_, zone) => zone)
      .filter((zone) => {
        const owner = owners[zone] ?? 0;
        const other = owner - 1;
        const pact = view.diplomacy.pacts.some(
          (p) => (p.a === index && p.b === other) || (p.b === index && p.a === other),
        );
        return map.passable[zone] === 1 && owner !== index + 1 && !pact && !reserved.has(zone);
      })
      .sort((a, b) => distance(map, battalion.zone, a) - distance(map, battalion.zone, b) || a - b);
    for (const destination of candidates) {
      const path = findPath(map, battalion.zone, destination, dominantType(battalion.men));
      if (!path || path.length === 0) continue;
      // N'envoie pas un ordre qui traverse le territoire fermé d'un partenaire de PNA.
      if (
        path.some((zone) => {
          const owner = (owners[zone] ?? 0) - 1;
          return view.diplomacy.pacts.some(
            (p) =>
              p.kind === 'nonAggression' &&
              ((p.a === index && p.b === owner) || (p.b === index && p.a === owner)),
          );
        })
      )
        continue;
      reserved.add(destination);
      orders.push({
        type: 'move',
        player: player.id,
        battalion: battalion.id,
        destination,
        waypoints: [],
        arrivalPosture: (owners[destination] ?? 0) > 0 ? 'charge' : 'hold',
        fleeThreshold: gameConfig.v2.battle.defaultFleeLossShare,
      });
      break;
    }
  }
  return orders;
}

function distance(map: SimZoneMap, a: number, b: number): number {
  return (
    Math.abs((a % map.width) - (b % map.width)) +
    Math.abs(Math.floor(a / map.width) - Math.floor(b / map.width))
  );
}
