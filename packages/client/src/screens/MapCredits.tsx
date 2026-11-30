/**
 * Mentions des sources de la carte (jalon M10) : OpenStreetMap (ODbL) et IGN RGE ALTI® (Licence
 * Ouverte) les demandent visibles. Lues dans les métadonnées de la carte, toujours affichées dans
 * le coin bas droit, sous l'interface.
 */
import type { MapSource } from '@rip/shared';

/** Lien d'une mention (« …, https://… ») : le texte avant la virgule, l'adresse en cible. */
export function creditParts(attribution: string): { text: string; href: string | null } {
  const match = /^(.*?),?\s*(https?:\/\/\S+)$/.exec(attribution);
  return match
    ? { text: match[1] ?? attribution, href: match[2] ?? null }
    : { text: attribution, href: null };
}

export function MapCredits({ sources }: { sources: readonly MapSource[] }) {
  return (
    <p
      className="pointer-events-auto absolute right-[8px] bottom-[6px] rounded-[5px] bg-[rgba(15,14,14,0.75)] px-[6px] py-[2px] text-[11px] leading-[15px] text-[var(--hud-button-text)]"
      data-testid="map-credits"
    >
      Carte :{' '}
      {sources.map((source, index) => {
        const { text, href } = creditParts(source.attribution);
        return (
          <span key={source.name}>
            {index > 0 && ' · '}
            {href === null ? (
              text
            ) : (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                title={source.license}
                className="underline-offset-2 hover:underline"
              >
                {text}
              </a>
            )}
          </span>
        );
      })}
    </p>
  );
}
