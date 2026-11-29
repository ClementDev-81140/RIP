/**
 * HUD de base (GDD § Interface) : bandeau de tour, bouton MENU, barre des unités, bouton
 * VALIDER et jauge de troupes. Boutons inactifs à ce jalon ; chiffres de démonstration.
 * Couleurs et police : variables CSS issues de `theme.hud`.
 */
import { gameConfig } from '@rip/shared';
import { demoHud } from '../fixtures/demo.ts';

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });

/** Les cinq types d'unités et leur forme (GDD § Unités). */
const UNIT_TYPES = [
  { short: 'INF', name: 'Infanterie', shape: 'circle' },
  { short: 'CAV', name: 'Cavalerie', shape: 'triangle' },
  { short: 'ÉCL', name: 'Éclaireurs', shape: 'diamond' },
  { short: 'GÉN', name: 'Génie', shape: 'hexagon' },
  { short: 'ART', name: 'Artillerie', shape: 'square' },
] as const;

type UnitShape = (typeof UNIT_TYPES)[number]['shape'];

function UnitIcon({ shape }: { shape: UnitShape }) {
  const fill = 'var(--hud-unit-icon)';
  return (
    <svg viewBox="-13 -13 26 26" className="h-6 w-6" aria-hidden="true">
      {shape === 'circle' && <circle r="11" fill={fill} />}
      {shape === 'triangle' && <polygon points="0,-12 -12,10 12,10" fill={fill} />}
      {shape === 'diamond' && <polygon points="0,-13 -11,0 0,13 11,0" fill={fill} />}
      {shape === 'hexagon' && <polygon points="-6,-11 6,-11 12,0 6,11 -6,11 -12,0" fill={fill} />}
      {shape === 'square' && <rect x="-10" y="-10" width="20" height="20" fill={fill} />}
    </svg>
  );
}

const caps = 'uppercase tracking-[0.12em]';

export function Hud() {
  const { turn, victoryThreshold, territoryShare, troops, troopCapacity } = demoHud;
  return (
    <div className="pointer-events-none absolute inset-0 select-none font-[family-name:var(--hud-font)] text-[var(--hud-text)]">
      <section
        aria-label="Tour"
        className="absolute top-[18px] left-[20px] rounded-[10px] bg-[var(--hud-panel)] px-4 pt-3 pb-3"
      >
        <p className={`${caps} text-[15px] leading-5`}>
          Tour {turn} / {gameConfig.clock.turnsPerGame}
        </p>
        {/* Seul usage de la couleur de marque : un petit accent de menu. */}
        <div className="mt-1 mb-2 h-[2px] w-[90px] bg-[var(--hud-brand)]" />
        <p className={`${caps} text-[13px] text-[var(--hud-muted-text)]`}>
          Seuil {percent.format(victoryThreshold)} · Toi {percent.format(territoryShare)}
        </p>
      </section>

      <button
        type="button"
        disabled
        className={`${caps} pointer-events-auto absolute top-[30px] right-[28px] rounded-lg bg-[var(--hud-button)] px-[19px] py-[9px] text-[15px] text-[var(--hud-button-text)]`}
      >
        Menu
      </button>

      <div className="absolute right-0 bottom-[30px] left-0 flex items-end justify-center gap-[6px]">
        <nav
          aria-label="Unités et validation"
          className="pointer-events-auto flex items-stretch gap-[14px] rounded-[14px] bg-[var(--hud-bar)] p-[14px] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
        >
          {UNIT_TYPES.map((unit) => (
            <button
              key={unit.short}
              type="button"
              disabled
              title={unit.name}
              className={`${caps} flex w-[70px] flex-col items-center justify-between gap-2 rounded-[9px] bg-[var(--hud-button)] pt-4 pb-2 text-[13px] text-[var(--hud-button-text)]`}
            >
              <UnitIcon shape={unit.shape} />
              {unit.short}
            </button>
          ))}
          <button
            type="button"
            disabled
            className={`${caps} ml-[24px] w-[262px] rounded-[10px] bg-[var(--hud-validate)] text-[22px] tracking-[0.1em] text-[var(--hud-validate-text)] shadow-[0_4px_0_var(--hud-validate-shade)]`}
          >
            Valider
          </button>
        </nav>
        <section
          aria-label="Troupes"
          className="mb-[52px] w-[270px] rounded-lg bg-[var(--hud-panel)] px-[15px] pt-2 pb-4"
        >
          <p className={`${caps} text-[13px] text-[var(--hud-button-text)]`}>
            Troupes {troops} / {troopCapacity}
          </p>
          <div className="mt-[10px] h-1 bg-[var(--hud-gauge-track)]">
            <div
              className="h-full bg-[var(--hud-gauge-fill)]"
              style={{ width: `${String((100 * troops) / troopCapacity)}%` }}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
