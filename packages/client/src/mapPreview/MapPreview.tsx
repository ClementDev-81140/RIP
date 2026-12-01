import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { validateGameMap, type GameMap, type MapPlace, type MapPlaceType } from '@rip/shared';
import { renderMap } from '../map/renderMap.ts';

/** Pixels par cellule. */
const SCALE = 5;
/** Distance de survol d'un lieu, en cellules. */
const HOVER_RADIUS_CELLS = 2;

const PLACE_LABELS: Record<MapPlaceType, string> = {
  vaour: 'Lieu clé',
  town: 'Bourg',
  village: 'Village',
  hamlet: 'Hameau',
  locality: 'Lieu-dit',
};

export function MapPreview({ map }: { map: GameMap }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hillshade, setHillshade] = useState(true);
  const [hovered, setHovered] = useState<{ place: MapPlace; left: number; top: number } | null>(
    null,
  );
  const errors = useMemo(() => validateGameMap(map), [map]);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) {
      return;
    }
    const image = renderMap(map, SCALE, hillshade);
    context.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  }, [map, hillshade]);

  const onMouseMove = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const gx = (event.clientX - rect.left) / SCALE;
    const gy = (event.clientY - rect.top) / SCALE;
    let best: MapPlace | null = null;
    let bestDistance = HOVER_RADIUS_CELLS;
    for (const place of map.places) {
      const distance = Math.hypot(place.cell.x + 0.5 - gx, place.cell.y + 0.5 - gy);
      if (distance <= bestDistance) {
        best = place;
        bestDistance = distance;
      }
    }
    setHovered(
      best ? { place: best, left: event.clientX - rect.left, top: event.clientY - rect.top } : null,
    );
  };

  return (
    <main className="min-h-screen bg-anthracite p-6 text-stone-200">
      <h1 className="mb-4 text-xl font-bold tracking-widest uppercase">
        Aperçu de la carte : {map.meta.name}
      </h1>
      <label className="mb-4 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={hillshade}
          onChange={(event) => {
            setHillshade(event.target.checked);
          }}
        />
        Ombrage du relief
      </label>
      <div className="relative inline-block">
        <canvas
          ref={canvasRef}
          width={map.width * SCALE}
          height={map.height * SCALE}
          onMouseMove={onMouseMove}
          onMouseLeave={() => {
            setHovered(null);
          }}
        />
        {hovered && (
          <div
            className="pointer-events-none absolute rounded bg-stone-900/90 px-2 py-1 text-sm whitespace-nowrap"
            style={{ left: hovered.left + 12, top: hovered.top + 12 }}
          >
            {hovered.place.name} ({PLACE_LABELS[hovered.place.type]})
          </div>
        )}
      </div>
      <p className="mt-4 text-sm">
        {errors.length === 0
          ? 'Carte valide.'
          : `Carte invalide : ${String(errors.length)} erreur(s). ${errors.slice(0, 5).join(' ')}`}
      </p>
      <p className="mt-2 text-xs text-stone-400">
        {map.meta.sources.map((source) => `${source.attribution} (${source.license})`).join(' · ')}
      </p>
    </main>
  );
}
