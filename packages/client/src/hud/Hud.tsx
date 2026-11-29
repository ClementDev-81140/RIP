/**
 * HUD de base (GDD § Interface) : bandeau de tour, bouton MENU, barre des unités, bouton
 * VALIDER et jauge de troupes. En partie, la barre des unités compte les hommes par type et ouvre
 * le recrutement (M5) ; VALIDER reste inactif (mode asynchrone : plus tard). La jauge porte
 * l'Argent, les troupes engagées, l'entretien et le choix de la part engagée.
 * Couleurs et police : variables CSS issues de `theme.hud`.
 */
import { gameConfig, type BattalionType } from '@rip/shared';
import type { ReactNode } from 'react';
import { demoHud } from '../fixtures/demo.ts';
import { LockIcon, UNIT_TYPES, UnitIcon } from './units.tsx';

export interface HudData {
  /** Tour en cours (1 à 36), ou dernier tour joué en fin de partie. */
  readonly turn: number;
  readonly victoryThreshold: number;
  readonly territoryShare: number;
  readonly troops: number;
  readonly troopCapacity: number;
  readonly money?: number;
  /** Secondes avant la fin du tour, en temps réel. */
  readonly secondsLeft?: number | null;
  /** Troupes engagées (poussées et bataillons) et entretien par tour (jalon M5). */
  readonly engaged?: number;
  readonly upkeep?: number;
}

/** Barre des unités active (jalon M5) : compteur par type, clic pour ouvrir le recrutement. */
export interface HudUnits {
  readonly counts: Readonly<Record<BattalionType, number>>;
  readonly onOpen: () => void;
  readonly open: boolean;
}

export interface HudProps {
  readonly data?: HudData;
  /** Contenu ajouté sous la jauge de troupes (choix de la part engagée). */
  readonly gaugeExtra?: ReactNode;
  /** Bouton MENU actif. */
  readonly onMenu?: () => void;
  readonly menuLabel?: string;
  readonly units?: HudUnits | undefined;
}

const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 });

const caps = 'uppercase tracking-[0.12em]';

const LOCKED: readonly BattalionType[] = gameConfig.battalions.recruitment.lockedTypes;

export function Hud({ data = demoHud, gaugeExtra, onMenu, menuLabel = 'Menu', units }: HudProps) {
  const { turn, victoryThreshold, territoryShare, troops, troopCapacity } = data;
  const secondsLeft = data.secondsLeft ?? null;
  return (
    <div className="pointer-events-none absolute inset-0 select-none font-[family-name:var(--hud-font)] text-[var(--hud-text)]">
      <section
        aria-label="Tour"
        className="absolute top-[18px] left-[20px] rounded-[10px] bg-[var(--hud-panel)] px-4 pt-3 pb-3"
      >
        <p className={`${caps} text-[15px] leading-5`}>
          Tour {turn} / {gameConfig.clock.turnsPerGame}
          {secondsLeft !== null && (
            <span className="ml-3 text-[var(--hud-muted-text)]" data-testid="countdown">
              {secondsLeft} s
            </span>
          )}
        </p>
        {/* Seul usage de la couleur de marque : un petit accent de menu. */}
        <div className="mt-1 mb-2 h-[2px] w-[90px] bg-[var(--hud-brand)]" />
        <p className={`${caps} text-[13px] text-[var(--hud-muted-text)]`}>
          Seuil {percent.format(victoryThreshold)} · Toi {percent.format(territoryShare)}
        </p>
      </section>

      <button
        type="button"
        disabled={onMenu === undefined}
        onClick={onMenu}
        className={`${caps} pointer-events-auto absolute top-[30px] right-[28px] rounded-lg bg-[var(--hud-button)] px-[19px] py-[9px] text-[15px] text-[var(--hud-button-text)]`}
      >
        {menuLabel}
      </button>

      <div className="absolute right-0 bottom-[30px] left-0 flex items-end justify-center gap-[6px]">
        <nav
          aria-label="Unités et validation"
          className="pointer-events-auto flex items-stretch gap-[14px] rounded-[14px] bg-[var(--hud-bar)] p-[14px] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
        >
          {UNIT_TYPES.map((unit) => {
            const locked = LOCKED.includes(unit.type);
            const count = units?.counts[unit.type];
            return (
              <button
                key={unit.short}
                type="button"
                disabled={units === undefined || locked}
                title={locked ? `${unit.name} : il faut un atelier` : unit.name}
                data-testid={`unit-${unit.type}`}
                aria-expanded={units ? units.open : undefined}
                onClick={units?.onOpen}
                className={`${caps} relative flex w-[70px] flex-col items-center justify-between gap-2 rounded-[9px] bg-[var(--hud-button)] pt-4 pb-2 text-[13px] text-[var(--hud-button-text)] ${
                  units && locked ? 'opacity-50' : ''
                }`}
              >
                {count !== undefined && (
                  <span className="absolute top-1 right-2 text-[11px] tabular-nums tracking-normal text-[var(--hud-text)]">
                    {locked ? <LockIcon /> : whole.format(count)}
                  </span>
                )}
                <UnitIcon shape={unit.shape} />
                {unit.short}
              </button>
            );
          })}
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
          className="pointer-events-auto mb-[52px] w-[310px] rounded-lg bg-[var(--hud-panel)] px-[15px] pt-2 pb-4"
        >
          <p className={`${caps} flex text-[13px] text-[var(--hud-button-text)]`}>
            <span className="flex-1 whitespace-nowrap">
              Troupes {whole.format(troops)} / {whole.format(troopCapacity)}
            </span>
            {data.money !== undefined && (
              <span className="whitespace-nowrap" data-testid="money">
                Argent {whole.format(data.money)}
              </span>
            )}
          </p>
          <div className="mt-[10px] h-1 bg-[var(--hud-gauge-track)]">
            <div
              className="h-full bg-[var(--hud-gauge-fill)]"
              style={{ width: `${String(Math.min(100, (100 * troops) / troopCapacity))}%` }}
            />
          </div>
          {data.engaged !== undefined && (
            <p className="mt-2 flex text-[12px] text-[var(--hud-muted-text)]" data-testid="engaged">
              <span className="flex-1 whitespace-nowrap">
                Engagées {whole.format(data.engaged)}
              </span>
              {data.upkeep !== undefined && data.upkeep > 0 && (
                <span className="whitespace-nowrap">
                  Entretien {whole.format(data.upkeep)} / tour
                </span>
              )}
            </p>
          )}
          {gaugeExtra}
        </section>
      </div>
    </div>
  );
}
