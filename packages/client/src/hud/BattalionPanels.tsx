/**
 * Panneaux des bataillons (jalon M5, GDD § Interface) : recrutement (une ligne par type, effectif,
 * coût Troupes + Argent, boutons +/− à maintenir pour ajouter en rafale, curseur de composition),
 * liste des bataillons à gauche et fiche du bataillon sélectionné (détacher, fusionner, posture).
 * Aucune règle ici : le serveur valide chaque ordre ; le client ne fait qu'afficher les coûts.
 */
import {
  BATTALION_TYPES,
  dominantType,
  gameConfig,
  POSTURES,
  recruitCost,
  strength,
  type BattalionType,
  type ClientMessage,
  type Composition,
  type OwnBattalionView,
  type OwnView,
  type Posture,
  type WithdrawCondition,
} from '@rip/shared';
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { estimateText, estimateTone, ownEntrenched, withdrawText } from '../game/combatView.ts';
import { caps } from '../screens/ui.tsx';
import { LockIcon, UNIT_TYPES, UnitIcon } from './units.tsx';

const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });

const MAX = gameConfig.battalions.maxStrength;
const CAMP_DISCOUNT = gameConfig.buildings.troopCamp.recruitCostReduction;

/** Rafale : premier pas tout de suite, puis répétition après un court délai, de plus en plus vite. */
const HOLD_DELAY_MS = 350;
const HOLD_START_MS = 110;
const HOLD_MIN_MS = 30;

export const POSTURE_NAMES: Record<Posture, string> = {
  march: 'Marche',
  charge: 'Charge',
  hold: 'Tenir',
  retreat: 'Repli',
};

const LIMITS = gameConfig.combat.withdrawLimits;
/** Pas des curseurs de la condition de repli. */
const SHARE_STEP = 0.05;
const RATIO_STEP = 0.5;

/** Parts proposées pour détacher un sous-groupe. */
const SPLIT_SHARES = [0.25, 0.5, 0.75] as const;

const empty = (): Record<BattalionType, number> => ({
  infantry: 0,
  cavalry: 0,
  scouts: 0,
  engineers: 0,
  artillery: 0,
});

/** Bouton qui agit une fois à l'appui puis en rafale tant qu'on le maintient. */
function HoldButton({
  label,
  onStep,
  disabled,
  testId,
  children,
}: {
  label: string;
  onStep: () => void;
  disabled: boolean;
  testId: string;
  children: string;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const step = useRef(onStep);
  step.current = onStep;
  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const start = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    stop();
    step.current();
    let interval = HOLD_START_MS;
    const repeat = () => {
      step.current();
      interval = Math.max(HOLD_MIN_MS, interval * 0.85);
      timer.current = setTimeout(repeat, interval);
    };
    timer.current = setTimeout(repeat, HOLD_DELAY_MS);
  };
  return (
    <button
      type="button"
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onStep();
        }
      }}
      className="h-7 w-7 rounded-[7px] bg-[var(--hud-button)] text-[16px] leading-none text-[var(--hud-button-text)] disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** Raison pour laquelle le recrutement préparé est impossible, ou `null`. */
export function recruitProblem(men: Composition, own: OwnView, hasCamp = false): string | null {
  const total = strength(men);
  const max = own.limits.maxStrength;
  if (total === 0) return 'Ajoute des hommes.';
  if (total > max) return `Au plus ${String(max)} hommes par bataillon.`;
  if (own.limits.lockedTypes.some((type) => men[type] > 0)) {
    return 'Le génie et l’artillerie demandent un atelier.';
  }
  const cost = campCost(men, hasCamp);
  if (cost.troops > own.reserve) return 'Pas assez de troupes en réserve.';
  if (cost.money > own.money) return 'Pas assez d’Argent.';
  return null;
}

/** Coût d'un recrutement : l'Argent baisse de 20 % dès qu'on recrute à un camp de troupes. */
export function campCost(men: Composition, hasCamp: boolean): { troops: number; money: number } {
  const base = recruitCost(men);
  return { troops: base.troops, money: base.money * (hasCamp ? 1 - CAMP_DISCOUNT : 1) };
}

/** Panneau de recrutement (GDD § Interface, Recrutement). */
export function RecruitPanel({
  own,
  camps,
  width,
  send,
  onClose,
}: {
  own: OwnView;
  /** Ses camps de troupes (cellule et nom) : on y recrute dès qu'on en a un, sinon au QG. */
  camps: readonly { readonly cell: number; readonly name: string }[];
  width: number;
  send: (message: ClientMessage) => void;
  onClose: () => void;
}) {
  const [men, setMen] = useState<Record<BattalionType, number>>(empty);
  const [campCell, setCampCell] = useState<number | null>(null);
  const MAX = own.limits.maxStrength;
  const LOCKED = own.limits.lockedTypes;
  const camp = camps.find((c) => c.cell === campCell) ?? camps[0] ?? null;
  const total = strength(men);
  const cost = campCost(men, camp !== null);
  const problem = recruitProblem(men, own, camp !== null);
  const change = (type: BattalionType, value: number) => {
    setMen((current) => {
      const others = total - current[type];
      const next = Math.max(0, Math.min(Math.round(value), MAX - others));
      return current[type] === next ? current : { ...current, [type]: next };
    });
  };
  return (
    <section
      aria-label="Recrutement"
      data-testid="recruit-panel"
      className="pointer-events-auto absolute bottom-[150px] left-1/2 w-[440px] -translate-x-1/2 rounded-[14px] bg-[var(--hud-bar)] p-4 text-[var(--hud-text)] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
    >
      <header className="mb-3 flex items-baseline">
        <h2 className={`${caps} flex-1 text-[15px]`}>Recrutement</h2>
        <span className="text-[12px] text-[var(--hud-muted-text)]">
          {whole.format(total)} / {whole.format(MAX)} hommes
        </span>
      </header>
      <ul className="space-y-2">
        {UNIT_TYPES.map((unit) => {
          const type = unit.type;
          const locked = LOCKED.includes(type);
          const config = gameConfig.battalions.types[type];
          return (
            <li
              key={type}
              className={`flex items-center gap-2 text-[13px] ${locked ? 'opacity-40' : ''}`}
              title={locked ? `${unit.name} : il faut un atelier` : unit.name}
            >
              <UnitIcon shape={unit.shape} small />
              <span className="w-[86px] truncate">{unit.name}</span>
              <HoldButton
                label={`Retirer un homme : ${unit.name}`}
                testId={`recruit-minus-${type}`}
                disabled={locked || men[type] === 0}
                onStep={() => {
                  change(type, men[type] - 1);
                }}
              >
                −
              </HoldButton>
              <input
                type="range"
                min={0}
                max={MAX}
                value={men[type]}
                disabled={locked}
                aria-label={`Effectif : ${unit.name}`}
                data-testid={`recruit-slider-${type}`}
                onChange={(event) => {
                  change(type, Number(event.target.value));
                }}
                className="w-[96px] accent-[var(--hud-validate)]"
              />
              <HoldButton
                label={`Ajouter un homme : ${unit.name}`}
                testId={`recruit-plus-${type}`}
                disabled={locked || total >= MAX}
                onStep={() => {
                  change(type, men[type] + 1);
                }}
              >
                +
              </HoldButton>
              <span
                className="w-[30px] text-right tabular-nums"
                data-testid={`recruit-count-${type}`}
              >
                {locked ? <LockIcon /> : men[type]}
              </span>
              <span className="flex-1 text-right text-[11px] text-[var(--hud-muted-text)]">
                {config.troopCost} T · {decimal.format(config.moneyCost)} A
              </span>
            </li>
          );
        })}
      </ul>
      {camps.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1" data-testid="recruit-camps">
          <span className="mr-1 text-[12px] text-[var(--hud-muted-text)]">Camp</span>
          {camps.map((c) => (
            <button
              key={c.cell}
              type="button"
              aria-pressed={camp?.cell === c.cell}
              onClick={() => {
                setCampCell(c.cell);
              }}
              className={`rounded-[6px] px-2 py-1 text-[11px] ${
                camp?.cell === c.cell
                  ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
                  : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-[12px] text-[var(--hud-muted-text)]">
        Coût {whole.format(cost.troops)} troupes · {decimal.format(cost.money)} Argent · entretien{' '}
        {decimal.format(
          BATTALION_TYPES.reduce(
            (sum, t) => sum + men[t] * gameConfig.battalions.types[t].upkeep,
            0,
          ),
        )}{' '}
        Argent par tour
      </p>
      {problem !== null && total > 0 && (
        <p className="mt-1 text-[12px] text-[var(--menu-danger)]">{problem}</p>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          data-testid="recruit-send"
          disabled={problem !== null}
          onClick={() => {
            send({
              type: 'recruit',
              men: { ...men },
              ...(camp ? { at: { x: camp.cell % width, y: Math.floor(camp.cell / width) } } : {}),
            });
            setMen(empty());
          }}
          className={`${caps} flex-1 rounded-[10px] bg-[var(--hud-validate)] py-2 text-[14px] text-[var(--hud-validate-text)] shadow-[0_3px_0_var(--hud-validate-shade)] disabled:opacity-40`}
        >
          Recruter
        </button>
        <button
          type="button"
          onClick={onClose}
          className={`${caps} rounded-[10px] bg-[var(--hud-button)] px-4 text-[13px] text-[var(--hud-button-text)]`}
        >
          Fermer
        </button>
      </div>
      <p className="mt-2 text-[11px] leading-4 text-[var(--hud-muted-text)]">
        Le bataillon apparaît {camp ? `au camp (${camp.name}), Argent −20 %,` : 'au QG'} au prochain
        tour. Maintiens + ou − pour ajouter en rafale.
      </p>
    </section>
  );
}

const shapeOf = (type: BattalionType) =>
  UNIT_TYPES.find((unit) => unit.type === type)?.shape ?? 'circle';

/** Deux traits croisés : au contact (même repère que sur la carte). */
export function ClashIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 10 10" aria-hidden className="inline-block">
      <path d="M1 1 L9 9 M9 1 L1 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Liste de ses bataillons (GDD § Interface : à gauche). */
export function BattalionList({
  battalions,
  selected,
  onSelect,
}: {
  battalions: readonly OwnBattalionView[];
  selected: number | null;
  onSelect: (id: number | null) => void;
}) {
  if (battalions.length === 0) return null;
  return (
    <section
      aria-label="Bataillons"
      className="pointer-events-auto max-h-[40vh] overflow-y-auto rounded-[10px] bg-[var(--hud-panel)] px-2 py-2 text-[var(--hud-text)]"
    >
      <h2 className={`${caps} px-2 pb-1 text-[12px] text-[var(--hud-muted-text)]`}>Bataillons</h2>
      <ul data-testid="battalion-list">
        {battalions.map((battalion) => {
          const type = dominantType(battalion.men);
          const isSelected = battalion.id === selected;
          return (
            <li key={battalion.id}>
              <button
                type="button"
                data-testid={`battalion-${String(battalion.id)}`}
                aria-pressed={isSelected}
                onClick={() => {
                  onSelect(isSelected ? null : battalion.id);
                }}
                className={`flex w-full items-center gap-2 rounded-[7px] px-2 py-1 text-left text-[13px] ${
                  isSelected ? 'bg-[var(--hud-button)]' : ''
                }`}
              >
                <UnitIcon shape={shapeOf(type)} small />
                <span className="flex-1">Bataillon {battalion.id}</span>
                <span className="tabular-nums">{strength(battalion.men)}</span>
                {battalion.routed ? (
                  <span title="En déroute" className="text-[var(--menu-danger)]">
                    ↩
                  </span>
                ) : battalion.contactTurns > 0 ? (
                  <span title="Au contact" data-testid={`contact-${String(battalion.id)}`}>
                    <ClashIcon />
                  </span>
                ) : (
                  battalion.path.length > 0 && <span title="En marche">→</span>
                )}
                {battalion.disorganization > 0 && (
                  <span title="Désorganisé" className="text-[var(--menu-danger)]">
                    !
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Fiche du bataillon sélectionné : composition, posture, détacher, fusionner. */
export function BattalionDetail({
  battalion,
  battalions,
  waypoints,
  arrivalPosture,
  places,
  width,
  send,
  onPosture,
  onArrivalPosture,
  onClose,
  maxStrength = MAX,
  extra,
}: {
  battalion: OwnBattalionView;
  battalions: readonly OwnBattalionView[];
  waypoints: number;
  /** Posture à prendre à l'arrivée du prochain déplacement (`null` : garder la sienne). */
  arrivalPosture: Posture | null;
  /** Ses lieux, du plus proche au plus loin, pour le lieu de repli. */
  places: readonly { readonly cell: number; readonly name: string }[];
  width: number;
  send: (message: ClientMessage) => void;
  /** Changement de posture : passe par l'avertissement de charge contre un retranché. */
  onPosture: (posture: Posture) => void;
  onArrivalPosture: (posture: Posture | null) => void;
  onClose: () => void;
  /** Effectif maximal (camp de niveau 2 : 150). */
  maxStrength?: number | undefined;
  /** Outils ajoutés en bas de la fiche (génie, démolition). */
  extra?: ReactNode;
}) {
  const [splitShare, setSplitShare] = useState<number>(SPLIT_SHARES[1]);
  const routed = battalion.routed;
  const tone = estimateTone(battalion.estimate);
  const setWithdraw = (withdraw: WithdrawCondition, retreatTo: number) => {
    send({
      type: 'setWithdraw',
      battalion: battalion.id,
      withdraw,
      retreatTo: retreatTo < 0 ? null : { x: retreatTo % width, y: Math.floor(retreatTo / width) },
    });
  };
  const total = strength(battalion.men);
  const mergeable = battalions.filter(
    (other) =>
      other.id !== battalion.id &&
      other.cell === battalion.cell &&
      strength(other.men) + total <= maxStrength,
  );
  return (
    <section
      aria-label={`Bataillon ${String(battalion.id)}`}
      data-testid="battalion-detail"
      className="pointer-events-auto absolute top-[80px] right-[28px] w-[260px] rounded-[14px] bg-[var(--hud-bar)] p-4 text-[var(--hud-text)] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
    >
      <header className="mb-2 flex items-baseline">
        <h2 className={`${caps} flex-1 text-[15px]`}>Bataillon {battalion.id}</h2>
        <button
          type="button"
          aria-label="Désélectionner"
          onClick={onClose}
          className="text-[16px] text-[var(--hud-muted-text)]"
        >
          ×
        </button>
      </header>
      <ul className="mb-2 space-y-1 text-[13px]">
        {UNIT_TYPES.filter((unit) => battalion.men[unit.type] > 0).map((unit) => (
          <li key={unit.type} className="flex items-center gap-2">
            <UnitIcon shape={unit.shape} small />
            <span className="flex-1">{unit.name}</span>
            <span className="tabular-nums">{battalion.men[unit.type]}</span>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-[var(--hud-muted-text)]">
        Expérience {percent.format(battalion.experience)}
        {battalion.disorganization > 0 &&
          ` · désorganisé ${percent.format(battalion.disorganization)}`}
        {ownEntrenched(battalion) && ' · retranché'}
      </p>
      {routed ? (
        <p
          data-testid="battalion-routed"
          className="mt-2 rounded-[6px] bg-[var(--hud-panel)] px-2 py-1 text-[12px] leading-4 text-[var(--menu-danger)]"
        >
          En déroute : il n’obéit plus et fuit vers son lieu de repli.
        </p>
      ) : (
        battalion.contactTurns > 0 && (
          <p className="mt-2 text-[12px] text-[var(--hud-text)]" data-testid="battalion-contact">
            Au contact depuis {battalion.contactTurns} tour{battalion.contactTurns > 1 ? 's' : ''}
            {battalion.combatStartMen > 0 &&
              ` · ${percent.format(1 - total / battalion.combatStartMen)} de pertes`}
          </p>
        )
      )}
      <p
        data-testid="battalion-estimate"
        className={`mt-1 text-[12px] leading-4 ${
          tone === 'bad'
            ? 'text-[var(--menu-danger)]'
            : tone === null
              ? 'text-[var(--hud-muted-text)]'
              : 'text-[var(--hud-text)]'
        }`}
      >
        {estimateText(battalion.estimate)}
      </p>

      <h3 className={`${caps} mt-3 mb-1 text-[11px] text-[var(--hud-muted-text)]`}>Posture</h3>
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Posture">
        {POSTURES.map((posture) => (
          <button
            key={posture}
            type="button"
            role="radio"
            aria-checked={battalion.posture === posture}
            data-testid={`posture-${posture}`}
            disabled={routed}
            onClick={() => {
              onPosture(posture);
            }}
            className={`rounded-[6px] py-1 text-[11px] disabled:opacity-40 ${
              battalion.posture === posture
                ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
                : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
            }`}
          >
            {POSTURE_NAMES[posture]}
          </button>
        ))}
      </div>

      <h3 className={`${caps} mt-3 mb-1 text-[11px] text-[var(--hud-muted-text)]`}>
        Posture à l’arrivée
      </h3>
      <div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label="Posture à l’arrivée">
        {[null, ...POSTURES].map((posture) => (
          <button
            key={posture ?? 'keep'}
            type="button"
            role="radio"
            aria-checked={arrivalPosture === posture}
            data-testid={`arrival-${posture ?? 'keep'}`}
            disabled={routed}
            title={posture === null ? 'Garder la posture actuelle' : undefined}
            onClick={() => {
              onArrivalPosture(posture);
            }}
            className={`rounded-[6px] py-1 text-[10px] disabled:opacity-40 ${
              arrivalPosture === posture
                ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
                : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
            }`}
          >
            {posture === null ? '=' : POSTURE_NAMES[posture]}
          </button>
        ))}
      </div>
      {battalion.arrivalPosture !== null && battalion.path.length > 0 && (
        <p className="mt-1 text-[11px] text-[var(--hud-muted-text)]">
          Ordre en cours : {POSTURE_NAMES[battalion.arrivalPosture].toLowerCase()} à l’arrivée.
        </p>
      )}

      <WithdrawEditor
        key={battalion.id}
        withdraw={battalion.withdraw}
        retreatTo={battalion.retreatTo}
        places={places}
        disabled={routed}
        onChange={setWithdraw}
      />

      <h3 className={`${caps} mt-3 mb-1 text-[11px] text-[var(--hud-muted-text)]`}>Détacher</h3>
      <div className="flex gap-1">
        {SPLIT_SHARES.map((share) => (
          <button
            key={share}
            type="button"
            aria-pressed={splitShare === share}
            onClick={() => {
              setSplitShare(share);
            }}
            className={`flex-1 rounded-[6px] py-1 text-[11px] ${
              splitShare === share
                ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
                : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
            }`}
          >
            {percent.format(share)}
          </button>
        ))}
        <button
          type="button"
          data-testid="split-send"
          disabled={total < 2 || routed}
          onClick={() => {
            send({ type: 'split', battalion: battalion.id, share: splitShare, types: [] });
          }}
          className={`${caps} rounded-[6px] bg-[var(--hud-button)] px-2 text-[11px] text-[var(--hud-button-text)] disabled:opacity-40`}
        >
          OK
        </button>
      </div>

      {mergeable.length > 0 && (
        <>
          <h3 className={`${caps} mt-3 mb-1 text-[11px] text-[var(--hud-muted-text)]`}>
            Fusionner dans
          </h3>
          <div className="flex flex-wrap gap-1">
            {mergeable.map((other) => (
              <button
                key={other.id}
                type="button"
                onClick={() => {
                  send({ type: 'merge', battalion: battalion.id, into: other.id });
                }}
                className="rounded-[6px] bg-[var(--hud-button)] px-2 py-1 text-[11px] text-[var(--hud-button-text)]"
              >
                Bataillon {other.id}
              </button>
            ))}
          </div>
        </>
      )}

      {extra}

      <p className="mt-3 text-[11px] leading-4 text-[var(--hud-muted-text)]">
        Clique sur la carte pour l’envoyer. Maj + clic ajoute un point de passage
        {waypoints > 0 ? ` (${String(waypoints)} posé${waypoints > 1 ? 's' : ''})` : ''}. Échap
        désélectionne.
      </p>
    </section>
  );
}

/**
 * Condition et lieu de repli (GDD § Combat, ordres) : se replier à une part de l'effectif du début
 * du combat, ou quand l'ennemi est un certain nombre de fois plus fort ; vers un de ses lieux ou le
 * plus proche. Le lieu s'applique tout de suite, la condition au bouton « Appliquer ».
 */
function WithdrawEditor({
  withdraw,
  retreatTo,
  places,
  disabled,
  onChange,
}: {
  withdraw: WithdrawCondition;
  retreatTo: number;
  places: readonly { readonly cell: number; readonly name: string }[];
  disabled: boolean;
  onChange: (withdraw: WithdrawCondition, retreatTo: number) => void;
}) {
  const [draft, setDraft] = useState<WithdrawCondition>(withdraw);
  // Chaque vue reçue apporte un nouvel objet : ne réinitialiser le brouillon que si la condition
  // appliquée par le serveur change vraiment.
  const applied = JSON.stringify(withdraw);
  useEffect(() => {
    setDraft(JSON.parse(applied) as WithdrawCondition);
  }, [applied]);
  const changed =
    draft.kind !== withdraw.kind ||
    (draft.kind === 'losses' && withdraw.kind === 'losses'
      ? Math.abs(draft.remainingShare - withdraw.remainingShare) > 1e-9
      : draft.kind === 'ratio' && withdraw.kind === 'ratio'
        ? Math.abs(draft.ratio - withdraw.ratio) > 1e-9
        : false);
  const tab = (kind: WithdrawCondition['kind'], label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={draft.kind === kind}
      data-testid={`withdraw-${kind}`}
      disabled={disabled}
      onClick={() => {
        if (draft.kind === kind) return;
        setDraft(
          kind === 'losses'
            ? { kind, remainingShare: gameConfig.combat.defaultWithdrawThreshold }
            : { kind, ratio: 2 },
        );
      }}
      className={`flex-1 rounded-[6px] py-1 text-[11px] disabled:opacity-40 ${
        draft.kind === kind
          ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
          : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
      }`}
    >
      {label}
    </button>
  );
  return (
    <div data-testid="withdraw-editor">
      <h3 className={`${caps} mt-3 mb-1 text-[11px] text-[var(--hud-muted-text)]`}>Repli</h3>
      <div className="flex gap-1" role="radiogroup" aria-label="Condition de repli">
        {tab('losses', 'Pertes')}
        {tab('ratio', 'Rapport')}
      </div>
      {draft.kind === 'losses' ? (
        <input
          type="range"
          aria-label="Part restante"
          data-testid="withdraw-slider"
          disabled={disabled}
          min={LIMITS.minRemainingShare}
          max={LIMITS.maxRemainingShare}
          step={SHARE_STEP}
          value={draft.remainingShare}
          onChange={(event) => {
            setDraft({ kind: 'losses', remainingShare: Number(event.target.value) });
          }}
          className="mt-2 w-full accent-[var(--hud-validate)]"
        />
      ) : (
        <input
          type="range"
          aria-label="Rapport de force"
          data-testid="withdraw-slider"
          disabled={disabled}
          min={LIMITS.minRatio}
          max={LIMITS.maxRatio}
          step={RATIO_STEP}
          value={draft.ratio}
          onChange={(event) => {
            setDraft({ kind: 'ratio', ratio: Number(event.target.value) });
          }}
          className="mt-2 w-full accent-[var(--hud-validate)]"
        />
      )}
      <p className="text-[11px] leading-4 text-[var(--hud-muted-text)]">{withdrawText(draft)}</p>
      {changed && (
        <button
          type="button"
          data-testid="withdraw-send"
          disabled={disabled}
          onClick={() => {
            onChange(draft, retreatTo);
          }}
          className={`${caps} mt-1 w-full rounded-[6px] bg-[var(--hud-validate)] py-1 text-[11px] text-[var(--hud-validate-text)]`}
        >
          Appliquer
        </button>
      )}
      <label className="mt-2 flex items-center gap-2 text-[11px] text-[var(--hud-muted-text)]">
        Vers
        <select
          data-testid="retreat-to"
          disabled={disabled}
          value={retreatTo}
          onChange={(event) => {
            onChange(withdraw, Number(event.target.value));
          }}
          className="min-w-0 flex-1 rounded-[6px] bg-[var(--hud-button)] px-1 py-1 text-[11px] text-[var(--hud-button-text)]"
        >
          <option value={-1}>le lieu ami le plus proche</option>
          {places.map((place) => (
            <option key={place.cell} value={place.cell}>
              {place.name}
            </option>
          ))}
          {retreatTo >= 0 && !places.some((place) => place.cell === retreatTo) && (
            <option value={retreatTo}>lieu perdu (le plus proche)</option>
          )}
        </select>
      </label>
    </div>
  );
}
