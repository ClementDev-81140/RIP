/** Partie solo (jalon M9) : mode, puis 1 à 7 bots, chacun avec sa personnalité et sa difficulté. */
import {
  BOT_DIFFICULTIES,
  BOT_PERSONALITIES,
  type BotProfile,
  type ClientMessage,
  type GameMode,
} from '@rip/shared';
import { useState } from 'react';
import {
  DEFAULT_BOTS,
  DIFFICULTY_NAMES,
  MAX_BOTS,
  PERSONALITY_HINTS,
  PERSONALITY_NAMES,
  nextBot,
} from '../game/asyncView.ts';
import { Button, MODE_HINTS, MODE_OPTIONS, Panel, Segmented, Title, caps } from './ui.tsx';

const select =
  'min-w-0 rounded-[8px] border border-[var(--menu-field-border)] bg-[var(--menu-field)] px-2 py-2 text-[14px] text-[var(--hud-text)]';

export function SoloSetup({
  name,
  ready,
  send,
  onBack,
}: {
  name: string;
  /** Connecté et nom saisi. */
  ready: boolean;
  send: (message: ClientMessage) => void;
  onBack: () => void;
}) {
  const [mode, setMode] = useState<GameMode>('realtime');
  const [bots, setBots] = useState<readonly BotProfile[]>(DEFAULT_BOTS);
  const update = (index: number, change: Partial<BotProfile>) => {
    setBots((list) => list.map((bot, i) => (i === index ? { ...bot, ...change } : bot)));
  };

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[var(--menu-backdrop)] p-4">
      <Panel label="Partie solo" className="max-h-full w-[520px] max-w-full overflow-y-auto">
        <Title>Partie solo</Title>
        <p className="-mt-2 mb-4 text-[13px] text-[var(--hud-muted-text)]">
          Toi contre des bots, signalés comme tels. Ils ne voient que ce que leur joueur voit.
        </p>

        <p className={`${caps} mb-1 text-[12px] text-[var(--hud-muted-text)]`}>Mode</p>
        <Segmented
          label="Mode"
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
          testId="solo-mode"
        />
        <p className="mt-2 mb-5 text-[13px] leading-5 text-[var(--hud-button-text)]">
          {MODE_HINTS[mode]}
        </p>

        <p className={`${caps} mb-2 text-[12px] text-[var(--hud-muted-text)]`}>
          Adversaires ({bots.length} / {MAX_BOTS})
        </p>
        <ul className="mb-3 space-y-2" data-testid="solo-bots">
          {bots.map((bot, i) => (
            <li key={i} className="rounded-[9px] bg-[var(--hud-button)] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className={`${caps} w-[46px] text-[11px] text-[var(--hud-muted-text)]`}>
                  Bot {i + 1}
                </span>
                <select
                  aria-label={`Personnalité du bot ${String(i + 1)}`}
                  data-testid={`solo-personality-${String(i)}`}
                  className={`${select} flex-1`}
                  value={bot.personality}
                  onChange={(event) => {
                    update(i, { personality: event.target.value as BotProfile['personality'] });
                  }}
                >
                  {BOT_PERSONALITIES.map((p) => (
                    <option key={p} value={p}>
                      {PERSONALITY_NAMES[p]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`Difficulté du bot ${String(i + 1)}`}
                  data-testid={`solo-difficulty-${String(i)}`}
                  className={select}
                  value={bot.difficulty}
                  onChange={(event) => {
                    update(i, { difficulty: event.target.value as BotProfile['difficulty'] });
                  }}
                >
                  {BOT_DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>
                      {DIFFICULTY_NAMES[d]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label={`Retirer le bot ${String(i + 1)}`}
                  disabled={bots.length <= 1}
                  className="px-2 text-[18px] text-[var(--hud-muted-text)] disabled:opacity-30"
                  onClick={() => {
                    setBots((list) => list.filter((_, j) => j !== i));
                  }}
                >
                  ×
                </button>
              </div>
              <p className="mt-1 text-[12px] leading-4 text-[var(--hud-muted-text)]">
                {PERSONALITY_HINTS[bot.personality]}
              </p>
            </li>
          ))}
        </ul>
        <Button
          className="w-full"
          disabled={bots.length >= MAX_BOTS}
          data-testid="solo-add"
          onClick={() => {
            setBots((list) => [...list, nextBot(list)]);
          }}
        >
          Ajouter un bot
        </Button>
        <p className="mt-2 text-[12px] leading-4 text-[var(--hud-muted-text)]">
          La difficulté règle leur jeu militaire (troupes, attaques, replis), pas leur diplomatie.
        </p>

        <div className="mt-5 flex gap-3">
          <Button onClick={onBack}>Retour</Button>
          <Button
            primary
            className="flex-1"
            disabled={!ready}
            data-testid="solo-start"
            onClick={() => {
              send({ type: 'createSolo', name, mode, bots });
            }}
          >
            Lancer la partie
          </Button>
        </div>
      </Panel>
    </div>
  );
}
