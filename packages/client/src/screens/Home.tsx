/** Accueil : créer un salon, ou rejoindre celui d'un lien. */
import { gameConfig, type ClientMessage } from '@rip/shared';
import { useState } from 'react';
import { loadName, roomIdFromInput, saveName } from '../net/session.ts';
import { Button, Logo, Panel, TextField, Title, caps } from './ui.tsx';

export function Home({
  invitedRoom,
  online,
  send,
}: {
  /** Salon du lien ouvert (`?salle=…`). */
  invitedRoom: string | null;
  online: boolean;
  send: (message: ClientMessage) => void;
}) {
  const [name, setName] = useState(loadName);
  const [link, setLink] = useState('');
  const cleanName = name.trim();
  const linkRoom = invitedRoom ?? roomIdFromInput(link);
  const ready = online && cleanName.length > 0;

  const create = () => {
    saveName(cleanName);
    send({ type: 'createRoom', name: cleanName, mode: 'realtime' });
  };
  const join = () => {
    if (linkRoom === null) return;
    saveName(cleanName);
    send({ type: 'joinRoom', roomId: linkRoom, name: cleanName });
  };

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[var(--menu-backdrop)] p-4">
      <Panel label="Accueil" className="w-[420px] max-w-full">
        <Logo className="mx-auto mb-4 h-[150px] w-[150px]" />
        <p className={`${caps} mb-5 text-center text-[12px] text-[var(--hud-muted-text)]`}>
          Stratégie à plusieurs autour de Vaour
        </p>
        <TextField
          label="Ton nom"
          value={name}
          onChange={setName}
          maxLength={gameConfig.server.playerNameMaxLength}
          placeholder="Ex. : Clément"
          testId="name"
        />
        {invitedRoom !== null ? (
          <>
            <Title>Invitation</Title>
            <p className="mb-4 text-[14px] text-[var(--hud-button-text)]">
              Tu as été invité dans un salon privé.
            </p>
            <Button primary className="w-full" disabled={!ready} onClick={join} data-testid="join">
              Rejoindre le salon
            </Button>
          </>
        ) : (
          <>
            <div className="mt-6">
              <Title>Nouveau salon</Title>
              <Button
                primary
                className="w-full"
                disabled={!ready}
                onClick={create}
                data-testid="create"
              >
                Créer un salon
              </Button>
            </div>
            <div className="mt-6">
              <Title>Rejoindre</Title>
              <TextField
                label="Lien du salon"
                value={link}
                onChange={setLink}
                placeholder="Colle le lien reçu"
                testId="link"
              />
              <Button className="mt-3 w-full" disabled={!ready || linkRoom === null} onClick={join}>
                Rejoindre
              </Button>
            </div>
          </>
        )}
        {!online && (
          <p className="mt-4 text-center text-[13px] text-[var(--menu-danger)]">
            Connexion au serveur…
          </p>
        )}
      </Panel>
    </div>
  );
}
