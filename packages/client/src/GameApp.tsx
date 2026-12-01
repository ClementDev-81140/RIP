/**
 * Client de jeu (jalons M4 et M5) : la carte reste montée d'un bout à l'autre, les écrans de
 * salon passent par-dessus. Accueil → salle d'attente → placement secret des QG → partie →
 * classement. En partie : poussées, recrutement, sélection et déplacement des bataillons,
 * brouillard ; le dernier tour résolu est rejoué micro-tick par micro-tick pendant le tour.
 */
import {
  decodeRuns,
  gameConfig,
  prepareMap,
  victoryThreshold,
  visibleCells,
  type CellCoord,
  type ClientMessage,
  type GameMap,
  type GameView,
  type HeavyBuildingType,
  type PhraseId,
  type Posture,
  type SimMap,
} from '@rip/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  battalionAt,
  battalionBlocks,
  battalionRoutes,
  menByType,
  ownViewers,
  playbackTick,
  updateGhosts,
  type Ghost,
} from './game/battalionScene.ts';
import {
  chargeWarningText,
  combatLines,
  combatMarkers,
  entrenchedTargets,
  lossReplays,
  ownPlaces,
} from './game/combatView.ts';
import {
  bridgeTargets,
  buildableCells,
  buildingSprites,
  heavyOptions,
  ownWorkAt,
  recruitCamps,
  riverHorizontalAt,
  structureLines,
} from './game/buildingView.ts';
import {
  logLines,
  personalBanner,
  turnAlerts,
  victoryProgress,
  type DiplomacyNames,
} from './game/diplomacyView.ts';
import {
  botLabel,
  pendingLines,
  replayLengthMs,
  turnClock,
  turnNotice,
  whenText,
} from './game/asyncView.ts';
import { playerColors, sceneMarkers, sceneOwners } from './game/sceneData.ts';
import { BattalionDetail, BattalionList, RecruitPanel } from './hud/BattalionPanels.tsx';
import { BuildMenu, EngineerTools, WorkPanel, type BattalionTool } from './hud/BuildPanels.tsx';
import { CombatLog } from './hud/CombatLog.tsx';
import { DiplomacyPanel } from './hud/DiplomacyPanel.tsx';
import { TraitorBadge } from './hud/Emoji.tsx';
import { Hud } from './hud/Hud.tsx';
import { ChatFeed, MessageWheel } from './hud/MessageWheel.tsx';
import { AlertBanner, PublicLog } from './hud/PublicLog.tsx';
import { playClick, playSound } from './audio/sounds.ts';
import { turnSound } from './game/soundCues.ts';
import { roomFromUrl } from './net/session.ts';
import { textScale, useSettings } from './settings.ts';
import { SettingsPanel } from './screens/SettingsPanel.tsx';
import {
  notificationsSupported,
  notificationsWanted,
  setNotificationsWanted,
} from './net/notify.ts';
import { useRoomClient, useSecondsLeft, type RoomClient } from './net/useRoomClient.ts';
import { NO_MARKERS } from './scene/markers.ts';
import { MapScene } from './scene/MapScene.ts';
import { EndScreen } from './screens/EndScreen.tsx';
import { MapCredits } from './screens/MapCredits.tsx';
import { Home } from './screens/Home.tsx';
import { Lobby } from './screens/Lobby.tsx';
import { Placement } from './screens/Placement.tsx';
import { Button, Panel, Swatch, caps, playerCss } from './screens/ui.tsx';
import { hudCssVariables, theme } from './theme.ts';
import { HOME_MAP, MAP_BUNDLES, keyPlaceName } from './maps.ts';

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });
const sharePercent = new Intl.NumberFormat('fr-FR', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const SHARES = gameConfig.expansion.commitmentShares;
const MAX_WAYPOINTS = gameConfig.battalions.movement.maxWaypoints;
/** Rafraîchissement des bataillons et du brouillard pendant la lecture du tour. */
const PLAYBACK_FRAME_MS = 100;
/** Un clic à moins de cette distance (cellules) du centre d'un de ses bataillons le sélectionne. */
const SELECT_RADIUS_CELLS = 1.5;
/** Les fantômes (dernières positions connues) s'effacent après ce nombre de tours. */
const GHOST_TURNS = 3;
/** Durée d'affichage d'un ping sur la carte (millisecondes). */
const PING_MS = theme.pings.lifetimeSeconds * 1000;

/**
 * Outils liés à la carte du salon (jalon M10-bis) : carte de simulation (altitude pour la vision),
 * préparée une fois à la demande, et noms des lieux.
 */
function mapTools(map: GameMap) {
  let prepared: SimMap | null = null;
  const simMap = (): SimMap => (prepared ??= prepareMap(map));
  /** Nom de chaque lieu de la carte, par cellule. */
  const names = new Map(
    map.places.map((place) => [place.cell.y * map.width + place.cell.x, place.name]),
  );
  const placeName = (cell: number) =>
    names.get(cell) ?? `(${String(cell % map.width)}, ${String(Math.floor(cell / map.width))})`;
  /** Nom d'un camp : le lieu le plus proche (« camp près de Vaour »). */
  const campName = (cell: number) => {
    const x = cell % map.width;
    const y = Math.floor(cell / map.width);
    let best: string | null = null;
    let distance = Infinity;
    for (const place of map.places) {
      const d = Math.hypot(place.cell.x - x, place.cell.y - y);
      if (d < distance) {
        distance = d;
        best = place.name;
      }
    }
    return best === null ? placeName(cell) : `près de ${best}`;
  };
  return { simMap, placeName, campName };
}

/** Ordres de partie et validation du placement : son de validation (jalon M10). */
const VALIDATED = new Set<ClientMessage['type']>([
  'expand',
  'recruit',
  'build',
  'buildLight',
  'demolish',
  'move',
  'split',
  'merge',
  'setPosture',
  'setWithdraw',
  'placeHq',
  'setReady',
  'proposePact',
  'answerPact',
  'breakPact',
  'trade',
]);

export function GameApp() {
  const client = useRoomClient();
  const { room, game } = client;
  // Carte du salon (jalon M10-bis) ; à l'accueil, celle du GDD. La scène est remontée au changement.
  const { map, buildings } = MAP_BUNDLES[room?.map ?? HOME_MAP];
  const { simMap, placeName, campName } = useMemo(() => mapTools(map), [map]);
  const settings = useSettings();
  const send = (message: ClientMessage) => {
    if (VALIDATED.has(message.type)) playSound('validate');
    client.send(message);
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<MapScene | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [share, setShare] = useState<number>(SHARES[1]);
  const [menuOpen, setMenuOpen] = useState(false);
  const invitedRoom = useMemo(roomFromUrl, []);
  const phase = room?.phase ?? null;

  const [selected, setSelected] = useState<number | null>(null);
  const [waypoints, setWaypoints] = useState<readonly CellCoord[]>([]);
  const [recruitOpen, setRecruitOpen] = useState(false);
  /** Posture à l'arrivée du prochain déplacement du bataillon choisi (`null` : la garder). */
  const [arrivalPosture, setArrivalPosture] = useState<Posture | null>(null);
  /** Ordre de charge retenu le temps que le joueur confirme (cible retranchée en vue). */
  const [chargeWarning, setChargeWarning] = useState<{
    readonly message: ClientMessage;
    readonly count: number;
  } | null>(null);
  const blocksRef = useRef<ReturnType<typeof battalionBlocks>>([]);
  /** Menu des bâtiments lourds, et le type choisi en attente d'une cellule (jalon M7). */
  const [buildOpen, setBuildOpen] = useState(false);
  const [buildType, setBuildType] = useState<HeavyBuildingType | null>(null);
  /** Outil du bataillon choisi en attente d'une cible (rive d'un pont, démolition). */
  const [tool, setTool] = useState<BattalionTool>(null);
  /** Cellule d'un de ses bâtiments ou d'une de ses structures dont la fiche est ouverte. */
  const [workCell, setWorkCell] = useState<number | null>(null);
  /** Panneau de diplomatie et roue de messages (jalon M8). */
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);
  /** Ping en attente d'un clic sur la carte : sa phrase, `null` sans phrase, `undefined` sinon. */
  const [pingMode, setPingMode] = useState<PhraseId | null | undefined>(undefined);

  const select = (id: number | null) => {
    setSelected(id);
    setWaypoints([]);
    setArrivalPosture(null);
    setChargeWarning(null);
    setTool(null);
    if (id !== null) {
      setWorkCell(null);
      setBuildOpen(false);
      setBuildType(null);
      setDiplomacyOpen(false);
    }
  };

  /**
   * Envoie un ordre, sauf s'il mène une charge contre un ennemi vu et retranché près de `cell` :
   * le joueur doit alors confirmer (GDD § Combat : une charge contre un retranché échoue).
   */
  const sendOrder = (message: ClientMessage, posture: Posture | null, cell: number) => {
    const targets = entrenchedTargets(game?.view.seen ?? [], cell, posture, map.width);
    if (targets.length > 0) {
      setChargeWarning({ message, count: targets.length });
      return;
    }
    send(message);
  };

  // Clic sur la carte : dernière version des données, sans remonter la scène.
  const clickRef = useRef<
    (cell: CellCoord, modifiers: { readonly shift: boolean; readonly alt: boolean }) => void
  >(() => undefined);
  clickRef.current = (cell, { shift, alt }) => {
    if (phase === 'placement') send({ type: 'placeHq', cell });
    if (phase !== 'playing' || !game?.view.own || game.view.spectator) return;
    // Ping (jalon M8) : mode choisi dans la roue, ou Alt + clic.
    if (pingMode !== undefined || alt) {
      send({ type: 'ping', cell, phrase: pingMode ?? null });
      setPingMode(undefined);
      return;
    }
    const index = cell.y * map.width + cell.x;
    if (buildOpen && buildType !== null) {
      send({ type: 'build', building: buildType, at: cell });
      setBuildType(null);
      return;
    }
    const toolOf = game.view.battalions.find((b) => b.id === selected);
    if (toolOf && tool === 'bridge') {
      send({ type: 'buildLight', battalion: toolOf.id, structure: 'bridge', at: cell });
      setTool(null);
      return;
    }
    if (toolOf && tool === 'demolish') {
      send({ type: 'demolish', at: cell, battalion: toolOf.id });
      const dx = Math.abs((toolOf.cell % map.width) - cell.x);
      const dy = Math.abs(Math.floor(toolOf.cell / map.width) - cell.y);
      // Le bataillon frappe depuis une cellule voisine : il s'y rend s'il est plus loin.
      if (Math.max(dx, dy) > 1) {
        send({ type: 'move', battalion: toolOf.id, destination: cell, waypoints: [] });
      }
      setTool(null);
      return;
    }
    const hit = battalionAt(blocksRef.current, cell, SELECT_RADIUS_CELLS);
    if (hit !== null && hit !== selected && !shift) {
      select(hit);
      return;
    }
    if (selected === null) {
      if (ownWorkAt(game.view, index)) {
        setWorkCell(index);
        setDiplomacyOpen(false);
        return;
      }
      setWorkCell(null);
      send({ type: 'expand', target: cell, share });
      return;
    }
    const battalion = game.view.battalions.find((b) => b.id === selected);
    if (battalion?.routed) return;
    if (shift) {
      if (waypoints.length < MAX_WAYPOINTS) setWaypoints([...waypoints, cell]);
      return;
    }
    sendOrder(
      {
        type: 'move',
        battalion: selected,
        destination: cell,
        waypoints: [...waypoints],
        ...(arrivalPosture === null ? {} : { arrivalPosture }),
      },
      arrivalPosture ?? battalion?.posture ?? null,
      cell.y * map.width + cell.x,
    );
    setWaypoints([]);
  };

  // Échap : désélectionne et efface les points de passage.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelected(null);
        setWaypoints([]);
        setRecruitOpen(false);
        setArrivalPosture(null);
        setChargeWarning(null);
        setBuildOpen(false);
        setBuildType(null);
        setTool(null);
        setWorkCell(null);
        setDiplomacyOpen(false);
        setWheelOpen(false);
        setPingMode(undefined);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Le bataillon sélectionné a disparu (fusion, autre partie) : plus de sélection.
  const ownBattalions = game?.view.battalions;
  useEffect(() => {
    if (selected !== null && !ownBattalions?.some((b) => b.id === selected)) {
      setSelected(null);
      setWaypoints([]);
      setChargeWarning(null);
    }
  }, [ownBattalions, selected]);

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const scene = new MapScene();
    let cancelled = false;
    void scene.mount(element, { map, buildings, initialView: 'strategic' }).then(() => {
      if (cancelled) return;
      scene.onCellClick = (cell, modifiers) => {
        clickRef.current(cell, modifiers);
      };
      sceneRef.current = scene;
      element.dataset.ready = 'true';
      setSceneReady(true);
    });
    element.dataset.map = map.meta.name;
    return () => {
      cancelled = true;
      delete element.dataset.ready;
      sceneRef.current = null;
      setSceneReady(false);
      scene.destroy();
    };
  }, [map, buildings]);

  // Réglages d'affichage (jalon M10) : motifs daltoniens, caméra inclinée, taille des noms.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!sceneReady || !scene) return;
    scene.setPatterns(settings.patterns);
    scene.setTilt(settings.tilt);
    scene.setTextScale(textScale(settings));
  }, [sceneReady, settings]);

  // Sons de tour (jalon M10) : victoire, contact ou début de tour, un seul par tour.
  const heardView = useRef<GameView | null>(null);
  useEffect(() => {
    const current = game?.view ?? null;
    if (current === null) {
      heardView.current = null;
      return;
    }
    const sound = turnSound(heardView.current, current);
    heardView.current = current;
    if (sound) playSound(sound);
  }, [game?.view]);

  // Vue d'ensemble pour choisir son QG.
  useEffect(() => {
    if (sceneReady && phase === 'placement') sceneRef.current?.resetView('strategic', map);
  }, [sceneReady, phase]);

  const colors = useMemo(() => (game && room ? playerColors(game.view, room) : []), [game, room]);
  const owners = useMemo(
    () => (game ? sceneOwners(game.view, colors, map.width * map.height) : null),
    [game, colors, map],
  );

  useEffect(() => {
    if (sceneReady) sceneRef.current?.setOwners(owners);
  }, [sceneReady, owners]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!sceneReady || !scene) return;
    if (phase === 'placement') {
      scene.setMarkers({ ...NO_MARKERS, candidate: client.yourHq });
    } else if (game && owners) {
      scene.setMarkers(sceneMarkers(game.view, colors, owners, map.width, game.pending));
    } else {
      scene.setMarkers(NO_MARKERS);
    }
  }, [sceneReady, phase, client.yourHq, game, owners, colors]);

  // Propriétaires bruts (indice de joueur + 1) : garnisons qui voient, pour le brouillard.
  const rawOwners = useMemo(
    () => (game ? decodeRuns(game.view.ownerRuns, map.width * map.height) : null),
    [game, map],
  );

  // Repères de combat du dernier tour (mêlées, sièges).
  useEffect(() => {
    const scene = sceneRef.current;
    if (!sceneReady || !scene) return;
    scene.setCombatMarkers(game && phase === 'playing' ? combatMarkers(game.view, map.width) : []);
  }, [sceneReady, game, phase]);

  // Bâtiments, structures, chantiers et ponts détruits (jalon M7).
  useEffect(() => {
    const scene = sceneRef.current;
    if (!sceneReady || !scene) return;
    if (!game || phase === 'placement' || phase === 'lobby') {
      scene.setWorks({ heavy: [], light: [], pendingHeavy: [], pendingLight: [] });
      scene.setBrokenBridges([], () => false);
      return;
    }
    scene.setWorks(buildingSprites(game.view, colors, simMap(), game.pending));
    scene.setBrokenBridges(game.view.brokenBridges, (cell) => riverHorizontalAt(simMap(), cell));
  }, [sceneReady, game, phase, colors]);

  // Surbrillance : cellules où bâtir, rives d'un pont, cible de démolition, fiche ouverte.
  const selectedBattalion = game?.view.battalions.find((b) => b.id === selected) ?? null;
  const bridgeRings = useMemo(
    () =>
      game && selectedBattalion && selectedBattalion.men.engineers > 0
        ? bridgeTargets(simMap(), game.view, selectedBattalion)
        : [],
    [game, selectedBattalion, simMap],
  );
  const buildCells = useMemo(
    () =>
      game && buildOpen && buildType !== null
        ? buildableCells(game.view, rawOwners, simMap())
        : null,
    [game, buildOpen, buildType, rawOwners, simMap],
  );
  useEffect(() => {
    const scene = sceneRef.current;
    if (!sceneReady || !scene) return;
    if (phase !== 'playing') {
      scene.setBuildTargets(null);
      return;
    }
    const rings: number[] = [];
    if (tool === 'bridge') rings.push(...bridgeRings);
    if (selectedBattalion && selectedBattalion.demolishTarget >= 0) {
      rings.push(selectedBattalion.demolishTarget);
    }
    if (workCell !== null) rings.push(workCell);
    scene.setBuildTargets(buildCells, rings);
  }, [sceneReady, phase, buildCells, tool, bridgeRings, selectedBattalion, workCell]);

  // Lecture du tour : le trajet du dernier tour résolu est rejoué pendant le tour en cours.
  // Temps réel : sur toute la durée du tour ; asynchrone : 20 s, rejouables (jalon M9).
  const playback = useRef<{ turn: number; start: number; length: number } | null>(null);
  const ghosts = useRef<Map<number, Ghost>>(new Map());
  const view = game?.view ?? null;
  const mode = room?.mode ?? 'realtime';
  /** Incrémenté par « Revoir le tour » : relance la lecture. */
  const [replayKey, setReplayKey] = useState(0);
  useEffect(() => {
    if (!view) {
      playback.current = null;
      ghosts.current = new Map();
      return;
    }
    if (playback.current?.turn === view.turn) return;
    const now = performance.now();
    const until = game?.nextTurnAt != null ? game.nextTurnAt - now : null;
    // Animations réduites (jalon M10, Q85) : pas de lecture automatique, « Revoir le tour » reste.
    const length = settings.reducedMotion ? 0 : replayLengthMs(mode, until);
    playback.current = { turn: view.turn, start: now, length };
    ghosts.current = updateGhosts(ghosts.current, view, GHOST_TURNS);
  }, [view, game?.nextTurnAt, mode, settings.reducedMotion]);
  const replay = () => {
    if (!view) return;
    playback.current = {
      turn: view.turn,
      start: performance.now(),
      length: replayLengthMs('async', null),
    };
    setReplayKey((key) => key + 1);
  };

  useEffect(() => {
    const scene = sceneRef.current;
    if (!sceneReady || !scene) return;
    if (!game || phase === 'placement' || phase === 'lobby') {
      scene.setBattalions([]);
      scene.setRoutes([]);
      scene.setFog(null);
      blocksRef.current = [];
      return;
    }
    const { view: current, pending } = game;
    // Spectateur (éliminé) : tout est visible, pas de brouillard (GDD § Élimination).
    const showFog = current.own !== null && phase === 'playing' && !current.spectator;
    const losses = lossReplays(current);
    let lastFogTick = -1;
    const draw = () => {
      const run = playback.current;
      const tick = run ? playbackTick(performance.now(), run.start, run.length) : Infinity;
      const at = Number.isFinite(tick) ? tick : gameConfig.clock.microTicksPerTurn;
      const blocks = battalionBlocks(
        current,
        colors,
        at,
        map.width,
        selected,
        ghosts.current,
        losses,
      );
      blocksRef.current = blocks;
      scene.setBattalions(blocks);
      scene.setRoutes(
        battalionRoutes(
          current,
          pending,
          at,
          map.width,
          selected === null ? null : { battalion: selected, waypoints },
        ),
      );
      const fogTick = Math.floor(at);
      if (fogTick !== lastFogTick) {
        lastFogTick = fogTick;
        scene.setFog(showFog ? visibleCells(simMap(), ownViewers(current, rawOwners, at)) : null);
      }
      return at >= gameConfig.clock.microTicksPerTurn;
    };
    if (draw()) return;
    const timer = setInterval(() => {
      if (draw()) clearInterval(timer);
    }, PLAYBACK_FRAME_MS);
    return () => {
      clearInterval(timer);
    };
  }, [sceneReady, game, phase, colors, selected, waypoints, rawOwners, replayKey]);

  // Au début de la partie (ou au retour dans une partie), la vue se centre sur son QG.
  const centeredFor = useRef<string | null>(null);
  useEffect(() => {
    const own = game?.view.own;
    if (!sceneReady || !room || !own || centeredFor.current === room.id) return;
    const hq = game.view.players[own.index]?.hqCell ?? 0;
    sceneRef.current?.centerOn({ x: hq % map.width, y: Math.floor(hq / map.width) });
    centeredFor.current = room.id;
  }, [sceneReady, room, game]);

  // Noms des joueurs (indice) et des lieux, pour les textes de la diplomatie et du journal.
  const names = useMemo<DiplomacyNames>(
    () => ({
      player: (index: number) => {
        const id = game?.view.players[index]?.id;
        return room?.players.find((p) => p.id === id)?.name ?? `Joueur ${String(index + 1)}`;
      },
      place: placeName,
    }),
    [game, room, placeName],
  );
  const nameById = (id: string) => room?.players.find((p) => p.id === id)?.name ?? id;
  const swatches = useMemo(() => colors.map((c) => c - 1), [colors]);
  const colorById = (id: string) => {
    const i = game?.view.players.findIndex((p) => p.id === id) ?? -1;
    return swatches[i] ?? 0;
  };

  // Pings reçus (jalon M8) : affichés quelques secondes sur la carte.
  const now = useNow(1000);
  const pings = useMemo(
    () =>
      client.chats.flatMap(({ chat, at }) => {
        if (chat.kind !== 'ping' || now - at >= PING_MS) return [];
        const index = game?.view.players.findIndex((p) => p.id === chat.from) ?? -1;
        return [{ cell: chat.cell, player: swatches[index] ?? 0 }];
      }),
    [client.chats, now, game, swatches],
  );
  useEffect(() => {
    if (sceneReady) sceneRef.current?.setPings(phase === 'playing' ? pings : []);
  }, [sceneReady, pings, phase]);

  const phaseSeconds = useSecondsLeft(client.phaseEndsAt);
  const turnSeconds = useSecondsLeft(game?.nextTurnAt ?? null);
  const nextTurnWhen =
    game?.clock.nextTurnAt != null ? whenText(game.clock.nextTurnAt, game.clock.now) : null;

  // Nouveau tour pendant qu'on regarde ailleurs : titre de l'onglet et notification (jalon M9).
  const notifiedTurn = useRef<number | null>(null);
  const resolvedTurn = phase === 'playing' || phase === 'ended' ? (game?.view.turn ?? null) : null;
  useEffect(() => {
    if (resolvedTurn === null || !game) return;
    const first = notifiedTurn.current === null;
    if (notifiedTurn.current === resolvedTurn) return;
    notifiedTurn.current = resolvedTurn;
    if (first || resolvedTurn === 0 || !document.hidden) return;
    document.title = `(${String(resolvedTurn)}) RIP`;
    if (notificationsWanted()) {
      const notice = turnNotice(
        resolvedTurn,
        nextTurnWhen,
        turnAlerts(game.view, names).map((line) => line.text),
      );
      new Notification(notice.title, { body: notice.body, tag: 'rip-turn' });
    }
  }, [resolvedTurn, game, nextTurnWhen, names]);
  useEffect(() => {
    const restore = () => {
      if (!document.hidden) document.title = 'RIP';
    };
    document.addEventListener('visibilitychange', restore);
    return () => {
      document.removeEventListener('visibilitychange', restore);
    };
  }, []);

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-anthracite font-[family-name:var(--hud-font)]"
      style={hudCssVariables()}
      data-phase={phase ?? 'home'}
      data-reduced-motion={settings.reducedMotion ? 'true' : undefined}
      onClick={(event) => {
        // Son de clic des boutons (jalon M10) ; un bouton qui valide un ordre a déjà joué le sien.
        if (event.target instanceof Element && event.target.closest('button')) playClick();
      }}
    >
      <div ref={host} className="absolute inset-0" data-testid="map" />
      {/* Interface agrandie selon la taille du texte (jalon M10) ; la carte n'est pas touchée. */}
      <div
        className="hud-layer pointer-events-none absolute top-0 left-0"
        style={{
          zoom: textScale(settings),
          width: `${String(100 / textScale(settings))}%`,
          height: `${String(100 / textScale(settings))}%`,
        }}
      >
        {client.replaced ? (
          <Replaced client={client} />
        ) : !room ? (
          <Home
            invitedRoom={invitedRoom}
            online={client.status === 'online'}
            send={send}
            games={client.games}
            onResume={client.resumeGame}
            onSettings={() => {
              setSettingsOpen(true);
            }}
          />
        ) : phase === 'lobby' ? (
          <Lobby room={room} send={send} />
        ) : phase === 'placement' ? (
          <Placement
            room={room}
            yourHq={client.yourHq}
            refused={client.placement?.result === 'refused'}
            secondsLeft={phaseSeconds}
            send={send}
          />
        ) : game ? (
          <>
            <Hud
              idle={phase === 'ended'}
              data={{
                turn: phase === 'ended' ? game.view.turn : game.view.turn + 1,
                victoryThreshold: victoryThreshold(Math.max(1, game.view.turn + 1)),
                territoryShare: game.view.own
                  ? (game.view.players[game.view.own.index]?.territoryShare ?? 0)
                  : 0,
                troops: game.view.own?.reserve ?? 0,
                troopCapacity: game.view.own?.reserveCap ?? 1,
                money: game.view.own?.money ?? 0,
                secondsLeft: phase === 'playing' ? turnSeconds : null,
                clock:
                  phase === 'playing'
                    ? turnClock(mode, turnSeconds, game.clock.nextTurnAt, game.clock.now)
                    : null,
                ...(game.view.own
                  ? {
                      engaged: game.view.own.engaged,
                      upkeep: game.view.own.upkeep,
                      limits: game.view.own.limits,
                    }
                  : {}),
                progress: (() => {
                  const progress = victoryProgress(game.view);
                  return {
                    ...progress,
                    players: progress.players.map((p) => ({
                      color: playerCss(swatches[p.index] ?? 0),
                      share: p.share,
                      own: p.index === game.view.own?.index,
                    })),
                  };
                })(),
              }}
              units={
                game.view.own && phase === 'playing' && !game.view.spectator
                  ? {
                      counts: menByType(game.view),
                      open: recruitOpen,
                      onOpen: () => {
                        setRecruitOpen((open) => !open);
                        setBuildOpen(false);
                        setBuildType(null);
                      },
                    }
                  : undefined
              }
              build={
                game.view.own && phase === 'playing' && !game.view.spectator
                  ? {
                      open: buildOpen,
                      onOpen: () => {
                        setBuildOpen((open) => !open);
                        setBuildType(null);
                        setRecruitOpen(false);
                        select(null);
                        setWorkCell(null);
                        setDiplomacyOpen(false);
                      },
                    }
                  : undefined
              }
              onMenu={() => {
                setMenuOpen((open) => !open);
              }}
              gaugeExtra={
                game.view.own && phase === 'playing' && !game.view.spectator ? (
                  <ShareSelector share={share} onShare={setShare} />
                ) : null
              }
            />
            <div className="pointer-events-none absolute top-[150px] left-[20px] flex w-[200px] flex-col gap-3">
              <Scoreboard client={client} colors={colors} />
              {(phase === 'playing' || phase === 'ended') && (
                <TurnPanel
                  turn={game.view.turn}
                  lines={phase === 'playing' ? pendingLines(game.pending, placeName) : []}
                  when={mode === 'async' ? nextTurnWhen : null}
                  onReplay={replay}
                />
              )}
              {phase === 'playing' && (
                <BattalionList
                  battalions={game.view.battalions}
                  selected={selected}
                  onSelect={select}
                />
              )}
              {phase === 'playing' && (
                <CombatLog
                  turn={game.view.turn}
                  lines={(() => {
                    const names = {
                      player: (index: number) => {
                        const id = game.view.players[index]?.id;
                        return (
                          room.players.find((p) => p.id === id)?.name ??
                          `Joueur ${String(index + 1)}`
                        );
                      },
                      place: placeName,
                    };
                    return [...combatLines(game.view, names), ...structureLines(game.view, names)];
                  })()}
                  onLocate={(cell) => {
                    sceneRef.current?.centerOn({
                      x: cell % map.width,
                      y: Math.floor(cell / map.width),
                    });
                  }}
                />
              )}
              {phase === 'playing' && (
                <PublicLog
                  lines={logLines(game.view, names)}
                  onLocate={(cell) => {
                    sceneRef.current?.centerOn({
                      x: cell % map.width,
                      y: Math.floor(cell / map.width),
                    });
                  }}
                />
              )}
            </div>
            {phase === 'playing' && (
              <AlertBanner
                turn={game.view.turn}
                alerts={turnAlerts(game.view, names)}
                personal={personalBanner(game.view)}
              />
            )}
            {phase === 'playing' && (
              <DiplomacyButtons
                incoming={
                  game.view.diplomacy.proposals.filter((p) => p.to === game.view.own?.index).length
                }
                diplomacyOpen={diplomacyOpen}
                wheelOpen={wheelOpen}
                spectator={game.view.spectator}
                onDiplomacy={() => {
                  setDiplomacyOpen((open) => !open);
                  select(null);
                  setBuildOpen(false);
                  setBuildType(null);
                  setWorkCell(null);
                }}
                onWheel={() => {
                  setWheelOpen((open) => !open);
                  setPingMode(undefined);
                }}
              />
            )}
            {phase === 'playing' && diplomacyOpen && (
              <DiplomacyPanel
                view={game.view}
                pending={game.pending}
                names={names}
                colors={swatches}
                send={send}
                onClose={() => {
                  setDiplomacyOpen(false);
                }}
              />
            )}
            {phase === 'playing' && wheelOpen && !game.view.spectator && (
              <MessageWheel
                recipients={game.view.players.flatMap((player, i) =>
                  i === game.view.own?.index || player.eliminatedTurn >= 0
                    ? []
                    : [{ id: player.id, name: names.player(i), color: swatches[i] ?? 0 }],
                )}
                hasAllies={game.view.players.some((p) => p.relation === 'alliance')}
                pingMode={pingMode}
                onSay={(phrase, to) => {
                  send({ type: 'say', phrase, to });
                }}
                onEmoji={(emoji, to) => {
                  send({ type: 'emoji', emoji, to });
                }}
                onPingMode={setPingMode}
                onClose={() => {
                  setWheelOpen(false);
                  setPingMode(undefined);
                }}
              />
            )}
            {phase === 'playing' && (
              <ChatFeed
                chats={client.chats}
                now={now}
                you={room.you}
                name={nameById}
                color={colorById}
                bottom={wheelOpen ? 640 : 236}
                onLocate={(cell) => {
                  sceneRef.current?.centerOn(cell);
                }}
              />
            )}
            {phase === 'playing' && game.view.own && recruitOpen && (
              <RecruitPanel
                own={game.view.own}
                camps={recruitCamps(game.view, rawOwners).map((cell) => ({
                  cell,
                  name: campName(cell),
                }))}
                width={map.width}
                send={send}
                onClose={() => {
                  setRecruitOpen(false);
                }}
              />
            )}
            {phase === 'playing' &&
              (() => {
                const battalion = game.view.battalions.find((b) => b.id === selected);
                return battalion ? (
                  <BattalionDetail
                    battalion={battalion}
                    battalions={game.view.battalions}
                    waypoints={waypoints.length}
                    arrivalPosture={arrivalPosture}
                    places={ownPlaces(game.view, rawOwners, battalion.cell, map.width).map(
                      (cell) => ({ cell, name: placeName(cell) }),
                    )}
                    width={map.width}
                    send={send}
                    onPosture={(posture) => {
                      sendOrder(
                        { type: 'setPosture', battalion: battalion.id, posture },
                        posture,
                        battalion.cell,
                      );
                    }}
                    onArrivalPosture={setArrivalPosture}
                    onClose={() => {
                      select(null);
                    }}
                    maxStrength={game.view.own?.limits.maxStrength}
                    extra={
                      <EngineerTools
                        view={game.view}
                        battalion={battalion}
                        tool={tool}
                        bridgeTargets={bridgeRings.length}
                        onBuildHere={(structure) => {
                          send({
                            type: 'buildLight',
                            battalion: battalion.id,
                            structure,
                            at: {
                              x: battalion.cell % map.width,
                              y: Math.floor(battalion.cell / map.width),
                            },
                          });
                        }}
                        onTool={setTool}
                        onStopDemolish={() => {
                          send({
                            type: 'cancel',
                            battalion: battalion.id,
                            at: {
                              x: battalion.demolishTarget % map.width,
                              y: Math.floor(battalion.demolishTarget / map.width),
                            },
                          });
                        }}
                      />
                    }
                  />
                ) : null;
              })()}
            {phase === 'playing' && game.view.own && buildOpen && (
              <BuildMenu
                options={heavyOptions(game.view)}
                chosen={buildType}
                onChoose={setBuildType}
                onClose={() => {
                  setBuildOpen(false);
                  setBuildType(null);
                }}
              />
            )}
            {phase === 'playing' && selected === null && !buildOpen && workCell !== null && (
              <WorkPanel
                view={game.view}
                cell={workCell}
                width={map.width}
                send={send}
                onClose={() => {
                  setWorkCell(null);
                }}
              />
            )}
            {phase === 'playing' && chargeWarning && (
              <ChargeWarning
                count={chargeWarning.count}
                onConfirm={() => {
                  send(chargeWarning.message);
                  setChargeWarning(null);
                }}
                onCancel={() => {
                  setChargeWarning(null);
                }}
              />
            )}
            {menuOpen && (
              <GameMenu
                send={send}
                onSettings={() => {
                  setMenuOpen(false);
                  setSettingsOpen(true);
                }}
                onClose={() => {
                  setMenuOpen(false);
                }}
              />
            )}
            {phase === 'ended' && (
              <EndScreen
                view={game.view}
                room={room}
                names={names}
                keyPlace={keyPlaceName(map)}
                send={send}
              />
            )}
          </>
        ) : null}

        {client.status === 'offline' && room && (
          <p
            role="alert"
            className={`${caps} absolute top-[90px] left-1/2 -translate-x-1/2 rounded-lg bg-[var(--hud-panel)] px-4 py-2 text-[13px] text-[var(--menu-danger)]`}
          >
            Connexion perdue, reconnexion…
          </p>
        )}
        <Toast client={client} />
        {settingsOpen && (
          <SettingsPanel
            onClose={() => {
              setSettingsOpen(false);
            }}
          />
        )}
      </div>
      <MapCredits sources={map.meta.sources} />
    </main>
  );
}

/** Heure (`performance.now()`) rafraîchie toutes les `everyMs` millisecondes. */
function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(performance.now());
    }, everyMs);
    return () => {
      clearInterval(timer);
    };
  }, [everyMs]);
  return now;
}

/** Boutons DIPLOMATIE et MESSAGES, à gauche du bouton MENU (GDD § Interface : à droite). */
function DiplomacyButtons({
  incoming,
  diplomacyOpen,
  wheelOpen,
  spectator,
  onDiplomacy,
  onWheel,
}: {
  incoming: number;
  diplomacyOpen: boolean;
  wheelOpen: boolean;
  spectator: boolean;
  onDiplomacy: () => void;
  onWheel: () => void;
}) {
  const look = (open: boolean) =>
    `${caps} pointer-events-auto relative rounded-lg px-[16px] py-[9px] text-[15px] ${
      open
        ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
        : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
    }`;
  return (
    <div className="pointer-events-none absolute top-[30px] right-[140px] flex gap-2">
      <button
        type="button"
        className={look(diplomacyOpen)}
        aria-expanded={diplomacyOpen}
        data-testid="diplomacy-open"
        onClick={onDiplomacy}
      >
        Diplomatie
        {incoming > 0 && (
          <span
            className="absolute -top-2 -right-2 rounded-full bg-[var(--hud-alert)] px-[6px] text-[11px] tracking-normal text-[var(--hud-validate-text)]"
            data-testid="incoming-count"
          >
            {incoming}
          </span>
        )}
      </button>
      {!spectator && (
        <button
          type="button"
          className={look(wheelOpen)}
          aria-expanded={wheelOpen}
          data-testid="wheel-open"
          onClick={onWheel}
        >
          Messages
        </button>
      )}
    </div>
  );
}

/** Confirmation d'une charge contre une position retranchée vue. */
function ChargeWarning({
  count,
  onConfirm,
  onCancel,
}: {
  count: number;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-label="Charge contre une position retranchée"
      data-testid="charge-warning"
      className="absolute bottom-[150px] left-1/2 w-[420px] -translate-x-1/2 rounded-[12px] bg-[var(--hud-bar)] p-4 text-[var(--hud-text)] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
    >
      <p className="text-[13px] leading-5">{chargeWarningText(count)}</p>
      <div className="mt-3 flex gap-2">
        <Button className="flex-1" onClick={onCancel}>
          Annuler
        </Button>
        <Button className="flex-1" primary onClick={onConfirm} data-testid="charge-confirm">
          Charger quand même
        </Button>
      </div>
    </div>
  );
}

/** Part de la réserve engagée par un clic (GDD § Expansion par clic). */
function ShareSelector({ share, onShare }: { share: number; onShare: (s: number) => void }) {
  return (
    <div className="mt-3 flex gap-[6px]" role="radiogroup" aria-label="Part engagée">
      {SHARES.map((value) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={share === value}
          data-testid={`share-${String(value * 100)}`}
          onClick={() => {
            onShare(value);
          }}
          className={`${caps} flex-1 rounded-[7px] py-[5px] text-[12px] ${
            share === value
              ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
              : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
          }`}
        >
          {percent.format(value)}
        </button>
      ))}
    </div>
  );
}

/** Joueurs de la partie, avec leur part du territoire. */
function Scoreboard({ client, colors }: { client: RoomClient; colors: readonly number[] }) {
  const { room, game } = client;
  if (!room || !game) return null;
  return (
    <section
      aria-label="Joueurs"
      className="rounded-[10px] bg-[var(--hud-panel)] px-4 py-3 text-[var(--hud-text)]"
    >
      <ul className="space-y-1" data-testid="scoreboard">
        {game.view.players.map((player, i) => {
          const info = room.players.find((p) => p.id === player.id);
          return (
            <li
              key={player.id}
              className="flex items-center gap-2 text-[13px]"
              data-share={player.territoryShare}
              data-color={(colors[i] ?? 1) - 1}
            >
              <Swatch color={(colors[i] ?? 1) - 1} dim={info ? !info.connected : false} />
              <span
                className={`flex-1 truncate ${player.eliminatedTurn >= 0 ? 'line-through opacity-60' : ''}`}
              >
                {info?.name ?? player.id}
                {player.id === room.you ? ' (toi)' : ''}
              </span>
              <TraitorBadge count={player.betrayals} />
              {info?.bot && (
                <span
                  title={botLabel(info.bot)}
                  data-testid="scoreboard-bot"
                  className={`${caps} text-[10px] text-[var(--hud-muted-text)]`}
                >
                  Bot
                </span>
              )}
              {player.inactive && (
                <span
                  title="Absent : son bot gardien défend sans attaquer. Son partenaire peut quitter le pacte sans malus."
                  data-testid="scoreboard-absent"
                  className={`${caps} text-[10px] text-[var(--menu-danger)]`}
                >
                  Absent
                </span>
              )}
              {player.relation !== 'none' && (
                <span
                  title={player.relation === 'alliance' ? 'Allié' : 'Pacte de non-agression'}
                  data-testid="scoreboard-relation"
                  className={`${caps} text-[10px] ${
                    player.relation === 'alliance'
                      ? 'text-[var(--hud-alliance)]'
                      : 'text-[var(--hud-pact)]'
                  }`}
                >
                  {player.relation === 'alliance' ? 'Allié' : 'PNA'}
                </span>
              )}
              <span className="tabular-nums text-[var(--hud-muted-text)]">
                {sharePercent.format(player.territoryShare)}
              </span>
            </li>
          );
        })}
      </ul>
      {game.view.own && !game.view.spectator && (
        <p className="mt-2 text-[11px] leading-4 text-[var(--hud-muted-text)]">
          Clique hors de ton territoire pour lancer une poussée, sur un bataillon pour le choisir.
        </p>
      )}
    </section>
  );
}

function GameMenu({
  send,
  onSettings,
  onClose,
}: {
  send: (message: ClientMessage) => void;
  onSettings: () => void;
  onClose: () => void;
}) {
  return (
    <div className="absolute top-[80px] right-[28px]">
      <Panel label="Menu" className="w-[240px] !p-4">
        <Button className="mb-2 w-full" data-testid="settings-open" onClick={onSettings}>
          Réglages
        </Button>
        <NotifyToggle />
        <Button
          className="w-full"
          onClick={() => {
            send({ type: 'leaveRoom' });
          }}
        >
          Quitter la partie
        </Button>
        <Button className="mt-2 w-full" onClick={onClose}>
          Fermer
        </Button>
      </Panel>
    </div>
  );
}

/** « Me prévenir à chaque tour » : notification quand un tour se résout, onglet caché. */
function NotifyToggle() {
  const [on, setOn] = useState(notificationsWanted);
  if (!notificationsSupported()) return null;
  return (
    <Button
      className="mb-2 w-full"
      aria-pressed={on}
      data-testid="notify"
      onClick={() => {
        void setNotificationsWanted(!on).then(setOn);
      }}
    >
      {on ? 'Notifications : oui' : 'Me prévenir à chaque tour'}
    </Button>
  );
}

/**
 * Tour résolu et ordres durables (jalon M9) : rejouer les 60 micro-ticks du dernier tour, et les
 * ordres qui attendent le prochain (ils partent même si on se déconnecte).
 */
function TurnPanel({
  turn,
  lines,
  when,
  onReplay,
}: {
  turn: number;
  lines: readonly string[];
  /** Asynchrone : quand partent les ordres (« à 15 h 00 »). */
  when: string | null;
  onReplay: () => void;
}) {
  const shown = lines.slice(0, 4);
  return (
    <section
      aria-label="Rejeu et ordres"
      className="pointer-events-auto rounded-[10px] bg-[var(--hud-panel)] px-4 py-3 text-[var(--hud-text)]"
      data-testid="turn-panel"
    >
      <button
        type="button"
        disabled={turn === 0}
        data-testid="replay"
        onClick={onReplay}
        className={`${caps} w-full rounded-[8px] bg-[var(--hud-button)] px-2 py-1.5 text-[11px] text-[var(--hud-button-text)] disabled:opacity-40`}
      >
        Revoir le tour {turn}
      </button>
      {lines.length > 0 && (
        <div className="mt-2" data-testid="pending-orders">
          <p className={`${caps} text-[10px] text-[var(--hud-muted-text)]`}>
            Ordres du prochain tour
          </p>
          {when && (
            <p className="text-[11px] text-[var(--hud-muted-text)]">
              Ils partent {when}, même si tu te déconnectes.
            </p>
          )}
          <ul className="mt-1 space-y-0.5 text-[11px] leading-4">
            {shown.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
            {lines.length > shown.length && (
              <li className="text-[var(--hud-muted-text)]">
                et {lines.length - shown.length} autre{lines.length - shown.length > 1 ? 's' : ''}
              </li>
            )}
          </ul>
        </div>
      )}
    </section>
  );
}

function Replaced({ client }: { client: RoomClient }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[var(--menu-backdrop)]">
      <Panel label="Autre onglet" className="w-[380px] text-center">
        <p className="mb-4 text-[15px]">Ta partie est ouverte dans un autre onglet.</p>
        <Button primary onClick={client.resume}>
          Jouer ici
        </Button>
      </Panel>
    </div>
  );
}

/** Message bref (refus d'un ordre, erreur du serveur), effacé au bout de quelques secondes. */
function Toast({ client }: { client: RoomClient }) {
  const { notice } = client;
  const [visibleId, setVisibleId] = useState<number | null>(null);
  useEffect(() => {
    if (!notice) return;
    setVisibleId(notice.id);
    const timer = setTimeout(() => {
      setVisibleId(null);
    }, 3500);
    return () => {
      clearTimeout(timer);
    };
  }, [notice]);
  if (!notice || visibleId !== notice.id) return null;
  return (
    <p
      role="alert"
      data-testid="notice"
      className="pointer-events-none absolute bottom-[150px] left-1/2 -translate-x-1/2 rounded-lg bg-[var(--hud-panel)] px-4 py-2 text-[14px] text-[var(--hud-text)]"
    >
      {notice.text}
    </p>
  );
}
