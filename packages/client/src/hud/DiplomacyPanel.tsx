/**
 * Panneau de diplomatie (jalon M8, GDD § Interface : « À droite : diplomatie ») : matrice publique
 * des relations avec le compteur de trahisons, puis une ligne par joueur (propositions reçues et
 * faites, préavis, boutons de proposition et de rupture, échanges entre alliés). Les ordres partent
 * tels quels au serveur, qui les applique au début de la résolution du tour.
 */
import { gameConfig, type ClientMessage, type GameView, type PendingOrderView } from '@rip/shared';
import { useState } from 'react';
import {
  actionMessage,
  diplomacyRows,
  playingTurn,
  relationMatrix,
  RELATION_TEXTS,
  tradeQuote,
  type DiplomacyNames,
  type DiplomacyRow,
  type PactAction,
} from '../game/diplomacyView.ts';
import { caps, playerCss } from '../screens/ui.tsx';
import { TraitorBadge } from './Emoji.tsx';

const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });

const small = `${caps} rounded-[7px] px-2 py-[5px] text-[11px] disabled:cursor-not-allowed disabled:opacity-40`;
const plain = `${small} bg-[var(--hud-button)] text-[var(--hud-button-text)]`;

const RELATION_COLORS = {
  none: 'var(--hud-muted-text)',
  nonAggression: 'var(--hud-pact)',
  alliance: 'var(--hud-alliance)',
} as const;

export function DiplomacyPanel({
  view,
  pending,
  names,
  colors,
  send,
  onClose,
}: {
  view: GameView;
  pending: readonly PendingOrderView[];
  names: DiplomacyNames;
  colors: readonly number[];
  send: (message: ClientMessage) => void;
  onClose: () => void;
}) {
  const rows = diplomacyRows(view, pending, names);
  const self = view.own?.index ?? -1;
  const modifiers = view.diplomacy.modifiers;
  const graces = view.diplomacy.graces;
  return (
    <section
      aria-label="Diplomatie"
      data-testid="diplomacy-panel"
      className="pointer-events-auto absolute top-[80px] right-[28px] max-h-[calc(100vh-260px)] w-[360px] overflow-y-auto rounded-[14px] bg-[var(--hud-bar)] p-4 text-[var(--hud-text)] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
    >
      <header className="mb-3 flex items-center">
        <h2 className={`${caps} flex-1 text-[15px]`}>Diplomatie</h2>
        <button type="button" className={plain} onClick={onClose}>
          Fermer
        </button>
      </header>

      <Matrix view={view} names={names} colors={colors} />

      {view.spectator && (
        <p className="mt-3 text-[12px] text-[var(--hud-muted-text)]">
          Spectateur : tu vois tout, tu ne signes plus rien.
        </p>
      )}

      <ul className="mt-3 space-y-2">
        {rows.map((row) => (
          <PlayerRow
            key={row.id}
            row={row}
            view={view}
            name={names.player(row.index)}
            color={colors[row.index] ?? 0}
            send={send}
          />
        ))}
      </ul>

      {(modifiers.length > 0 || graces.length > 0) && (
        <div className="mt-3 space-y-1 text-[11px] leading-4 text-[var(--hud-muted-text)]">
          {modifiers.map((m) => (
            <p key={`${String(m.player)}-${m.reason}`}>
              {m.reason === 'traitor'
                ? `${names.player(m.player)} : −${percent.format(1 - m.attack)} en attaque et en défense (trahison)`
                : `${names.player(m.player)} : +${percent.format(m.defense - 1)} en défense (trahi)`}{' '}
              jusqu’au tour {m.lastTurn}.
            </p>
          ))}
          {graces.map((g) =>
            g.guest === self ? (
              <p key={`g${String(g.host)}`} className="text-[var(--hud-alert)]">
                Tes troupes doivent quitter le territoire de {names.player(g.host)} avant la fin du
                tour {g.lastTurn}.
              </p>
            ) : (
              <p key={`g${String(g.guest)}`}>
                Les troupes de {names.player(g.guest)} quittent ton territoire d’ici le tour{' '}
                {g.lastTurn}.
              </p>
            ),
          )}
        </div>
      )}
    </section>
  );
}

/** Matrice des relations : qui est en pacte avec qui, et le badge de chaque traître. */
function Matrix({
  view,
  names,
  colors,
}: {
  view: GameView;
  names: DiplomacyNames;
  colors: readonly number[];
}) {
  const grid = relationMatrix(view);
  const size = 18;
  return (
    <div data-testid="relation-matrix">
      <table className="border-separate border-spacing-[3px] text-[11px]">
        <thead>
          <tr>
            <th />
            {view.players.map((player, i) => (
              <th key={player.id} title={names.player(i)}>
                <span
                  className="inline-block h-[10px] w-[10px] rounded-[2px]"
                  style={{ background: playerCss(colors[i] ?? 0) }}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((row, i) => {
            const player = view.players[i];
            if (!player) return null;
            return (
              <tr key={player.id}>
                <th className="pr-1 text-left font-normal">
                  <span className="flex items-center gap-1">
                    <span
                      className="inline-block h-[10px] w-[10px] rounded-[2px]"
                      style={{ background: playerCss(colors[i] ?? 0) }}
                    />
                    <span
                      className={`max-w-[96px] truncate ${player.eliminatedTurn >= 0 ? 'line-through opacity-60' : ''}`}
                    >
                      {names.player(i)}
                    </span>
                    <TraitorBadge count={player.betrayals} />
                  </span>
                </th>
                {row.map((cell, j) => (
                  <td
                    key={j}
                    title={
                      i === j
                        ? ''
                        : `${names.player(i)} – ${names.player(j)} : ${RELATION_TEXTS[cell.kind]}${cell.notice ? ' (préavis)' : ''}`
                    }
                    data-relation={i === j ? 'self' : cell.kind}
                    style={{ width: size, height: size }}
                    className="rounded-[4px]"
                  >
                    {i === j ? (
                      <span className="block h-full w-full rounded-[4px] bg-[var(--hud-panel)]" />
                    ) : cell.kind === 'none' ? (
                      <span className="block h-full w-full rounded-[4px] border border-[var(--hud-button)]" />
                    ) : (
                      <span
                        className="block h-full w-full rounded-[4px]"
                        style={
                          cell.kind === 'alliance'
                            ? { background: RELATION_COLORS.alliance }
                            : {
                                border: `2px ${cell.notice ? 'dashed' : 'solid'} ${RELATION_COLORS.nonAggression}`,
                              }
                        }
                      />
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1 flex gap-3 text-[10px] text-[var(--hud-muted-text)]">
        <span>
          <span
            className="mr-1 inline-block h-[8px] w-[8px] rounded-[2px]"
            style={{ background: RELATION_COLORS.alliance }}
          />
          Alliance
        </span>
        <span>
          <span
            className="mr-1 inline-block h-[8px] w-[8px] rounded-[2px]"
            style={{ border: `2px solid ${RELATION_COLORS.nonAggression}` }}
          />
          Non-agression
        </span>
        <span>Pointillé : préavis</span>
      </p>
    </div>
  );
}

function PlayerRow({
  row,
  view,
  name,
  color,
  send,
}: {
  row: DiplomacyRow;
  view: GameView;
  name: string;
  color: number;
  send: (message: ClientMessage) => void;
}) {
  const [trading, setTrading] = useState(false);
  /** Action dangereuse (trahison) en attente de confirmation. */
  const [confirming, setConfirming] = useState<PactAction | null>(null);
  const turn = playingTurn(view);
  return (
    <li
      className="rounded-[10px] bg-[var(--hud-panel)] px-3 py-2"
      data-testid={`diplomacy-${row.id}`}
      data-relation={row.relation}
    >
      <p className="flex items-center gap-2 text-[13px]">
        <span
          className="inline-block h-[12px] w-[12px] rounded-[3px]"
          style={{ background: playerCss(color) }}
        />
        <span className={`flex-1 truncate ${row.eliminated ? 'line-through opacity-60' : ''}`}>
          {name}
        </span>
        <TraitorBadge count={row.betrayals} />
        <span
          className={`${caps} text-[10px]`}
          style={{ color: RELATION_COLORS[row.relation] }}
          data-testid="relation"
        >
          {row.eliminated ? 'Éliminé' : RELATION_TEXTS[row.relation]}
        </span>
      </p>
      {row.lastStand >= 0 && (
        <p className="mt-1 text-[11px] text-[var(--hud-alert)]">
          Dernier souffle : {row.lastStand} tour{row.lastStand > 1 ? 's' : ''}.
        </p>
      )}
      {row.noticeLastTurn !== null && (
        <p className="mt-1 text-[11px] text-[var(--hud-alert)]">
          PNA dénoncé : paix jusqu’à la fin du tour {row.noticeLastTurn}.
        </p>
      )}
      {row.incoming && (
        <div
          className="mt-2 rounded-[8px] border border-[var(--hud-alert)] px-2 py-2"
          data-testid="incoming"
        >
          <p className="text-[12px]">
            {name} te propose {row.incoming.kind === 'alliance' ? 'une alliance' : 'un PNA'}{' '}
            <span className="text-[var(--hud-muted-text)]">
              (réponse avant la fin du tour {row.incoming.lastTurn})
            </span>
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className={`${small} flex-1 bg-[var(--hud-validate)] text-[var(--hud-validate-text)]`}
              data-testid="accept"
              disabled={view.spectator || row.queued !== null}
              onClick={() => {
                send({ type: 'answerPact', from: row.id, accept: true });
              }}
            >
              Accepter
            </button>
            <button
              type="button"
              className={`${plain} flex-1`}
              data-testid="refuse"
              disabled={view.spectator || row.queued !== null}
              onClick={() => {
                send({ type: 'answerPact', from: row.id, accept: false });
              }}
            >
              Refuser
            </button>
          </div>
        </div>
      )}
      {row.outgoing && (
        <p className="mt-1 text-[11px] text-[var(--hud-muted-text)]" data-testid="outgoing">
          Ta proposition {row.outgoing.kind === 'alliance' ? 'd’alliance' : 'de PNA'} attend sa
          réponse (jusqu’au tour {row.outgoing.lastTurn}).
        </p>
      )}
      {row.queued && (
        <p className="mt-1 text-[11px] text-[var(--hud-text)]" data-testid="queued">
          {row.queued} : effet à la fin du tour {turn}.
        </p>
      )}
      {confirming && (
        <div
          className="mt-2 rounded-[8px] border border-[var(--menu-danger)] px-2 py-2"
          data-testid="betray-confirm"
        >
          <p className="text-[12px]">
            Trahir {name} ? {confirming.hint}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className={`${small} flex-1 bg-[var(--menu-danger)] text-[var(--hud-validate-text)]`}
              data-testid="betray-confirm-yes"
              onClick={() => {
                send(actionMessage(confirming.id, row.id));
                setConfirming(null);
              }}
            >
              Trahir
            </button>
            <button
              type="button"
              className={`${plain} flex-1`}
              onClick={() => {
                setConfirming(null);
              }}
            >
              Renoncer
            </button>
          </div>
        </div>
      )}
      {row.actions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-[6px]">
          {row.actions.map((action) => (
            <button
              key={action.id}
              type="button"
              data-testid={action.id}
              disabled={action.blocked !== null}
              title={action.blocked ?? action.hint}
              onClick={() => {
                if (action.danger) setConfirming(action);
                else send(actionMessage(action.id, row.id));
              }}
              className={
                action.danger
                  ? `${small} bg-[var(--menu-danger)] text-[var(--hud-validate-text)]`
                  : plain
              }
            >
              {action.label}
            </button>
          ))}
          {row.canTrade && (
            <button
              type="button"
              className={plain}
              data-testid="trade-open"
              aria-expanded={trading}
              onClick={() => {
                setTrading((open) => !open);
              }}
            >
              Envoyer…
            </button>
          )}
        </div>
      )}
      {row.canTrade && trading && view.diplomacy.allowance && (
        <TradeForm
          allowance={view.diplomacy.allowance}
          onSend={(money, troops) => {
            send({ type: 'trade', to: row.id, money, troops });
            setTrading(false);
          }}
        />
      )}
    </li>
  );
}

/** Envoi d'Argent et de troupes à un allié : plafonds du tour, frais affichés. */
function TradeForm({
  allowance,
  onSend,
}: {
  allowance: { readonly money: number; readonly troops: number };
  onSend: (money: number, troops: number) => void;
}) {
  const [money, setMoney] = useState(0);
  const [troops, setTroops] = useState(0);
  const quote = tradeQuote(money, troops);
  const { transfers } = gameConfig.diplomacy;
  const maxMoney = Math.floor(allowance.money);
  const maxTroops = Math.floor(allowance.troops);
  return (
    <div className="mt-2 space-y-2 text-[11px]" data-testid="trade-form">
      <label className="block">
        <span className="flex">
          <span className="flex-1">Argent (frais {percent.format(transfers.money.fee)})</span>
          <span className="tabular-nums">
            {whole.format(money)} / {whole.format(maxMoney)}
          </span>
        </span>
        <input
          type="range"
          min={0}
          max={maxMoney}
          value={money}
          disabled={maxMoney <= 0}
          onChange={(e) => {
            setMoney(Number(e.target.value));
          }}
          className="w-full accent-[var(--hud-gauge-fill)]"
          data-testid="trade-money"
        />
      </label>
      <label className="block">
        <span className="flex">
          <span className="flex-1">Troupes (frais {percent.format(transfers.troops.fee)})</span>
          <span className="tabular-nums">
            {whole.format(troops)} / {whole.format(maxTroops)}
          </span>
        </span>
        <input
          type="range"
          min={0}
          max={maxTroops}
          value={troops}
          disabled={maxTroops <= 0}
          onChange={(e) => {
            setTroops(Number(e.target.value));
          }}
          className="w-full accent-[var(--hud-gauge-fill)]"
          data-testid="trade-troops"
        />
      </label>
      <p className="text-[var(--hud-muted-text)]">
        Il recevra {whole.format(quote.receivedMoney)} Argent et{' '}
        {whole.format(quote.receivedTroops)} troupes à la fin du tour.
      </p>
      <button
        type="button"
        disabled={money <= 0 && troops <= 0}
        className={`${small} w-full bg-[var(--hud-validate)] text-[var(--hud-validate-text)]`}
        data-testid="trade-send"
        onClick={() => {
          onSend(money, troops);
        }}
      >
        Envoyer
      </button>
    </div>
  );
}
