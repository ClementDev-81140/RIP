/**
 * Journal des combats du dernier tour (jalon M6) : une ligne par bataillon engagé ou lieu assiégé,
 * tel que le joueur le connaît (ses pertes exactes, celles de l'ennemi arrondies). Un clic sur une
 * ligne centre la vue sur le combat. Textes produits par `combatLines` (game/combatView.ts).
 */
import { useState } from 'react';
import type { CombatLine } from '../game/combatView.ts';
import { caps } from '../screens/ui.tsx';

/** Lignes affichées avant « voir tout ». */
const FOLDED_LINES = 4;

export function CombatLog({
  turn,
  lines,
  onLocate,
}: {
  turn: number;
  lines: readonly CombatLine[];
  onLocate: (cell: number) => void;
}) {
  const [open, setOpen] = useState(false);
  if (lines.length === 0) return null;
  const shown = open ? lines : lines.slice(0, FOLDED_LINES);
  return (
    <section
      aria-label="Combats"
      data-testid="combat-log"
      className="pointer-events-auto max-h-[34vh] overflow-y-auto rounded-[10px] bg-[var(--hud-panel)] px-2 py-2 text-[var(--hud-text)]"
    >
      <h2 className={`${caps} px-2 pb-1 text-[12px] text-[var(--hud-muted-text)]`}>
        Combats du tour {turn}
      </h2>
      <ul className="space-y-[2px]">
        {shown.map((line) => (
          <li key={line.key}>
            <button
              type="button"
              data-tone={line.tone}
              onClick={() => {
                onLocate(line.cell);
              }}
              className={`w-full rounded-[6px] px-2 py-[3px] text-left text-[11px] leading-4 hover:bg-[var(--hud-button)] ${
                line.bad
                  ? 'text-[var(--menu-danger)]'
                  : line.tone === 'own'
                    ? 'text-[var(--hud-text)]'
                    : 'text-[var(--hud-muted-text)]'
              }`}
            >
              {line.text}
            </button>
          </li>
        ))}
      </ul>
      {lines.length > FOLDED_LINES && (
        <button
          type="button"
          onClick={() => {
            setOpen((value) => !value);
          }}
          className="px-2 pt-1 text-[11px] text-[var(--hud-muted-text)] underline"
        >
          {open ? 'Réduire' : `Voir les ${String(lines.length)} combats`}
        </button>
      )}
    </section>
  );
}
