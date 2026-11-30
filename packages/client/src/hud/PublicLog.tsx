/**
 * Information publique (jalon M8, GDD § Information publique) : journal des évènements (pactes,
 * trahisons, lieux et QG pris, alertes, éliminations) et bandeau des alertes du tour qui vient
 * d'être résolu. Textes produits par `logLines` et `turnAlerts` (game/diplomacyView.ts).
 */
import { useEffect, useState } from 'react';
import type { LogLine } from '../game/diplomacyView.ts';
import { caps } from '../screens/ui.tsx';

/** Lignes affichées avant « voir tout ». */
const FOLDED_LINES = 4;

const TONE_COLORS: Record<LogLine['tone'], string> = {
  pact: 'var(--hud-alliance)',
  betrayal: 'var(--menu-danger)',
  capture: 'var(--hud-muted-text)',
  alert: 'var(--hud-alert)',
  fate: 'var(--menu-danger)',
  victory: 'var(--hud-alert)',
};

export function PublicLog({
  lines,
  onLocate,
}: {
  lines: readonly LogLine[];
  onLocate: (cell: number) => void;
}) {
  const [open, setOpen] = useState(false);
  if (lines.length === 0) return null;
  const shown = open ? lines : lines.slice(0, FOLDED_LINES);
  return (
    <section
      aria-label="Journal public"
      data-testid="public-log"
      className="pointer-events-auto max-h-[30vh] overflow-y-auto rounded-[10px] bg-[var(--hud-panel)] px-2 py-2 text-[var(--hud-text)]"
    >
      <h2 className={`${caps} px-2 pb-1 text-[12px] text-[var(--hud-muted-text)]`}>Journal</h2>
      <ul className="space-y-[2px]">
        {shown.map((line) => (
          <li key={line.key}>
            <button
              type="button"
              disabled={line.cell < 0}
              data-tone={line.tone}
              onClick={() => {
                onLocate(line.cell);
              }}
              className="flex w-full gap-2 rounded-[6px] px-2 py-[3px] text-left text-[11px] leading-4 enabled:hover:bg-[var(--hud-button)]"
            >
              <span className="text-[var(--hud-muted-text)] tabular-nums">T{line.turn}</span>
              <span style={{ color: line.mine ? 'var(--hud-text)' : TONE_COLORS[line.tone] }}>
                {line.text}
              </span>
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
          {open ? 'Réduire' : `Voir les ${String(lines.length)} évènements`}
        </button>
      )}
    </section>
  );
}

/**
 * Bandeau en haut au centre : alertes du dernier tour (seuil approché, trahison, élimination…)
 * et message personnel (spectateur, dernier souffle). Les alertes se ferment d'un clic et
 * reviennent au tour suivant s'il y en a de nouvelles.
 */
export function AlertBanner({
  turn,
  alerts,
  personal,
}: {
  turn: number;
  alerts: readonly LogLine[];
  personal: string | null;
}) {
  const [closedTurn, setClosedTurn] = useState<number | null>(null);
  useEffect(() => {
    setClosedTurn(null);
  }, [turn]);
  const showAlerts = alerts.length > 0 && closedTurn !== turn;
  if (!showAlerts && personal === null) return null;
  return (
    <div className="pointer-events-none absolute top-[18px] left-1/2 flex w-[520px] max-w-[calc(100vw-560px)] -translate-x-1/2 flex-col gap-2">
      {personal !== null && (
        <p
          role="status"
          data-testid="personal-banner"
          className="rounded-[10px] bg-[var(--hud-bar)] px-4 py-2 text-center text-[13px] text-[var(--hud-alert)] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
        >
          {personal}
        </p>
      )}
      {showAlerts && (
        <section
          role="alert"
          aria-label="Alertes du tour"
          data-testid="alerts"
          className="pointer-events-auto rounded-[10px] bg-[var(--hud-bar)] px-4 py-2 shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
        >
          <ul className="space-y-1">
            {alerts.map((line) => (
              <li
                key={line.key}
                data-tone={line.tone}
                className="text-[13px] leading-5"
                style={{ color: TONE_COLORS[line.tone] }}
              >
                {line.text}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              setClosedTurn(turn);
            }}
            className="mt-1 text-[11px] text-[var(--hud-muted-text)] underline"
          >
            Masquer
          </button>
        </section>
      )}
    </div>
  );
}
