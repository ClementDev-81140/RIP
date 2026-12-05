import {
  gameConfig,
  totalMen,
  type BattleChoice,
  type GameView,
  type OwnBattalionView,
  type PendingOrderView,
} from '@rip/shared';
import type { RoomClient } from '../net/useRoomClient.ts';

const CHOICES: readonly { choice: BattleChoice; label: string; description: string }[] = [
  { choice: 'attack', label: 'Attaquer', description: 'Frapper fort, en s’exposant.' },
  { choice: 'hold', label: 'Tenir', description: 'Défendre la zone.' },
  { choice: 'flee', label: 'Fuir', description: 'Tenter de quitter la bataille.' },
];

/** Estimation limitée aux effectifs que la vue autorise à connaître. */
export function visibleEnemyRange(
  view: GameView,
  zone: number,
): { min: number; max: number } | null {
  const own = view.own?.index;
  const enemies = view.seen.filter(
    (unit) =>
      unit.zone === zone &&
      own !== undefined &&
      !view.diplomacy.pacts.some(
        (pact) =>
          (pact.a === own && pact.b === unit.owner) || (pact.b === own && pact.a === unit.owner),
      ),
  );

  if (enemies.length === 0) return null;
  const halfStep = gameConfig.vision.enemyStrengthRounding / 2;
  return {
    min: enemies.reduce((sum, unit) => sum + Math.max(0, unit.approxStrength - halfStep), 0),
    max: enemies.reduce((sum, unit) => sum + unit.approxStrength + halfStep, 0),
  };
}

export function BattlePanel({
  view,
  battalion,
  pending,
  client,
}: {
  view: GameView;
  battalion: OwnBattalionView;
  pending: readonly PendingOrderView[];
  client: RoomClient;
}) {
  if (!battalion.inBattle || view.over) return null;
  const range = visibleEnemyRange(view, battalion.zone);
  const friendly =
    view.battalions
      .filter((b) => b.zone === battalion.zone)
      .reduce((n, b) => n + totalMen(b.men), 0) +
    view.allies.filter((b) => b.zone === battalion.zone).reduce((n, b) => n + totalMen(b.men), 0);
  const order = pending.findLast((p) => p.type === 'battleChoice' && p.battalion === battalion.id);
  const report = view.battles.findLast((b) =>
    b.battalions.some((entry) => entry.id === battalion.id),
  );
  const ownReport = report?.battalions.find((entry) => entry.id === battalion.id);
  return (
    <section aria-label="Bataille" className="border-t border-amber-600 py-3">
      <h3 className="font-bold text-amber-300">Bataille · zone {battalion.zone}</h3>
      <p>Forces amies visibles : {friendly} hommes.</p>
      <p>
        {range === null
          ? 'Forces adverses : inconnues.'
          : `Forces adverses aperçues : ${String(range.min)} à ${String(range.max)} hommes.`}
      </p>
      <p className="text-xs text-neutral-400">
        Estimation partielle : garnisons et unités non aperçues peuvent changer le rapport de force.
      </p>
      {ownReport && <p>Dernier tour : {ownReport.menBefore - ownReport.menAfter} hommes perdus.</p>}
      {order?.type === 'battleChoice' && (
        <p>Choix en attente : {CHOICES.find((c) => c.choice === order.choice)?.label}</p>
      )}
      <div className="mt-2 grid gap-2">
        {CHOICES.map(({ choice, label, description }) => (
          <button
            key={choice}
            type="button"
            disabled={client.status !== 'online'}
            aria-pressed={order?.type === 'battleChoice' && order.choice === choice}
            className="rounded bg-amber-700 px-3 py-2 text-left font-semibold hover:bg-amber-600 disabled:opacity-50"
            onClick={() => {
              client.send({ type: 'battleChoice', battalion: battalion.id, choice });
            }}
          >
            {label}
            <span className="block text-xs font-normal">{description}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
