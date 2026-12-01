/**
 * HUD de base (GDD § Interface) : bandeau de tour, bouton MENU, barre des unités, bouton
 * VALIDER et jauge de troupes. En partie, la barre des unités compte les hommes par type et ouvre
 * le recrutement (M5) ; VALIDER reste inactif (mode asynchrone : plus tard). La jauge porte
 * l'Argent, les troupes engagées, l'entretien et le choix de la part engagée.
 * Couleurs et police : variables CSS issues de `theme.hud`.
 */
import { gameConfig, type BattalionType, type OwnLimitsView } from '@rip/shared';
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
  /** Texte du minuteur, s'il remplace les secondes (asynchrone : « Prochain tour à 15 h 00 »). */
  readonly clock?: string | null;
  /** Troupes engagées (poussées et bataillons) et entretien par tour (jalon M5). */
  readonly engaged?: number;
  readonly upkeep?: number;
  /** Limites données par ses bâtiments (jalon M7). */
  readonly limits?: OwnLimitsView;
  /** Barre de progression vers le seuil (jalon M8). */
  readonly progress?: HudProgress;
}

/**
 * Progression vers le seuil (GDD § Information publique) : part de chaque joueur en jeu sur une
 * barre graduée jusqu'au seuil, alertes à 85 et 95 %, prochain palier et tours restants.
 */
export interface HudProgress {
  readonly threshold: number;
  readonly marks: readonly number[];
  readonly players: readonly {
    readonly color: string;
    readonly share: number;
    readonly own: boolean;
  }[];
  readonly nextText: string;
  readonly turnsLeftText: string;
}

/** Bouton BÂTIR (jalon M7) : ouvre le menu des bâtiments lourds. */
export interface HudBuild {
  readonly open: boolean;
  readonly onOpen: () => void;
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
  readonly build?: HudBuild | undefined;
  /** Partie finie : plus d'ordres, la barre d'unités et la jauge s'effacent. */
  readonly idle?: boolean | undefined;
}

const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 });

const caps = 'uppercase tracking-[0.12em]';

const LOCKED: readonly BattalionType[] = gameConfig.battalions.recruitment.lockedTypes;

export function Hud({
  data = demoHud,
  gaugeExtra,
  onMenu,
  menuLabel = 'Menu',
  units,
  build,
  idle = false,
}: HudProps) {
  const { turn, victoryThreshold, territoryShare, troops, troopCapacity } = data;
  const locked: readonly BattalionType[] = data.limits?.lockedTypes ?? LOCKED;
  const secondsLeft = data.secondsLeft ?? null;
  const clock = data.clock ?? (secondsLeft === null ? null : `${String(secondsLeft)} s`);
  return (
    <div className="pointer-events-none absolute inset-0 select-none font-[family-name:var(--hud-font)] text-[var(--hud-text)]">
      <section
        aria-label="Tour"
        className="absolute top-[18px] left-[20px] rounded-[10px] bg-[var(--hud-panel)] px-4 pt-3 pb-3"
      >
        <p className={`${caps} text-[15px] leading-5`}>
          Tour {turn} / {gameConfig.clock.turnsPerGame}
          {clock !== null && clock.length < 8 && (
            <span className="ml-3 text-[var(--hud-muted-text)]" data-testid="countdown">
              {clock}
            </span>
          )}
        </p>
        {clock !== null && clock.length >= 8 && (
          <p
            className="mt-1 text-[12px] text-[var(--hud-muted-text)] normal-case"
            data-testid="countdown"
          >
            {clock}
          </p>
        )}
        {/* Seul usage de la couleur de marque : un petit accent de menu. */}
        <div className="mt-1 mb-2 h-[2px] w-[90px] bg-[var(--hud-brand)]" />
        <p className={`${caps} text-[13px] text-[var(--hud-muted-text)]`}>
          Seuil {percent.format(victoryThreshold)} · Toi {percent.format(territoryShare)}
        </p>
        {data.progress && <ProgressBar progress={data.progress} />}
      </section>

      <button
        type="button"
        disabled={onMenu === undefined}
        onClick={onMenu}
        data-testid="menu"
        className={`${caps} pointer-events-auto absolute top-[30px] right-[28px] rounded-lg bg-[var(--hud-button)] px-[19px] py-[9px] text-[15px] text-[var(--hud-button-text)]`}
      >
        {menuLabel}
      </button>

      <div
        hidden={idle}
        className="absolute right-0 bottom-[30px] left-0 flex items-end justify-center gap-[6px]"
      >
        <nav
          aria-label="Unités et validation"
          className="pointer-events-auto flex items-stretch gap-[14px] rounded-[14px] bg-[var(--hud-bar)] p-[14px] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
        >
          {UNIT_TYPES.map((unit) => {
            const isLocked = locked.includes(unit.type);
            const count = units?.counts[unit.type];
            return (
              <button
                key={unit.short}
                type="button"
                disabled={units === undefined || isLocked}
                title={isLocked ? `${unit.name} : il faut un atelier` : unit.name}
                data-testid={`unit-${unit.type}`}
                aria-expanded={units ? units.open : undefined}
                onClick={units?.onOpen}
                className={`${caps} relative flex w-[70px] flex-col items-center justify-between gap-2 rounded-[9px] bg-[var(--hud-button)] pt-4 pb-2 text-[13px] text-[var(--hud-button-text)] ${
                  units && isLocked ? 'opacity-50' : ''
                }`}
              >
                {count !== undefined && (
                  <span className="absolute top-1 right-2 text-[11px] tabular-nums tracking-normal text-[var(--hud-text)]">
                    {isLocked ? <LockIcon /> : whole.format(count)}
                  </span>
                )}
                <UnitIcon shape={unit.shape} />
                {unit.short}
              </button>
            );
          })}
          <button
            type="button"
            disabled={build === undefined}
            data-testid="build-open"
            aria-expanded={build ? build.open : undefined}
            onClick={build?.onOpen}
            title="Bâtiments lourds"
            className={`${caps} relative flex w-[70px] flex-col items-center justify-between gap-2 rounded-[9px] pt-4 pb-2 text-[13px] ${
              build?.open
                ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
                : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
            } disabled:opacity-50`}
          >
            <BuildIcon />
            Bâtir
          </button>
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
          {data.limits && (
            <p
              className="mt-1 flex gap-3 text-[11px] text-[var(--hud-muted-text)]"
              data-testid="limits"
              title="Limites données par tes bâtiments"
            >
              <span>Poussées {data.limits.maxPushes}</span>
              <span>Bataillon {data.limits.maxStrength} h</span>
              <span>
                Démolitions {data.limits.razes}/{data.limits.maxRazes}
              </span>
            </p>
          )}
          {gaugeExtra}
        </section>
      </div>
    </div>
  );
}

/** Silhouette d'un bloc extrudé et de son ombre (même dessin que les bâtiments sur la carte). */
function BuildIcon() {
  return (
    <svg width="28" height="24" viewBox="0 0 28 24" aria-hidden>
      <path d="M8 20 L22 20 L26 24 L12 24 Z" fill="#0c0b0b" opacity="0.45" />
      <path d="M4 10 L8 6 L22 6 L22 20 L4 20 Z" fill="#5e5b56" />
      <path d="M8 2 L22 2 L22 14 L8 14 Z" fill="#b4b0a7" transform="translate(-4 4)" />
      <rect x="2" y="19" width="22" height="2" fill="currentColor" />
    </svg>
  );
}

/** Largeur de la barre de progression, en pixels. */
const BAR_WIDTH = 200;

function ProgressBar({ progress }: { progress: HudProgress }) {
  const { threshold, marks, players } = progress;
  const x = (share: number) => Math.min(1, share / threshold) * BAR_WIDTH;
  const own = players.find((p) => p.own);
  return (
    <div className="mt-2" data-testid="victory-progress" data-threshold={threshold}>
      <svg width={BAR_WIDTH + 8} height={18} aria-hidden className="block">
        <rect x={4} y={7} width={BAR_WIDTH} height={4} rx={2} fill="var(--hud-gauge-track)" />
        {own && <rect x={4} y={7} width={x(own.share)} height={4} rx={2} fill={own.color} />}
        {marks.map((mark) => (
          <line
            key={mark}
            x1={4 + x(mark)}
            x2={4 + x(mark)}
            y1={4}
            y2={14}
            stroke="var(--hud-alert)"
            strokeWidth={1}
          />
        ))}
        <line
          x1={4 + BAR_WIDTH}
          x2={4 + BAR_WIDTH}
          y1={2}
          y2={16}
          stroke="var(--hud-text)"
          strokeWidth={2}
        />
        {players.map((player, i) => (
          <path
            key={i}
            d={`M ${String(4 + x(player.share))} 6 l -4 -5 h 8 z`}
            fill={player.color}
            stroke={player.own ? 'var(--hud-text)' : 'none'}
            strokeWidth={1}
          />
        ))}
      </svg>
      <p className="mt-1 text-[11px] text-[var(--hud-muted-text)]">
        {progress.nextText} · {progress.turnsLeftText}
      </p>
    </div>
  );
}
