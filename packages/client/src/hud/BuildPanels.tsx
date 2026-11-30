/**
 * Panneaux de construction (jalon M7, GDD § Bâtiments lourds, § Structures légères) : menu des
 * bâtiments lourds (coût du prochain exemplaire, durée, effet ; puis clic sur une cellule en
 * surbrillance), fiche d'un de ses bâtiments ou d'une de ses structures (améliorer, relever,
 * raser, annuler), outils du génie dans la fiche d'un bataillon (structures, pont, démolir).
 * Aucune règle ici : le serveur valide chaque ordre et renvoie la raison d'un refus.
 */
import type {
  ClientMessage,
  GameView,
  HeavyBuildingType,
  LightStructureType,
  OwnBattalionView,
} from '@rip/shared';
import {
  cellCoord,
  HEAVY_NAMES,
  heavyActions,
  heavyStatus,
  LIGHT_NAMES,
  lightOptions,
  lightStatus,
  ownWorkAt,
  type BuildOption,
} from '../game/buildingView.ts';
import { caps } from '../screens/ui.tsx';

const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

const panel =
  'pointer-events-auto rounded-[14px] bg-[var(--hud-bar)] p-4 text-[var(--hud-text)] shadow-[3px_5px_0_rgba(15,14,14,0.47)]';
const smallButton =
  'rounded-[6px] bg-[var(--hud-button)] px-2 py-1 text-[11px] text-[var(--hud-button-text)] disabled:opacity-40';

const turnsText = (turns: number) => `${String(turns)} tour${turns > 1 ? 's' : ''}`;

/** Une ligne de menu : nom, effet, coût et durée ; grisée avec sa raison si impossible. */
function OptionRow<T extends string>({
  option,
  active,
  onPick,
  testId,
}: {
  option: BuildOption<T>;
  active: boolean;
  onPick: () => void;
  testId: string;
}) {
  return (
    <li>
      <button
        type="button"
        data-testid={testId}
        aria-pressed={active}
        disabled={option.problem !== null}
        title={option.problem ?? option.effect}
        onClick={onPick}
        className={`w-full rounded-[8px] px-2 py-[5px] text-left disabled:opacity-40 ${
          active
            ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
            : 'hover:bg-[var(--hud-button)]'
        }`}
      >
        <span className="flex items-baseline text-[13px]">
          <span className="flex-1">{option.name}</span>
          <span className="tabular-nums text-[12px]">
            {decimal.format(option.cost)} A · {option.turns > 0 ? turnsText(option.turns) : '—'}
          </span>
        </span>
        <span
          className={`block text-[11px] leading-4 ${
            active ? 'text-[var(--hud-validate-text)]' : 'text-[var(--hud-muted-text)]'
          }`}
        >
          {option.problem ?? option.effect}
        </span>
      </button>
    </li>
  );
}

/** Menu des bâtiments lourds : choisir un type, puis cliquer une cellule en surbrillance. */
export function BuildMenu({
  options,
  chosen,
  onChoose,
  onClose,
}: {
  options: readonly BuildOption<HeavyBuildingType>[];
  chosen: HeavyBuildingType | null;
  onChoose: (type: HeavyBuildingType | null) => void;
  onClose: () => void;
}) {
  return (
    <section
      aria-label="Construction"
      data-testid="build-menu"
      className={`${panel} absolute top-[80px] right-[28px] w-[340px]`}
    >
      <header className="mb-2 flex items-baseline">
        <h2 className={`${caps} flex-1 text-[15px]`}>Bâtir</h2>
        <button
          type="button"
          aria-label="Fermer"
          onClick={onClose}
          className="text-[16px] text-[var(--hud-muted-text)]"
        >
          ×
        </button>
      </header>
      <ul className="space-y-[2px]">
        {options.map((option) => (
          <OptionRow
            key={option.type}
            option={option}
            active={chosen === option.type}
            testId={`build-${option.type}`}
            onPick={() => {
              onChoose(chosen === option.type ? null : option.type);
            }}
          />
        ))}
      </ul>
      <p
        className="mt-2 text-[11px] leading-4 text-[var(--hud-muted-text)]"
        data-testid="build-hint"
      >
        {chosen === null
          ? 'Choisis un bâtiment. Chaque exemplaire du même type coûte 1,5 fois le précédent.'
          : `Clique une cellule en surbrillance pour lancer : ${HEAVY_NAMES[chosen]}. Échap annule.`}
      </p>
    </section>
  );
}

/** Fiche d'un de ses bâtiments ou d'une de ses structures. */
export function WorkPanel({
  view,
  cell,
  width,
  send,
  onClose,
}: {
  view: GameView;
  cell: number;
  width: number;
  send: (message: ClientMessage) => void;
  onClose: () => void;
}) {
  const work = ownWorkAt(view, cell);
  if (!work) return null;
  const at = cellCoord(cell, width);
  const limits = view.own?.limits;
  const razesFull = limits ? limits.razes >= limits.maxRazes : true;
  let title: string;
  let status: string;
  const buttons: { label: string; testId: string; message: ClientMessage; off?: boolean }[] = [];
  if (work.kind === 'heavy') {
    const { building } = work;
    title = HEAVY_NAMES[building.type];
    status = heavyStatus(building);
    const actions = heavyActions(view, building);
    if (actions.upgrade) {
      buttons.push({
        label: `Améliorer (${decimal.format(actions.upgrade.cost)} A, ${turnsText(actions.upgrade.turns)})`,
        testId: 'work-upgrade',
        message: { type: 'build', building: building.type, at },
        off: (view.own?.money ?? 0) < actions.upgrade.cost,
      });
    }
    if (actions.rebuild) {
      buttons.push({
        label: `Relever (${decimal.format(actions.rebuild.cost)} A, ${turnsText(actions.rebuild.turns)})`,
        testId: 'work-rebuild',
        message: { type: 'build', building: building.type, at },
        off: (view.own?.money ?? 0) < actions.rebuild.cost,
      });
    }
    if (actions.cancel === 'site') {
      buttons.push({
        label: `Annuler le chantier (rend ${decimal.format(actions.refund)} A)`,
        testId: 'work-cancel',
        message: { type: 'cancel', at },
      });
    } else if (actions.cancel === 'raze') {
      buttons.push({
        label: 'Arrêter la démolition',
        testId: 'work-cancel',
        message: { type: 'cancel', at },
      });
    }
    if (building.level > 0 && !building.ruined && building.razing < 0) {
      buttons.push({
        label: 'Raser (un niveau tous les 2 tours)',
        testId: 'work-raze',
        message: { type: 'demolish', at },
        off: !actions.raze,
      });
    }
  } else {
    const { structure } = work;
    title = LIGHT_NAMES[structure.type];
    status = lightStatus(structure);
    if (structure.progress < 1) {
      buttons.push({
        label: 'Abandonner le chantier',
        testId: 'work-cancel',
        message: { type: 'cancel', at },
      });
    } else if (structure.razing >= 0) {
      buttons.push({
        label: 'Arrêter la démolition',
        testId: 'work-cancel',
        message: { type: 'cancel', at },
      });
    } else {
      buttons.push({
        label: 'Raser',
        testId: 'work-raze',
        message: { type: 'demolish', at },
        off: razesFull,
      });
    }
  }
  return (
    <section
      aria-label={title}
      data-testid="work-panel"
      className={`${panel} absolute top-[80px] right-[28px] w-[260px]`}
    >
      <header className="mb-1 flex items-baseline">
        <h2 className={`${caps} flex-1 text-[15px]`}>{title}</h2>
        <button
          type="button"
          aria-label="Fermer"
          onClick={onClose}
          className="text-[16px] text-[var(--hud-muted-text)]"
        >
          ×
        </button>
      </header>
      <p className="text-[12px] text-[var(--hud-muted-text)]" data-testid="work-status">
        {status}
      </p>
      <div className="mt-3 flex flex-col gap-1">
        {buttons.map((button) => (
          <button
            key={button.testId}
            type="button"
            data-testid={button.testId}
            disabled={button.off === true}
            onClick={() => {
              send(button.message);
            }}
            className={`${smallButton} text-left`}
          >
            {button.label}
          </button>
        ))}
      </div>
      {limits && (
        <p className="mt-2 text-[11px] text-[var(--hud-muted-text)]">
          Démolitions en cours {limits.razes} / {limits.maxRazes}
        </p>
      )}
    </section>
  );
}

/** Mode de la carte pendant qu'un bataillon attend une cible (rive d'un pont, démolition). */
export type BattalionTool = 'bridge' | 'demolish' | null;

/** Outils de génie et de démolition, dans la fiche du bataillon. */
export function EngineerTools({
  view,
  battalion,
  tool,
  bridgeTargets,
  onBuildHere,
  onTool,
  onStopDemolish,
}: {
  view: GameView;
  battalion: OwnBattalionView;
  tool: BattalionTool;
  /** Rives d'où lancer un pont depuis sa cellule. */
  bridgeTargets: number;
  onBuildHere: (structure: Exclude<LightStructureType, 'bridge'>) => void;
  onTool: (tool: BattalionTool) => void;
  onStopDemolish: () => void;
}) {
  const options = lightOptions(view, battalion);
  const engineers = battalion.men.engineers > 0;
  return (
    <div data-testid="engineer-tools">
      {engineers && (
        <>
          <h3 className={`${caps} mt-3 mb-1 text-[11px] text-[var(--hud-muted-text)]`}>Génie</h3>
          <ul className="space-y-[2px]">
            {options.map((option) => {
              const isBridge = option.type === 'bridge';
              const problem =
                option.problem ??
                (isBridge && bridgeTargets === 0 ? 'Pas de rivière à franchir à côté.' : null);
              return (
                <OptionRow
                  key={option.type}
                  option={{ ...option, problem }}
                  active={isBridge && tool === 'bridge'}
                  testId={`light-${option.type}`}
                  onPick={() => {
                    if (option.type === 'bridge') onTool(tool === 'bridge' ? null : 'bridge');
                    else onBuildHere(option.type);
                  }}
                />
              );
            })}
          </ul>
        </>
      )}
      <div className="mt-2 flex gap-1">
        <button
          type="button"
          data-testid="battalion-demolish"
          aria-pressed={tool === 'demolish'}
          disabled={battalion.routed}
          onClick={() => {
            onTool(tool === 'demolish' ? null : 'demolish');
          }}
          className={`${smallButton} ${tool === 'demolish' ? '!bg-[var(--hud-validate)] !text-[var(--hud-validate-text)]' : ''}`}
        >
          Démolir…
        </button>
        {battalion.demolishTarget >= 0 && (
          <button
            type="button"
            data-testid="battalion-stop-demolish"
            onClick={onStopDemolish}
            className={smallButton}
          >
            Arrêter de démolir
          </button>
        )}
      </div>
      {tool !== null && (
        <p className="mt-1 text-[11px] leading-4 text-[var(--hud-validate)]">
          {tool === 'bridge'
            ? 'Clique la rive marquée d’un anneau pour lancer le pont.'
            : 'Clique la structure ou le bâtiment à démolir ; le bataillon s’y rend.'}
        </p>
      )}
      {battalion.demolishTarget >= 0 && tool === null && (
        <p className="mt-1 text-[11px] text-[var(--hud-muted-text)]">
          Démolition en cours : la cible est marquée d’un anneau.
        </p>
      )}
    </div>
  );
}
